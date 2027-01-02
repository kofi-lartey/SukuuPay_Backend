import express from "express";
import { authenticate } from "../middleware/authenticate.js";
import { requireSchoolAdmin } from "../middleware/roles.js";
import { requireTeacher } from "../middleware/roles.js";
import { requireSchool } from "../middleware/requireSchool.js";
import { validate } from "../middleware/validate.js";
import {
  listLessonPlansForReviewController,
  getLessonPlanForReviewController,
  approveLessonPlanController,
  returnLessonPlanController,
  exportLessonPlanPdfController,
  listTermsController,
  createTermController,
  updateTermController,
  updateTermDurationController,
  addWeekController,
  updateWeekController,
  removeWeekController,
  listSubjectsController,
  createSubjectController,
  updateSubjectController,
  deleteSubjectController,
} from "../controllers/lessonPlan.controller.js";
import {
  lessonPlanSubmitSchema,
  lessonPlanReviewQuerySchema,
  lessonPlanApproveSchema,
  lessonPlanReturnSchema,
  termBodySchema,
  termDurationSchema,
  weekBodySchema,
  subjectBodySchema,
  objectIdParamSchema,
} from "../validations/lessonPlan.validation.js";

/**
 * The headmaster's academic console for lesson plans — review, approval and
 * term/week/subject configuration.
 *
 * Mounted at `/api/admin/lesson-plans` from `routes/index.js` — the router is
 * mounted at `/admin`, so every path below answers `/admin/lesson-plans/*`.
 *
 * ## The gate, per route
 *
 * `authenticate` runs for everything (applied once below). Each route then
 * names the role it needs (`requireSchoolAdmin` for every route here) and then
 * `requireSchool` (an unlinked account gets `409 SCHOOL_NOT_LINKED`, after the
 * role check — an account with no school belongs in onboarding, not a
 * permissions error).
 *
 * `schoolId` is read from the token in the controllers and is never taken from
 * the body or params, so a caller cannot reach another school's data.
 */
const router = express.Router();

router.use(authenticate);

// ── Review queue ──
// `GET /review` is literal and is registered ahead of `GET /review/:id`, so
// the queue read can never be captured by the param route.
router.get(
  "/review",
  requireSchoolAdmin,
  requireSchool,
  validate(lessonPlanReviewQuerySchema, "query"),
  listLessonPlansForReviewController
);

router.get(
  "/review/:id",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  getLessonPlanForReviewController
);

router.get(
  "/review/:id/pdf",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  exportLessonPlanPdfController
);

router.post(
  "/review/:id/approve",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  validate(lessonPlanApproveSchema, "body"),
  approveLessonPlanController
);

router.post(
  "/review/:id/return",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  validate(lessonPlanReturnSchema, "body"),
  returnLessonPlanController
);

// ── Terms ──
router.get("/terms", requireTeacher, requireSchool, listTermsController);
router.post(
  "/terms",
  requireSchoolAdmin,
  requireSchool,
  validate(termBodySchema, "body"),
  createTermController
);
router.put(
  "/terms/:id",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  validate(termBodySchema, "body"),
  updateTermController
);

router.put(
  "/terms/:id/duration",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  validate(termDurationSchema, "body"),
  updateTermDurationController
);

// ── Weeks inside a term ──
// `:termId` is an ObjectId param, `:weekNumber` is a number. The literal
// `/weeks` route is registered ahead of the `:weekNumber` param routes so a
// week number can never shadow the collection path.
router.post(
  "/terms/:termId/weeks",
  requireSchoolAdmin,
  requireSchool,
  validate(weekBodySchema, "body"),
  addWeekController
);
router.put(
  "/terms/:termId/weeks/:weekNumber",
  requireSchoolAdmin,
  requireSchool,
  validate(weekBodySchema, "body"),
  updateWeekController
);
router.delete(
  "/terms/:termId/weeks/:weekNumber",
  requireSchoolAdmin,
  requireSchool,
  removeWeekController
);

// ── Subjects ──
router.get("/subjects", requireTeacher, requireSchool, listSubjectsController);
router.post(
  "/subjects",
  requireSchoolAdmin,
  requireSchool,
  validate(subjectBodySchema, "body"),
  createSubjectController
);
router.put(
  "/subjects/:id",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  validate(subjectBodySchema, "body"),
  updateSubjectController
);
router.delete(
  "/subjects/:id",
  requireSchoolAdmin,
  requireSchool,
  validate(objectIdParamSchema, "params"),
  deleteSubjectController
);

export const adminLessonPlanRoute = router;
export default router;
