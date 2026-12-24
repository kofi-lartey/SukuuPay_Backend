import ApiError from "../utils/ApiError.js";
import { LessonPlan } from "../models/LessonPlan.js";
import { Lesson } from "../models/Lesson.js";
import { PlanEvent } from "../models/PlanEvent.js";
import { Class } from "../models/Class.js";
import { School } from "../models/schoolModel.js";
import { Subject } from "../models/Subject.js";
import { Term } from "../models/Term.js";
import { User } from "../models/userModel.js";
import { log as auditLog } from "../utils/auditService.js";
import { AUDIT_ACTIONS, ROLES, NOTIFICATION_TYPES } from "../config/constants.js";
import { notifyOneBestEffort, notifyManyBestEffort } from "./notification.service.js";
import PDFDocument from "pdfkit";

const DAY_ORDER = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4 };

/** Order weekdays Monday -> Friday for lesson grids. */
const sortLessonsByDay = (lessons) =>
  [...lessons].sort(
    (a, b) => (DAY_ORDER[a.day] ?? 99) - (DAY_ORDER[b.day] ?? 99)
  );

/**
 * Throw 403 FORBIDDEN_SCOPE unless the actor may see/edit the plan.
 * school_admin / super_admin always pass. A teacher passes when they are the
 * class teacher or a subject teacher for the plan's subject in that class.
 */
const assertPlanScope = (plan, classDoc, actorUserId, actorRole, subjectName) => {
  if (actorRole === ROLES.SCHOOL_ADMIN || actorRole === ROLES.SUPER_ADMIN) return;
  if (actorRole === ROLES.TEACHER) {
    const isClassTeacher =
      classDoc.classTeacherId && classDoc.classTeacherId.equals(actorUserId);
    if (isClassTeacher) return;
    const isSubjectTeacher = classDoc.subjectTeachers.some(
      (st) => st.teacherId.equals(actorUserId) && st.subject === subjectName
    );
    if (isSubjectTeacher) return;
  }
  throw new ApiError("You do not have access to this lesson plan", 403, "FORBIDDEN_SCOPE");
};

/** Throw 403 FORBIDDEN_SCOPE unless the actor is a school or platform admin. */
const assertAdminScope = async (actorUserId) => {
  const user = await User.findById(actorUserId);
  if (
    !user ||
    (user.role !== ROLES.SCHOOL_ADMIN && user.role !== ROLES.SUPER_ADMIN)
  ) {
    throw new ApiError("Admin access required", 403, "FORBIDDEN_SCOPE");
  }
};

/** Load a plan belonging to the school, or 404. */
const loadPlan = async (schoolId, planId) => {
  const plan = await LessonPlan.findOne({ _id: planId, schoolId });
  if (!plan) throw new ApiError("Lesson plan not found", 404, "NOT_FOUND");
  return plan;
};

const REQUIRED_LESSON_FIELDS = [
  { key: "strand", label: "Strand" },
  { key: "subStrand", label: "Sub Strand" },
  { key: "contentStandard", label: "Content Standard" },
  { key: "indicator", label: "Indicator" },
  { key: "performanceIndicator", label: "Performance Indicator" },
  { key: "coreCompetencies", label: "Core Competencies" },
  { key: "references", label: "References" },
  { key: "phase1Html", label: "Phase 1", emptyMsg: "has no activities" },
  { key: "phase2Html", label: "Phase 2", emptyMsg: "has no activities" },
  { key: "phase3Html", label: "Phase 3", emptyMsg: "has no activities" },
];

/** Return a list of { day, field, message } for every empty required field. */
const collectMissingLessonFields = (lessons) => {
  const missing = [];
  for (const lesson of sortLessonsByDay(lessons)) {
    for (const field of REQUIRED_LESSON_FIELDS) {
      const value = lesson[field.key];
      if (value == null || String(value).trim() === "") {
        missing.push({
          day: lesson.day,
          field: field.key,
          message: field.emptyMsg
            ? `${field.label} ${field.emptyMsg}`
            : `${field.label} is empty`,
        });
      }
    }
  }
  return missing;
};

/**
 * List lesson plans for a school, optionally filtered by teacher, term, week
 * or status. Populates teacher/class/subject names for display.
 */
export const listLessonPlans = async (
  schoolId,
  { teacherId, termId, weekNumber, status } = {}
) => {
  const filter = { schoolId };
  if (teacherId) filter.teacherId = teacherId;
  if (termId) filter.termId = termId;
  if (weekNumber) filter.weekNumber = weekNumber;
  if (status) filter.status = status;

  const plans = await LessonPlan.find(filter)
    .sort({ createdAt: -1 })
    .populate("teacherId", "name")
    .populate("classId", "className")
    .populate("subjectId", "name");

  return { plans };
};

/**
 * Get one plan with its lessons. Enforces class/subject scope. Lessons are
 * returned sorted Monday -> Friday.
 */
export const getLessonPlan = async (schoolId, planId, actorUserId, actorRole) => {
  const plan = await loadPlan(schoolId, planId);
  const classDoc = await Class.findById(plan.classId);
  if (!classDoc) throw new ApiError("Class not found", 404, "NOT_FOUND");
  const subject = await Subject.findById(plan.subjectId);
  const subjectName = subject ? subject.name : null;
  assertPlanScope(plan, classDoc, actorUserId, actorRole, subjectName);

  const lessons = await Lesson.find({ planId: plan._id });
  return { plan, lessons: sortLessonsByDay(lessons) };
};

/**
 * Get one plan for the administrator review view with teacher/class/subject
 * names populated. The review page renders those names directly, so the plan
 * is fetched with its references resolved rather than returning raw ObjectIds.
 */
export const getLessonPlanForReview = async (schoolId, planId) => {
  const plan = await LessonPlan.findOne({ _id: planId, schoolId })
    .populate("teacherId", "name")
    .populate("classId", "className")
    .populate("subjectId", "name");
  if (!plan) throw new ApiError("Lesson plan not found", 404, "NOT_FOUND");

  const lessons = await Lesson.find({ planId: plan._id });
  return { plan, lessons: sortLessonsByDay(lessons) };
};

/**
 * Create a new DRAFT plan or update lessons on an existing editable plan.
 * SUBMITTED / APPROVED plans are locked; RETURNED plans may be re-edited.
 */
export const createOrUpdateLessonPlan = async (
  schoolId,
  actorUserId,
  actorRole,
  { className, subjectId, termId, weekNumber, classSize, lessons }
) => {
  const subject = await Subject.findById(subjectId);
  if (!subject) throw new ApiError("Subject not found", 404, "NOT_FOUND");

  const classDoc = await Class.findOne({ className, schoolId });
  if (!classDoc) throw new ApiError("Class not found", 404, "NOT_FOUND");

  // Enforce scope BEFORE any mutation. A Class Teacher (no specific subjects
  // assigned) may use any subject in the class; a Subject Teacher may use only
  // their assigned subject. No auto-add/auto-create side effects here.
  assertPlanScope(
    { classId: classDoc._id, subjectId },
    classDoc,
    actorUserId,
    actorRole,
    subject.name
  );

  const classId = classDoc._id;

  const plan = await LessonPlan.findOne({
    schoolId,
    teacherId: actorUserId,
    classId,
    subjectId,
    termId,
    weekNumber,
  });

  if (plan) {
    if (plan.status === "SUBMITTED" || plan.status === "APPROVED") {
      throw new ApiError(
        `This plan is ${plan.status} and cannot be edited`,
        403,
        "LESSON_PLAN_LOCKED"
      );
    }
    plan.classSize = classSize !== undefined ? classSize : plan.classSize;
    await plan.save();
    await Lesson.deleteMany({ planId: plan._id });
    if (Array.isArray(lessons) && lessons.length) {
      await Lesson.insertMany(
        lessons.map((l) => ({ planId: plan._id, ...l }))
      );
    }
    return plan;
  }

  const created = new LessonPlan({
    schoolId,
    teacherId: actorUserId,
    classId,
    subjectId,
    termId,
    weekNumber,
    classSize,
    status: "DRAFT",
  });
  await created.save();
  if (Array.isArray(lessons) && lessons.length) {
    await Lesson.insertMany(
      lessons.map((l) => ({ planId: created._id, ...l }))
    );
  }
  return created;
};

/**
 * Submit a DRAFT or RETURNED plan for review. Validates that every lesson is
 * complete before flipping the status to SUBMITTED.
 */
export const submitLessonPlan = async (schoolId, planId, actorUserId) => {
  const plan = await loadPlan(schoolId, planId);
  const classDoc = await Class.findById(plan.classId);
  if (!classDoc) throw new ApiError("Class not found", 404, "NOT_FOUND");
  const subject = await Subject.findById(plan.subjectId);
  const subjectName = subject ? subject.name : null;
  assertPlanScope(plan, classDoc, actorUserId, "teacher", subjectName);

  if (plan.status !== "DRAFT" && plan.status !== "RETURNED") {
    throw new ApiError(
      "Plan must be a draft to submit",
      403,
      "LESSON_PLAN_NOT_DRAFT"
    );
  }

  const lessons = await Lesson.find({ planId: plan._id });
  const missing = collectMissingLessonFields(lessons);
  if (missing.length) {
    const byDay = {};
    for (const m of missing) {
      (byDay[m.day] = byDay[m.day] || []).push(m.message);
    }
    const message = Object.entries(byDay)
      .map(([day, msgs]) => `${day} lesson: ${msgs.join("; ")}`)
      .join(" | ");
    throw new ApiError(message, 400, "LESSON_PLAN_INCOMPLETE", { missing });
  }

  plan.status = "SUBMITTED";
  plan.submittedAt = new Date();
  await plan.save();

  await recordPlanEvent(plan._id, actorUserId, "submit");
  await auditLog({
    action: AUDIT_ACTIONS.LESSON_PLAN_SUBMIT,
    entity: "LessonPlan",
    entityId: plan._id,
    userId: actorUserId,
    schoolId,
  });

  // Notify school admins best-effort that a plan awaits review.
  const admins = await User.find({ schoolId, role: "school_admin", status: "active" }).lean();
  if (admins.length) {
    await notifyManyBestEffort(
      admins.map((a) => ({
        userId: a._id,
        schoolId,
        type: NOTIFICATION_TYPES.PLAN_SUBMITTED,
        title: "Lesson note submitted",
        message: `${classDoc.className} · ${subject.name} (Week ${plan.weekNumber}) has been submitted for review.`,
        link: `/teacher/lesson-notes/plan/${plan._id}`,
        meta: { planId: plan._id, teacherId: actorUserId, weekNumber: plan.weekNumber },
      })),
      { label: "lesson-plan.submitted" }
    );
  }

  return plan;
};

/** Reopen a SUBMITTED plan as a DRAFT (teacher only). */
export const withdrawLessonPlan = async (schoolId, planId, actorUserId) => {
  const plan = await loadPlan(schoolId, planId);
  const classDoc = await Class.findById(plan.classId);
  if (!classDoc) throw new ApiError("Class not found", 404, "NOT_FOUND");
  const subject = await Subject.findById(plan.subjectId);
  const subjectName = subject ? subject.name : null;
  assertPlanScope(plan, classDoc, actorUserId, "teacher", subjectName);

  if (plan.status !== "SUBMITTED") {
    throw new ApiError("Plan must be submitted to withdraw", 403, "LESSON_PLAN_NOT_SUBMITTED");
  }

  plan.status = "DRAFT";
  plan.submittedAt = null;
  plan.reviewedAt = null;
  plan.reviewerId = null;
  plan.reviewComment = "";
  await plan.save();

  await recordPlanEvent(plan._id, actorUserId, "withdraw");
  await auditLog({
    action: AUDIT_ACTIONS.LESSON_PLAN_WITHDRAW,
    entity: "LessonPlan",
    entityId: plan._id,
    userId: actorUserId,
    schoolId,
  });

  return plan;
};

/** Approve a SUBMITTED plan (admin only). */
export const approveLessonPlan = async (schoolId, planId, adminUserId, comment) => {
  await assertAdminScope(adminUserId);
  const plan = await loadPlan(schoolId, planId);
  if (plan.status !== "SUBMITTED") {
    throw new ApiError("Plan must be submitted to approve", 403, "LESSON_PLAN_NOT_SUBMITTED");
  }

  plan.status = "APPROVED";
  plan.reviewedAt = new Date();
  plan.reviewerId = adminUserId;
  plan.reviewComment = comment || "";
  await plan.save();

  await recordPlanEvent(plan._id, adminUserId, "approve", comment || "");
  await auditLog({
    action: AUDIT_ACTIONS.LESSON_PLAN_APPROVE,
    entity: "LessonPlan",
    entityId: plan._id,
    userId: adminUserId,
    schoolId,
    meta: { comment },
  });

  // Notify the teacher best-effort that their plan was approved.
  const approvedClass = await Class.findById(plan.classId).lean();
  const approvedSubject = await Subject.findById(plan.subjectId).lean();
  await notifyOneBestEffort(
    {
      userId: plan.teacherId,
      schoolId,
      type: NOTIFICATION_TYPES.PLAN_APPROVED,
      title: "Lesson note approved",
      message: `${approvedClass?.className || "Your class"} · ${approvedSubject?.name || "your subject"} (Week ${plan.weekNumber}) has been approved.`,
      link: `/teacher/lesson-notes/plan/${plan._id}`,
      meta: { planId: plan._id, reviewerId: adminUserId, comment },
    },
    { label: "lesson-plan.approved" }
  );

  return plan;
};

/** Return a SUBMITTED plan for changes with a required comment (admin only). */
export const returnLessonPlan = async (schoolId, planId, adminUserId, comment) => {
  await assertAdminScope(adminUserId);
  const plan = await loadPlan(schoolId, planId);
  if (plan.status !== "SUBMITTED") {
    throw new ApiError("Plan must be submitted to return", 403, "LESSON_PLAN_NOT_SUBMITTED");
  }
  if (!comment || comment.trim() === "") {
    throw new ApiError("A return comment is required", 400, "VALIDATION_ERROR");
  }

  plan.status = "RETURNED";
  plan.reviewedAt = new Date();
  plan.reviewerId = adminUserId;
  plan.reviewComment = comment;
  await plan.save();

  await recordPlanEvent(plan._id, adminUserId, "return", comment);
  await auditLog({
    action: AUDIT_ACTIONS.LESSON_PLAN_RETURN,
    entity: "LessonPlan",
    entityId: plan._id,
    userId: adminUserId,
    schoolId,
    meta: { comment },
  });

  // Notify the teacher best-effort that their plan was returned for changes.
  const returnedClass = await Class.findById(plan.classId).lean();
  const returnedSubject = await Subject.findById(plan.subjectId).lean();
  await notifyOneBestEffort(
    {
      userId: plan.teacherId,
      schoolId,
      type: NOTIFICATION_TYPES.PLAN_RETURNED,
      title: "Lesson note returned",
      message: `${returnedClass?.className || "Your class"} · ${returnedSubject?.name || "your subject"} (Week ${plan.weekNumber}) was returned for changes.`,
      link: `/dashboard/academics/lesson-notes/review/${plan._id}`,
      meta: { planId: plan._id, reviewerId: adminUserId, comment },
    },
    { label: "lesson-plan.returned" }
  );

  return plan;
};

/** Copy a plan's lessons into the next week of the same term as a new DRAFT. */
export const copyLessonPlanToNextWeek = async (schoolId, planId, actorUserId) => {
  const plan = await loadPlan(schoolId, planId);
  const classDoc = await Class.findById(plan.classId);
  if (!classDoc) throw new ApiError("Class not found", 404, "NOT_FOUND");
  const subject = await Subject.findById(plan.subjectId);
  const subjectName = subject ? subject.name : null;
  assertPlanScope(plan, classDoc, actorUserId, "teacher", subjectName);

  const lessons = await Lesson.find({ planId: plan._id });

  const term = await Term.findOne({ _id: plan.termId, schoolId });
  if (!term) throw new ApiError("Term not found", 404, "NOT_FOUND");

  const nextWeekNumber = plan.weekNumber + 1;
  const nextWeekExists = term.weeks.some((w) => w.number === nextWeekNumber);
  if (!nextWeekExists) throw new ApiError("No next week in this term", 400, "NO_NEXT_WEEK");

  const existing = await LessonPlan.findOne({
    schoolId,
    teacherId: actorUserId,
    classId,
    subjectId,
    termId: plan.termId,
    weekNumber: nextWeekNumber,
  });
  if (existing) {
    throw new ApiError(
      "A lesson plan already exists for this week",
      409,
      "PLAN_EXISTS_FOR_WEEK"
    );
  }

  const copy = new LessonPlan({
    schoolId,
    teacherId: actorUserId,
    classId,
    subjectId,
    termId: plan.termId,
    weekNumber: nextWeekNumber,
    classSize: plan.classSize,
    status: "DRAFT",
  });
  await copy.save();
  if (lessons.length) {
    await Lesson.insertMany(
      lessons.map((l) => ({ planId: copy._id, ...l }))
    );
  }
  return copy;
};

/** Create a PlanEvent audit row for a plan lifecycle transition. */
export const recordPlanEvent = async (planId, actorId, type, comment) => {
  const event = new PlanEvent({
    planId,
    actorId,
    type,
    comment: comment || "",
  });
  await event.save();
  return event;
};

/**
 * Generate a GES-layout PDF for a lesson plan.
 * Returns a Buffer containing the PDF bytes.
 */
export const exportLessonPlanPdf = async (schoolId, planId) => {
  const plan = await LessonPlan.findOne({ _id: planId, schoolId })
    .populate("teacherId", "name email")
    .populate("classId", "className level")
    .populate("subjectId", "name")
    .populate("termId", "year number")
    .lean();

  if (!plan) {
    throw new ApiError(404, "Lesson plan not found");
  }

  const lessons = await Lesson.find({ planId: plan._id })
    .sort({ day: 1 })
    .lean();

  const school = await School.findById(schoolId).lean();
  let logoBuffer = null;
  if (school?.logo) {
    try {
      if (String(school.logo).startsWith('data:')) {
        const match = String(school.logo).match(/^data:([^;]+);base64,(.*)$/s);
        if (match) logoBuffer = Buffer.from(match[2], 'base64');
      } else {
        const response = await fetch(school.logo, { signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error('Logo fetch failed');
        logoBuffer = Buffer.from(await response.arrayBuffer());
      }
    } catch {
      logoBuffer = null;
    }
  }

  const doc = new PDFDocument({ margin: 50, size: "A4", info: { Title: `Lesson Plan - ${plan.subjectId.name} - Week ${plan.weekNumber}` } });
  const chunks = [];
  doc.on("data", (chunk) => chunks.push(chunk));

  const pdfReady = new Promise((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  // ── Header ──
  const generatedAt = new Date();
  const generatedStamp = `${generatedAt.toLocaleDateString()} · ${generatedAt.toLocaleTimeString()}`;
  if (logoBuffer) {
    doc.image(logoBuffer, 50, 40, { width: 110 });
    doc.y = 175;
  }
  doc.font("Helvetica-Bold").fontSize(18).fillColor("#1c2420").text("LESSON NOTE", { align: "center" });
  doc.font("Helvetica").fontSize(11).fillColor("#5b655e").text("SukuuPay — Collect Every School Fee, Every Term", { align: "center" });
  doc.font("Helvetica-Oblique").fontSize(9).fillColor("#5b655e").text(generatedStamp, { align: "center" });
  doc.moveDown();

  const metaRows = [
    ["Class", `${plan.classId.className} (${plan.classId.level})`],
    ["Subject", plan.subjectId.name],
    ["Teacher", plan.teacherId.name],
    ["Term", `Term ${plan.termId.number} · ${plan.termId.year}`],
    ["Week", String(plan.weekNumber)],
    ["Status", plan.status],
    ["Class size", String(plan.classSize || "")],
  ];
  doc.font("Helvetica-Bold").fontSize(10);
  const startX = doc.x;
  const rowHeight = 18;
  for (const [label, value] of metaRows) {
    doc.text(label, startX, doc.y, { width: 90, align: "left", continued: true });
    doc.font("Helvetica").text(value, { align: "left" });
    doc.font("Helvetica-Bold");
    doc.moveDown(0.3);
  }
  doc.moveDown();

  // ── Days ──
  const dayOrder = { Monday: 0, Tuesday: 1, Wednesday: 2, Thursday: 3, Friday: 4 };
  const ordered = [...lessons].sort((a, b) => dayOrder[a.day] - dayOrder[b.day]);

  if (ordered.length === 0) {
    doc.font("Helvetica-Oblique").fontSize(10).fillColor("#5b655e").text("No lessons recorded for this week.");
  } else {
    for (const lesson of ordered) {
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#1c2420").text(`${lesson.day} · ${lesson.duration}`);
      doc.moveDown(0.2);

      const fieldRows = [
        ["Strand", lesson.strand],
        ["Sub strand", lesson.subStrand],
        ["Content standard", lesson.contentStandard],
        ["Indicator", lesson.indicator],
        ["Performance indicator", lesson.performanceIndicator],
        ["Core competencies", lesson.coreCompetencies],
        ["References", lesson.references],
        ["Keywords", lesson.keywords],
      ];
      for (const [label, value] of fieldRows) {
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#1c2420").text(label, { continued: true });
        doc.font("Helvetica").fontSize(8.5).fillColor("#1c2420").text(`  ${value || "—"}`);
      }
      doc.moveDown(0.3);

      // Phase table
      const phases = [
        [`Phase 1: Starter (${lesson.phase1HtmlDuration || '10 mins'})`, lesson.phase1Html, lesson.phase1Resources],
        [`Phase 2: New Learning (${lesson.phase2HtmlDuration || '40 mins'})`, lesson.phase2Html, lesson.phase2Resources],
        [`Phase 3: Reflection (${lesson.phase3HtmlDuration || '10 mins'})`, lesson.phase3Html, lesson.phase3Resources],
      ];

      const tableTop = doc.y;
      const col1X = 50;
      const col2X = 140;
      const col3X = 420;
      const col1W = 90;
      const col2W = 270;
      const col3W = 70;

      // Table header
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#5b655e");
      doc.text("Phase / duration", col1X, tableTop, { width: col1W });
      doc.text("Learners' activities", col2X, tableTop, { width: col2W });
      doc.text("Resources", col3X, tableTop, { width: col3W });
      doc.moveTo(50, tableTop + 12).lineTo(doc.page.width - 50, tableTop + 12).stroke();

      let y = tableTop + 16;
      for (const [phaseName, htmlContent, resources] of phases) {
        // Strip HTML tags roughly for PDF text
        const plain = String(htmlContent || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || "Not filled in";
        doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#1c2420").text(phaseName, col1X, y, { width: col1W });
        doc.font("Helvetica").fontSize(8.5).fillColor("#1c2420").text(plain, col2X, y, { width: col2W });
        doc.text(resources || "—", col3X, y, { width: col3W });
        // Estimate line height
        const lines = Math.ceil(plain.length / 55) || 1;
        y += Math.max(14, lines * 10 + 6);
        doc.moveTo(50, y - 2).lineTo(doc.page.width - 50, y - 2).stroke("#d8d2c6");
      }
      doc.moveDown(0.4);
    }
  }

  // ── Footer ──
  doc.moveDown();
  doc.font("Helvetica-Oblique").fontSize(8).fillColor("#5b655e").text(
    `SukuuPay — Collect Every School Fee, Every Term · ${generatedStamp}`,
    { align: "center" }
  );

  doc.end();
  return pdfReady;
};

export default {
  listLessonPlans,
  getLessonPlan,
  getLessonPlanForReview,
  createOrUpdateLessonPlan,
  submitLessonPlan,
  withdrawLessonPlan,
  approveLessonPlan,
  returnLessonPlan,
  copyLessonPlanToNextWeek,
  recordPlanEvent,
  exportLessonPlanPdf,
};
