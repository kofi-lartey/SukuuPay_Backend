import express from "express";
import { authenticate } from "../middleware/authenticate.js";
import { authorize } from "../middleware/authenticate.js";
import { requireSchool } from "../middleware/requireSchool.js";
import * as calendarController from "../controllers/calendar.controller.js";

const router = express.Router();

router.use(authenticate, requireSchool);

router.get("/", calendarController.getCalendarController);
router.get("/status", calendarController.getStatusController);
router.post("/", authorize("super_admin", "school_admin"), calendarController.upsertCalendarController);
router.post("/trigger", authorize("super_admin", "school_admin"), calendarController.triggerController);

export const calendarRoute = router;
export default router;
