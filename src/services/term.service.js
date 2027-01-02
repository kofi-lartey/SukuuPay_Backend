import ApiError from "../utils/ApiError.js";
import { Term } from "../models/Term.js";
import { LessonPlan } from "../models/LessonPlan.js";
import { School } from "../models/schoolModel.js";
import { log as auditLog } from "../utils/auditService.js";
import { AUDIT_ACTIONS } from "../config/constants.js";

/** Generate `count` consecutive weekly entries starting from `startDate`. */
const generateWeeks = (startDate, count, holidayWeeks = []) => {
  const weeks = [];
  const holidays = new Set((holidayWeeks || []).map(Number));
  for (let i = 1; i <= count; i++) {
    if (holidays.has(i)) continue;
    const ending = new Date(startDate);
    ending.setDate(ending.getDate() + i * 7 - 1);
    weeks.push({ number: i, endingDate: ending });
  }
  return weeks;
};

/** Validate grading period ranges against a term duration. */
export const validateGradingPeriods = (periods, durationWeeks) => {
  if (!Array.isArray(periods)) return null;
  for (const p of periods) {
    if (p.startWeek < 1 || p.endWeek < p.startWeek) {
      throw new ApiError('Invalid grading period range', 400, 'VALIDATION_ERROR');
    }
    if (durationWeeks && p.endWeek > durationWeeks) {
      throw new ApiError('Grading period exceeds term duration', 400, 'VALIDATION_ERROR');
    }
  }
  return periods;
};
export const getConfiguredTermIdentity = (academic = {}) => {
  const yearMatch = /^(\d{4})(?:\/\d{4})?$/.exec(
    String(academic.currentYear || "").trim()
  );
  const termMatch = /term\s*(\d+)/i.exec(
    String(academic.currentTerm || "").trim()
  );
  const year = Number(yearMatch?.[1]);
  const number = Number(termMatch?.[1]);

  if (!yearMatch || !termMatch || number < 1 || number > 4) return null;
  return { year, number };
};

/** Create/restore the backing document needed by lesson plans for this term. */
const ensureConfiguredTerm = async (schoolId, academic) => {
  const identity = getConfiguredTermIdentity(academic);
  if (!identity) return null;

  let term = await Term.findOne({
    schoolId,
    year: identity.year,
    number: identity.number,
  });

  let created = false;
  if (!term) {
    term = new Term({
      schoolId,
      ...identity,
      start: null,
      end: null,
      weeks: [],
      isCurrent: true,
    });
    try {
      await term.save();
      created = true;
    } catch (error) {
      if (error.code !== 11000) throw error;
      term = await Term.findOne({
        schoolId,
        year: identity.year,
        number: identity.number,
      });
      if (!term) throw error;
    }
  }

  let changed = created;
  if (term.deletedAt) {
    term.deletedAt = null;
    changed = true;
  }
  if (!term.isCurrent) {
    term.isCurrent = true;
    changed = true;
  }
  if (changed) await term.save();
  await Term.updateMany(
    { schoolId, _id: { $ne: term._id }, isCurrent: true },
    { isCurrent: false }
  );
  return term;
};

/** Resolve the active lesson-plan term from the school's Academic Calendar. */
export const resolveConfiguredCurrentTerm = (terms, academic = {}) => {
  const identity = getConfiguredTermIdentity(academic);
  if (identity) {
    const configured = terms.find(
      (term) =>
        Number(term.year) === identity.year &&
        Number(term.number) === identity.number
    );
    if (configured) return configured;
  }
  return terms.find((term) => term.isCurrent) || terms[0] || null;
};

/** List a school's terms, ensuring its configured active term exists. */
export const listTerms = async (schoolId) => {
  const school = await School.findOne({ _id: schoolId, deletedAt: null })
    .select("academic.currentYear academic.currentTerm")
    .lean();
  await ensureConfiguredTerm(schoolId, school?.academic);
  const terms = await Term.find({ schoolId, deletedAt: null }).sort({
    year: 1,
    number: 1,
  });
  const activeTerm = resolveConfiguredCurrentTerm(terms, school?.academic);
  const activeTermId = activeTerm ? String(activeTerm._id) : null;

  return terms.map((term) => ({
    ...term.toObject(),
    isCurrent: String(term._id) === activeTermId,
  }));
};

/** Maximum week number referenced by lesson plans for a term. */
const getMaxReferencedWeek = async (schoolId, termId) => {
  const doc = await LessonPlan.findOne({ schoolId, termId })
    .sort({ weekNumber: -1 })
    .select('weekNumber')
    .lean();
  return doc?.weekNumber || 0;
};

export const setTermDuration = async (schoolId, termId, actorUserId, updates) => {
  return updateTerm(schoolId, termId, actorUserId, { ...updates, weekGenerationMode: updates.weekGenerationMode || 'auto' });
};
export const getTerm = async (schoolId, termId) => {
  const term = await Term.findOne({ _id: termId, schoolId, deletedAt: null });
  if (!term) throw new ApiError("Term not found", 404, "NOT_FOUND");
  return term;
};

/**
 * Create a term. When isCurrent is set, every other live term for the school
 * is demoted so exactly one term is current at a time.
 */
export const createTerm = async (
  schoolId,
  actorUserId,
  { year, number, start, end, isCurrent, durationWeeks, gradingPeriods, holidayWeeks, weekGenerationMode, reportCardReleaseDate }
) => {
  if (isCurrent) {
    await Term.updateMany({ schoolId, isCurrent: true }, { isCurrent: false });
  }
  const resolvedDuration = durationWeeks || (Array.isArray(gradingPeriods) ? null : null);
  const term = new Term({
    schoolId,
    year,
    number,
    start,
    end,
    isCurrent: Boolean(isCurrent),
    durationWeeks: durationWeeks ?? 13,
    gradingPeriods: Array.isArray(gradingPeriods) ? gradingPeriods : [],
    holidayWeeks: Array.isArray(holidayWeeks) ? holidayWeeks : [],
    weekGenerationMode: weekGenerationMode || 'manual',
    reportCardReleaseDate: reportCardReleaseDate || null,
  });
  // Auto-generate weekly grid when a duration and start date are supplied.
  if (weekGenerationMode === 'auto' && durationWeeks && start) {
    const generated = generateWeeks(new Date(start), durationWeeks, holidayWeeks);
    term.weeks = generated;
    term.durationWeeks = durationWeeks;
    term.end = generated.length
      ? generated[generated.length - 1].endingDate
      : end;
  }
  await term.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Term",
    entityId: term._id,
    userId: actorUserId,
    schoolId,
    meta: { year, number, isCurrent: term.isCurrent, durationWeeks: term.durationWeeks },
  });
  return term;
};

/**
 * Update a term. When isCurrent is flipped to true, other current terms are
 * demoted first.
 */
export const updateTerm = async (schoolId, termId, actorUserId, updates) => {
  const term = await getTerm(schoolId, termId);
  const writable = [
    "year", "number", "start", "end", "isCurrent",
    "durationWeeks", "gradingPeriods", "holidayWeeks",
    "weekGenerationMode", "reportCardReleaseDate",
  ];
  for (const field of writable) {
    if (updates[field] !== undefined) term[field] = updates[field];
  }
  if (updates.gradingPeriods !== undefined) {
    validateGradingPeriods(updates.gradingPeriods, term.durationWeeks);
  }
  // Regenerate weeks when duration/start/mode change requested.
  if (
    updates.weekGenerationMode === 'auto' &&
    (updates.durationWeeks !== undefined || updates.start !== undefined || updates.holidayWeeks !== undefined)
  ) {
    const duration = term.durationWeeks || updates.durationWeeks;
    const start = term.start || updates.start;
    if (duration && start) {
      // Refuse shrinking below referenced weeks.
      const maxReferenced = await getMaxReferencedWeek(schoolId, termId);
      if (duration < maxReferenced) {
        throw new ApiError(
          `Term duration cannot be less than week ${maxReferenced} which is referenced by lesson plans`,
          409,
          'WEEK_IN_USE'
        );
      }
      term.weeks = generateWeeks(new Date(start), duration, term.holidayWeeks);
      term.end = term.weeks.length
        ? term.weeks[term.weeks.length - 1].endingDate
        : term.end;
    }
  }
  if (updates.isCurrent === true) {
    await Term.updateMany(
      { schoolId, _id: { $ne: termId }, isCurrent: true },
      { isCurrent: false }
    );
  }
  await term.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Term",
    entityId: term._id,
    userId: actorUserId,
    schoolId,
    meta: updates,
  });
  return term;
};

/**
 * Add a week to a term. Number must be an integer 1-14 and unique within the
 * term's existing weeks.
 */
export const addWeek = async (schoolId, termId, actorUserId, { number, endingDate }) => {
  const term = await getTerm(schoolId, termId);
  if (!Number.isInteger(number) || number < 1 || number > 24) {
    throw new ApiError("Week number must be an integer between 1 and 14", 400, "VALIDATION_ERROR");
  }
  if (term.weeks.some((w) => w.number === number)) {
    throw new ApiError("Week number already exists in this term", 409, "WEEK_EXISTS");
  }
  term.weeks.push({ number, endingDate });
  term.weeks.sort((a, b) => a.number - b.number);
  term.markModified("weeks");
  await term.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Term",
    entityId: term._id,
    userId: actorUserId,
    schoolId,
    meta: { action: "add_week", number, endingDate },
  });
  return term;
};

/** Update the ending date of an existing week within a term. */
export const updateWeek = async (schoolId, termId, weekNumber, actorUserId, { endingDate }) => {
  const term = await getTerm(schoolId, termId);
  const week = term.weeks.find((w) => w.number === weekNumber);
  if (!week) throw new ApiError("Week not found", 404, "NOT_FOUND");
  week.endingDate = endingDate;
  term.markModified("weeks");
  await term.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Term",
    entityId: term._id,
    userId: actorUserId,
    schoolId,
    meta: { action: "update_week", weekNumber, endingDate },
  });
  return term;
};

/**
 * Remove a week from a term. Refused when any lesson plan references the
 * week, since the weekly grid depends on it.
 */
export const removeWeek = async (schoolId, termId, weekNumber, actorUserId) => {
  const term = await getTerm(schoolId, termId);
  const referenced = await LessonPlan.exists({ schoolId, termId, weekNumber });
  if (referenced) {
    throw new ApiError(
      "Week is referenced by lesson plans and cannot be removed",
      409,
      "WEEK_IN_USE"
    );
  }
  term.weeks = term.weeks.filter((w) => w.number !== weekNumber);
  term.markModified("weeks");
  await term.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Term",
    entityId: term._id,
    userId: actorUserId,
    schoolId,
    meta: { action: "remove_week", weekNumber },
  });
  return term;
};

export default {
  listTerms,
  getTerm,
  createTerm,
  updateTerm,
  addWeek,
  updateWeek,
  removeWeek,
};
