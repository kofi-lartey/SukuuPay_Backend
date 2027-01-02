import Joi from "joi";

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

const lesson = Joi.object({
  day: Joi.string().valid("Monday","Tuesday","Wednesday","Thursday","Friday").required(),
  // Optional free-text fields: the editor emits "" for an unfilled lesson slot,
  // and Joi.string() rejects "" by default even with .optional() (which only
  // permits undefined/null). .allow('') keeps those drafts valid so an empty
  // week can be autosaved without first filling every lesson in.
  duration: Joi.string().trim().allow('').optional(),
  strand: Joi.string().trim().allow('').optional(),
  subStrand: Joi.string().trim().allow('').optional(),
  contentStandard: Joi.string().trim().allow('').optional(),
  indicator: Joi.string().trim().allow('').optional(),
  lessonNo: Joi.string().trim().allow('').optional(),
  performanceIndicator: Joi.string().trim().allow('').optional(),
  coreCompetencies: Joi.string().trim().allow('').optional(),
  references: Joi.string().trim().allow('').optional(),
  keywords: Joi.string().trim().allow('').optional(),
  phase1Html: Joi.string().allow('').optional(),
  phase2Html: Joi.string().allow('').optional(),
  phase3Html: Joi.string().allow('').optional(),
  phase1HtmlDuration: Joi.string().allow('').optional(),
  phase2HtmlDuration: Joi.string().allow('').optional(),
  phase3HtmlDuration: Joi.string().allow('').optional(),
  phase1Resources: Joi.string().allow('').optional(),
  phase2Resources: Joi.string().allow('').optional(),
  phase3Resources: Joi.string().allow('').optional(),
  phase1ResourcesHtml: Joi.string().allow('').optional(),
  phase2ResourcesHtml: Joi.string().allow('').optional(),
  phase3ResourcesHtml: Joi.string().allow('').optional(),
  boardJson: Joi.alternatives().try(Joi.array(), Joi.string()).allow(null, '').optional(),
});

/**
 * Create or update a draft lesson plan body.
 *
 * Scoped by class, subject and term, and locked to one school week (1–14).
 * Each lesson block carries one weekday plus the plan's text, resource and
 * board payloads. `lessons` is capped at five so a single request cannot
 * overwrite a whole term's worth of days in one shot.
 */
export const lessonPlanBodySchema = Joi.object({
  className: Joi.string().trim().min(1).max(100).required(),
  subjectId: Joi.string().pattern(OBJECT_ID).required(),
  termId: Joi.string().pattern(OBJECT_ID).required(),
  weekNumber: Joi.number().integer().min(1).max(14).required(),
  classSize: Joi.number().integer().min(1).optional(),
  lessons: Joi.array().items(lesson).min(1).max(5).required(),
});

/**
 * Submit a draft plan for review — scoped by term and week only; the plan
 * itself is identified from the route params or the authenticated context.
 */
export const lessonPlanSubmitSchema = Joi.object({
  termId: Joi.string().pattern(OBJECT_ID).required(),
  weekNumber: Joi.number().integer().min(1).max(14).required(),
});

/**
 * Query schema for the administrator review queue.
 *
 * The review endpoint is not a submission: it reads plans across a term and
 * week and optionally filters by status. Reusing `lessonPlanSubmitSchema` here
 * rejected the `status` query param, so every filtered view returned 400.
 */
export const lessonPlanReviewQuerySchema = Joi.object({
  termId: Joi.string().pattern(OBJECT_ID).required(),
  weekNumber: Joi.number().integer().min(1).max(14).required(),
  status: Joi.string()
    .valid('SUBMITTED', 'APPROVED', 'RETURNED', 'DRAFT')
    .optional(),
});

/**
 * Approve a plan. The comment is optional — a headmaster can sign off without
 * writing anything.
 */
export const lessonPlanApproveSchema = Joi.object({
  comment: Joi.string().trim().max(500).optional(),
});

/**
 * Return a plan for changes. The comment is required so the teacher knows what
 * to fix.
 */
export const lessonPlanReturnSchema = Joi.object({
  comment: Joi.string().trim().min(1).max(500).required(),
});

/**
 * Create or update a term. Years are locked to 2000–2100 and the term number
 * to 1–4 so a bad payload cannot corrupt the academic calendar.
 */
export const termBodySchema = Joi.object({
  year: Joi.number().integer().min(2000).max(2100).required(),
  number: Joi.number().integer().min(1).max(4).required(),
  start: Joi.date().iso().required(),
  end: Joi.date().iso().required(),
  isCurrent: Joi.boolean().optional(),
  durationWeeks: Joi.number().integer().min(1).max(24).optional(),
  gradingPeriods: Joi.array().items(Joi.object({
    key: Joi.string().trim().min(1).max(40).required(),
    name: Joi.string().trim().min(1).max(80).required(),
    startWeek: Joi.number().integer().min(1).max(24).required(),
    endWeek: Joi.number().integer().min(1).max(24).required(),
    dueDate: Joi.date().iso().optional(),
    weight: Joi.number().min(0).max(100).optional(),
  })).optional(),
  holidayWeeks: Joi.array().items(Joi.number().integer().min(1).max(24)).optional(),
  weekGenerationMode: Joi.string().valid('manual', 'auto').optional(),
  reportCardReleaseDate: Joi.date().iso().optional(),
});

/**
 * Add or update one week inside a term — identified by its number (1–14) and
 * capped by an ending date.
 */
export const weekBodySchema = Joi.object({
  number: Joi.number().integer().min(1).max(24).required(),
  endingDate: Joi.date().iso().required(),
});

/**
 * Create or update a subject. Names are trimmed and bounded so short or
 * absurdly long subject names are rejected before they reach the store.
 */
export const subjectBodySchema = Joi.object({
  name: Joi.string().trim().min(2).max(100).required(),
  isCustom: Joi.boolean().optional(),
});

/**
 * Assign a teacher to a subject. Both ids are ObjectIds — `subjectId` refers
 * to the Subject document rather than to a free-text subject name.
 */
export const subjectTeacherAssignSchema = Joi.object({
  teacherId: Joi.string().pattern(OBJECT_ID).required(),
  subjectId: Joi.string().pattern(OBJECT_ID).required(),
  canMarkAttendance: Joi.boolean().optional(),
});

/**
 * A single ObjectId supplied through a URL param — used to address one lesson
 * plan, term, week, subject or assignment by id.
 */
export const termDurationSchema = Joi.object({
  durationWeeks: Joi.number().integer().min(1).max(24).optional(),
  start: Joi.date().iso().optional(),
  end: Joi.date().iso().optional(),
  gradingPeriods: Joi.array().items(Joi.object({
    key: Joi.string().trim().min(1).max(40).required(),
    name: Joi.string().trim().min(1).max(80).required(),
    startWeek: Joi.number().integer().min(1).max(24).required(),
    endWeek: Joi.number().integer().min(1).max(24).required(),
    dueDate: Joi.date().iso().optional(),
    weight: Joi.number().min(0).max(100).optional(),
  })).optional(),
  holidayWeeks: Joi.array().items(Joi.number().integer().min(1).max(24)).optional(),
  weekGenerationMode: Joi.string().valid('manual', 'auto').optional(),
  reportCardReleaseDate: Joi.date().iso().optional(),
  isCurrent: Joi.boolean().optional(),
}).min(1);

/**
 * A single ObjectId supplied through a URL param — used to address one lesson
 * plan, term, week, subject or assignment by id.
 */
export const objectIdParamSchema = Joi.object({
  id: Joi.string().pattern(/^[0-9a-fA-F]{24}$/).required(),
});
