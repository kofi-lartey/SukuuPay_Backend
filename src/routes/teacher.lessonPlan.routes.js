import express from "express";
import { authenticate } from "../middleware/authenticate.js";
import { requireTeacher } from "../middleware/roles.js";
import { requireSchool } from "../middleware/requireSchool.js";
import { validate } from "../middleware/validate.js";
import {
  listMyLessonPlansController,
  getMyLessonPlanController,
  saveLessonPlanController,
  submitLessonPlanController,
  withdrawLessonPlanController,
  copyLessonPlanController,
  exportLessonPlanPdfController,
  listTermsController,
  listTeacherSubjectsController,
} from "../controllers/lessonPlan.controller.js";
import {
  lessonPlanBodySchema,
  lessonPlanSubmitSchema,
  objectIdParamSchema,
} from "../validations/lessonPlan.validation.js";

/**
 * The teacher portal's lesson-plan surface.
 *
 * Mounted at `/api/teacher/lesson-plans` from `routes/index.js`.
 *
 * ## The gate
 *
 * Every route runs `authenticate`, `requireTeacher` and `requireSchool` at the
 * router level, so a teacher without a linked school is sent into onboarding
 * rather than refused with a permissions error. `schoolId` is read from the
 * token in the controllers and is never taken from the body or params, so a
 * caller cannot reach another school's plans.
 */
const router = express.Router();

router.use(authenticate, requireTeacher, requireSchool);

// ── Reference data (terms/weeks/subjects) ──
router.get("/terms", listTermsController);
router.get("/subjects", listTeacherSubjectsController);

// ── My lesson plans ──
// `GET /` is the literal list route and is registered ahead of `GET /:id`, so
// a plan list can never be captured by the param route.
router.get("/", listMyLessonPlansController);

router.get(
  "/:id",
  validate(objectIdParamSchema, "params"),
  getMyLessonPlanController
);

router.put(
  "/:id",
  validate(objectIdParamSchema, "params"),
  validate(lessonPlanBodySchema, "body"),
  saveLessonPlanController
);

router.post(
  "/:id/submit",
  validate(objectIdParamSchema, "params"),
  validate(lessonPlanSubmitSchema, "body"),
  submitLessonPlanController
);

router.post(
  "/:id/withdraw",
  validate(objectIdParamSchema, "params"),
  withdrawLessonPlanController
);

router.post(
  "/:id/copy-next-week",
  validate(objectIdParamSchema, "params"),
  copyLessonPlanController
);

router.get(
  "/:id/pdf",
  validate(objectIdParamSchema, "params"),
  exportLessonPlanPdfController
);

export const lessonPlanRoute = router;
export default router;
