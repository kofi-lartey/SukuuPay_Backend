import { resolveErrorMessage } from "../middleware/errorHandler.js";
import * as calendarService from "../services/calendar.service.js";

const handle = (res, fn) =>
  fn()
    .then((data) => res.status(200).json({ success: true, data }))
    .catch((error) =>
      res.status(error.status || 400).json({
        success: false,
        message: resolveErrorMessage(error),
        ...(error.code ? { code: error.code } : {}),
      })
    );

export const getCalendarController = async (req, res) => {
  handle(res, async () => {
    const schoolId = req.user.schoolId;
    const year = req.query.year || new Date().getFullYear();
    return calendarService.getCalendar(schoolId, year);
  });
};

export const getStatusController = async (req, res) => {
  handle(res, async () => {
    const schoolId = req.user.schoolId;
    return calendarService.getStatus(schoolId);
  });
};

export const upsertCalendarController = async (req, res) => {
  handle(res, async () => {
    const schoolId = req.user.schoolId;
    return calendarService.upsertCalendar(schoolId, req.user._id, req.body);
  });
};

export const triggerController = async (req, res) => {
  handle(res, async () => {
    const schoolId = req.user.schoolId;
    const year = req.body.year || new Date().getFullYear();
    const kind = req.body.kind || "closing";
    return calendarService.triggerManual(schoolId, year, kind);
  });
};

export default {
  getCalendarController,
  getStatusController,
  upsertCalendarController,
  triggerController,
};
