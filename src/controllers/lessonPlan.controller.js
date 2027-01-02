import {
  listLessonPlans,
  getLessonPlan,
  getLessonPlanForReview,
  createOrUpdateLessonPlan,
  submitLessonPlan,
  withdrawLessonPlan,
  approveLessonPlan,
  returnLessonPlan,
  copyLessonPlanToNextWeek,
  exportLessonPlanPdf,
} from "../services/lessonPlan.service.js";
import {
  listTerms,
  createTerm,
  updateTerm,
  addWeek,
  updateWeek,
  removeWeek,
} from "../services/term.service.js";
import {
  listSubjects,
  listSubjectsForTeacher,
  createSubject,
  updateSubject,
  deleteSubject,
} from "../services/subject.service.js";
import { resolveErrorMessage } from "../middleware/errorHandler.js";

/**
 * Lesson notes portal controllers.
 *
 * Teacher-facing exports scope every call to the requesting teacher
 * (`req.user.schoolId`, `req.user._id`) and are gated by `requireTeacher` in the
 * route layer. Admin-facing exports scope to the school and require
 * `requireSchoolAdmin`; `approveLessonPlanController` and
 * `returnLessonPlanController` additionally pass a `comment` (defaulting to ""
 * when undefined) and spread `error.meta` so missing-fields lists surface on
 * submit/validation failures. Every export resolves the school scope from the
 * token, calls a service, and shapes the `{ success, message, data }` envelope;
 * every error goes through `resolveErrorMessage`.
 */

export const listMyLessonPlansController = async (req, res) => {
  try {
    const result = await listLessonPlans(req.user.schoolId, {
      teacherId: req.user._id,
      termId: req.query.termId,
      weekNumber: req.query.weekNumber,
      status: req.query.status,
    });
    return res.status(200).json({ success: true, message: "My lesson plans loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const getMyLessonPlanController = async (req, res) => {
  try {
    const result = await getLessonPlan(
      req.user.schoolId,
      req.params.id,
      req.user._id,
      req.user.role
    );
    return res.status(200).json({ success: true, message: "Lesson plan loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const saveLessonPlanController = async (req, res) => {
  try {
    const result = await createOrUpdateLessonPlan(
      req.user.schoolId,
      req.user._id,
      req.user.role,
      req.body
    );
    return res.status(200).json({ success: true, message: "Lesson plan saved", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const submitLessonPlanController = async (req, res) => {
  try {
    const result = await submitLessonPlan(req.user.schoolId, req.params.id, req.user._id);
    return res.status(200).json({ success: true, message: "Lesson plan submitted", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const withdrawLessonPlanController = async (req, res) => {
  try {
    const result = await withdrawLessonPlan(req.user.schoolId, req.params.id, req.user._id);
    return res.status(200).json({ success: true, message: "Lesson plan withdrawn", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const copyLessonPlanController = async (req, res) => {
  try {
    const result = await copyLessonPlanToNextWeek(req.user.schoolId, req.params.id, req.user._id);
    return res.status(200).json({ success: true, message: "Lesson plan copied to next week", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const listLessonPlansForReviewController = async (req, res) => {
  try {
    const result = await listLessonPlans(req.user.schoolId, {
      termId: req.query.termId,
      weekNumber: req.query.weekNumber,
      status: req.query.status,
    });
    return res.status(200).json({ success: true, message: "Review queue loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const getLessonPlanForReviewController = async (req, res) => {
  try {
    const result = await getLessonPlanForReview(req.user.schoolId, req.params.id);
    return res.status(200).json({ success: true, message: "Lesson plan loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const approveLessonPlanController = async (req, res) => {
  try {
    const result = await approveLessonPlan(
      req.user.schoolId,
      req.params.id,
      req.user._id,
      req.body.comment ?? ""
    );
    return res.status(200).json({ success: true, message: "Lesson plan approved", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const returnLessonPlanController = async (req, res) => {
  try {
    const result = await returnLessonPlan(
      req.user.schoolId,
      req.params.id,
      req.user._id,
      req.body.comment ?? ""
    );
    return res.status(200).json({ success: true, message: "Lesson plan returned", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const exportLessonPlanPdfController = async (req, res) => {
  try {
    const pdfBuffer = await exportLessonPlanPdf(req.user.schoolId, req.params.id);
    const plan = await getLessonPlanForReview(req.user.schoolId, req.params.id);
    const filename = `lesson-plan-${plan.subjectId.name.replace(/\s+/g, "_")}-week-${plan.weekNumber}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", pdfBuffer.length);
    return res.status(200).send(pdfBuffer);
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const listTermsController = async (req, res) => {
  try {
    const result = await listTerms(req.user.schoolId);
    return res.status(200).json({ success: true, message: "Terms loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const createTermController = async (req, res) => {
  try {
    const result = await createTerm(req.user.schoolId, req.user._id, req.body);
    return res.status(201).json({ success: true, message: "Term created", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const updateTermController = async (req, res) => {
  try {
    const result = await updateTerm(req.user.schoolId, req.params.id, req.user._id, req.body);
    return res.status(200).json({ success: true, message: "Term updated", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const updateTermDurationController = async (req, res) => {
  try {
    const result = await updateTerm(req.user.schoolId, req.params.id, req.user._id, req.body);
    return res.status(200).json({ success: true, message: "Term duration updated", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const addWeekController = async (req, res) => {
  try {
    const result = await addWeek(req.user.schoolId, req.params.termId, req.user._id, req.body);
    return res.status(200).json({ success: true, message: "Week added", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const updateWeekController = async (req, res) => {
  try {
    const result = await updateWeek(
      req.user.schoolId,
      req.params.termId,
      req.params.weekNumber,
      req.user._id,
      req.body
    );
    return res.status(200).json({ success: true, message: "Week updated", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const removeWeekController = async (req, res) => {
  try {
    const result = await removeWeek(
      req.user.schoolId,
      req.params.termId,
      req.params.weekNumber,
      req.user._id
    );
    return res.status(200).json({ success: true, message: "Week removed", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const listSubjectsController = async (req, res) => {
  try {
    const result = await listSubjects(req.user.schoolId);
    return res.status(200).json({ success: true, message: "Subjects loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const listTeacherSubjectsController = async (req, res) => {
  try {
    const result = await listSubjectsForTeacher(
      req.user.schoolId,
      req.user.assignedClasses || []
    );
    return res.status(200).json({ success: true, message: "Subjects loaded", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const createSubjectController = async (req, res) => {
  try {
    const result = await createSubject(req.user.schoolId, req.user._id, req.body);
    return res.status(201).json({ success: true, message: "Subject created", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const updateSubjectController = async (req, res) => {
  try {
    const result = await updateSubject(req.user.schoolId, req.params.id, req.user._id, req.body);
    return res.status(200).json({ success: true, message: "Subject updated", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};

export const deleteSubjectController = async (req, res) => {
  try {
    const result = await deleteSubject(req.user.schoolId, req.params.id, req.user._id);
    return res.status(200).json({ success: true, message: "Subject deleted", data: result });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
      ...(error.meta ? { meta: error.meta } : {}),
    });
  }
};
