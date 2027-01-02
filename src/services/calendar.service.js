import mongoose from "mongoose";
import { SchoolCalendar } from "../models/SchoolCalendar.js";
import { CalendarEvent } from "../models/CalendarEvent.js";
import { Notification } from "../models/Notification.js";
import { User } from "../models/userModel.js";
import { Student } from "../models/studentModel.js";
import { School } from "../models/schoolModel.js";
import { NOTIFICATION_TYPES } from "../config/constants.js";
import { notifyManyBestEffort } from "./notification.service.js";
import { submitMessage } from "./sms.service.js";
import * as auditService from "../utils/auditService.js";

const TZ = "Africa/Accra";

const fmtDate = (d) =>
  new Date(d).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: TZ,
  });

const VACATED_MESSAGE = (reopeningDate) =>
  `School has vacated and will be reopening on ${reopeningDate}.`;

const REOPENING_MESSAGE = (reopeningDate) =>
  `School is reopening on ${reopeningDate}.`;

const validateDates = ({ opensAt, closesAt, reopensAt, terms }) => {
  const o = new Date(opensAt);
  const c = new Date(closesAt);
  const r = new Date(reopensAt);
  if (Number.isNaN(o.getTime()) || Number.isNaN(c.getTime()) || Number.isNaN(r.getTime())) {
    throw new Error("opensAt, closesAt and reopensAt must be valid dates");
  }
  if (o > c) throw new Error("opensAt must be on or before closesAt");
  if (c >= r) throw new Error("reopensAt must be after closesAt");
  if (Array.isArray(terms)) {
    for (const t of terms) {
      if (!t || !t.opensAt || !t.closesAt) continue;
      const to = new Date(t.opensAt);
      const tc = new Date(t.closesAt);
      if (Number.isNaN(to.getTime()) || Number.isNaN(tc.getTime())) throw new Error("term dates must be valid");
      if (to > tc) throw new Error("term opensAt must be on or before closesAt");
    }
  }
};

export const getCalendar = async (schoolId, year) => {
  return SchoolCalendar.findOne({ schoolId, year: Number(year) }).lean();
};

export const upsertCalendar = async (schoolId, userId, payload) => {
  const year = Number(payload.year);
  if (!year || year < 2000 || year > 2100) throw new Error("year is required");
  validateDates(payload);
  const update = {
    year,
    termCount: payload.termCount || (Array.isArray(payload.terms) ? payload.terms.length : 3),
    terms: Array.isArray(payload.terms) ? payload.terms : [],
    opensAt: new Date(payload.opensAt),
    closesAt: new Date(payload.closesAt),
    reopensAt: new Date(payload.reopensAt),
    lastEditedBy: userId || null,
  };
  const doc = await SchoolCalendar.findOneAndUpdate(
    { schoolId, year },
    { $set: update, $setOnInsert: { schoolId, status: "upcoming" } },
    { upsert: true, new: true, runValidators: true }
  );
  return doc.toJSON ? doc.toJSON() : doc;
};

export const getStatus = async (schoolId) => {
  const now = new Date();
  const cal = await SchoolCalendar.findOne({ schoolId }).sort({ year: -1 }).lean();
  if (!cal) return { status: "unknown", calendar: null };
  let status = cal.status;
  if (status === "upcoming" && now >= new Date(cal.opensAt)) status = "active";
  if ((status === "active" || status === "closing") && now >= new Date(cal.closesAt)) status = "vacated";
  if (status === "vacated" && now >= new Date(cal.reopensAt)) status = "reopening";
  return { status, calendar: cal };
};

const ensureEvent = async (schoolId, year, kind, scheduledFor) => {
  const key = `school:${schoolId}:${year}:${kind}`;
  try {
    const doc = await CalendarEvent.create({
      schoolId,
      year,
      kind,
      scheduledFor,
      notificationKey: key,
      status: "pending",
    });
    return { doc, created: true };
  } catch (err) {
    if (err && (err.code === 11000 || /duplicate key/i.test(err.message || ""))) {
      const existing = await CalendarEvent.findOne({ notificationKey: key });
      return { doc: existing, created: false };
    }
    throw err;
  }
};

const fanOutInApp = async (schoolId, type, title, message, meta, link) => {
  const users = await User.find({ schoolId, role: { $in: ["teacher", "student", "school_admin", "accountant", "super_admin"] } })
    .select("_id schoolId")
    .lean();
  const rows = users.map((u) => ({
    userId: u._id,
    schoolId,
    type,
    title,
    message,
    link: link || null,
    meta: meta || {},
    severity: "critical",
  }));
  return notifyManyBestEffort(rows, { label: `calendar:${type}` });
};

const sendParentSms = async (school, message) => {
  const students = await Student.find({ schoolId: school._id, deletedAt: { $exists: false } }).lean();
  const targets = new Map();
  for (const st of students) {
    for (const p of st.parents || []) {
      if (p.isPrimary && p.phone) targets.set(p.phone, p);
    }
  }
  let sent = 0;
  let skipped = 0;
  for (const [phone] of targets) {
    try {
      await submitMessage({ to: phone, body: message, school });
      sent += 1;
    } catch (e) {
      skipped += 1;
      console.error("[CALENDAR] parent SMS failed:", e && e.message);
    }
  }
  return { sent, skipped };
};

export const dispatchClosing = async (calendar) => {
  const school = await School.findById(calendar.schoolId).lean();
  if (!school) return { ok: false, reason: "school_not_found" };

  const { doc: event, created } = await ensureEvent(
    calendar.schoolId,
    calendar.year,
    "closing",
    calendar.closesAt
  );
  if (!event) return { ok: false, reason: "event_create_failed" };
  if (!created && event.status === "dispatched") {
    return { ok: true, skipped: true, reason: "already_dispatched" };
  }

  const reopeningDate = fmtDate(calendar.reopensAt);
  const message = VACATED_MESSAGE(reopeningDate);
  const meta = {
    schoolId: String(calendar.schoolId),
    year: calendar.year,
    closesAt: calendar.closesAt,
    reopensAt: calendar.reopensAt,
    reopeningDate,
  };

  const inApp = await fanOutInApp(
    calendar.schoolId,
    NOTIFICATION_TYPES.SCHOOL_VACATED,
    "School has vacated",
    message,
    meta,
    "/dashboard"
  );

  const sms = await sendParentSms(school, message);

  const counts = {
    inApp: inApp.written || 0,
    sms: sms.sent || 0,
    email: 0,
    skipped: sms.skipped || 0,
    failed: 0,
  };

  await CalendarEvent.updateOne(
    { _id: event._id },
    { $set: { status: "dispatched", dispatchedAt: new Date(), counts, meta } }
  );

  await SchoolCalendar.updateOne(
    { _id: calendar._id },
    { $set: { status: "vacated", closingEventId: event._id, closingNotifiedAt: new Date() } }
  );

  try {
    await auditService.log({
      action: "calendar.vacated.notified",
      entity: "SchoolCalendar",
      entityId: calendar._id,
      userId: null,
      schoolId: calendar.schoolId,
      meta: { year: calendar.year, counts },
    });
  } catch (e) {
    console.error("[CALENDAR] audit failed:", e && e.message);
  }

  return { ok: true, created, counts };
};

export const dispatchReopening = async (calendar) => {
  const school = await School.findById(calendar.schoolId).lean();
  if (!school) return { ok: false, reason: "school_not_found" };

  const { doc: event, created } = await ensureEvent(
    calendar.schoolId,
    calendar.year,
    "reopening",
    calendar.reopensAt
  );
  if (!event) return { ok: false, reason: "event_create_failed" };
  if (!created && event.status === "dispatched") {
    return { ok: true, skipped: true, reason: "already_dispatched" };
  }

  const reopeningDate = fmtDate(calendar.reopensAt);
  const message = REOPENING_MESSAGE(reopeningDate);
  const meta = {
    schoolId: String(calendar.schoolId),
    year: calendar.year,
    reopensAt: calendar.reopensAt,
    reopeningDate,
  };

  const inApp = await fanOutInApp(
    calendar.schoolId,
    NOTIFICATION_TYPES.SCHOOL_REOPENING,
    "School is reopening",
    message,
    meta,
    "/dashboard"
  );

  await CalendarEvent.updateOne(
    { _id: event._id },
    { $set: { status: "dispatched", dispatchedAt: new Date(), counts: { inApp: inApp.written || 0 }, meta } }
  );

  await SchoolCalendar.updateOne(
    { _id: calendar._id },
    { $set: { status: "active", reopeningEventId: event._id, reopeningNotifiedAt: new Date() } }
  );

  try {
    await auditService.log({
      action: "calendar.reopening.notified",
      entity: "SchoolCalendar",
      entityId: calendar._id,
      userId: null,
      schoolId: calendar.schoolId,
      meta: { year: calendar.year, counts: { inApp: inApp.written || 0 } },
    });
  } catch (e) {
    console.error("[CALENDAR] audit failed:", e && e.message);
  }

  return { ok: true, created, counts: { inApp: inApp.written || 0 } };
};

export const runSweep = async () => {
  const now = new Date();
  const cals = await SchoolCalendar.find({
    $or: [
      { status: { $in: ["upcoming", "active"] }, closesAt: { $lte: now }, closingEventId: null },
      { status: "vacated", reopensAt: { $lte: now }, reopeningEventId: null },
    ],
  }).lean();

  const results = [];
  for (const cal of cals) {
    try {
      if (cal.closingEventId === null && new Date(cal.closesAt) <= now && cal.status !== "vacated") {
        results.push(await dispatchClosing(cal));
      } else if (cal.reopeningEventId === null && new Date(cal.reopensAt) <= now && cal.status === "vacated") {
        results.push(await dispatchReopening(cal));
      }
    } catch (e) {
      console.error("[CALENDAR-SWEEP] failed for", cal._id, e && e.message);
      results.push({ ok: false, reason: e && e.message });
    }
  }
  return { processed: cals.length, results };
};

export const triggerManual = async (schoolId, year, kind) => {
  const cal = await SchoolCalendar.findOne({ schoolId, year: Number(year) }).lean();
  if (!cal) throw new Error("calendar not found");
  if (kind === "closing") return dispatchClosing(cal);
  if (kind === "reopening") return dispatchReopening(cal);
  throw new Error("unknown kind");
};

export default {
  getCalendar,
  upsertCalendar,
  getStatus,
  runSweep,
  dispatchClosing,
  dispatchReopening,
  triggerManual,
};
