import cron from "cron";
import { Attendance } from "../models/Attendance.js";
import { Student } from "../models/studentModel.js";
import { School } from "../models/schoolModel.js";
import { log as auditLog } from "../utils/auditService.js";
import { AUDIT_ACTIONS } from "../config/constants.js";
import { sendSms } from "../utils/smsService.js";
import {
  isoDay,
  daysBetween,
  resolveTermRange,
  resolveSchoolAcademicYear,
} from "../utils/termDates.js";

/**
 * The student attendance backstop sweep.
 *
 * Runs once a day after school hours (18:00 Accra) and marks every school day
 * in the recent window for which no register was taken as `missed`. A day with
 * no `Attendance` row is not "unknown" — it is an unrecorded absence, and it
 * must count toward the attendance percentage that feeds student reports,
 * parent notifications, administrative analytics and the parent calendar.
 *
 * The sweep is idempotent: the unique index on `{ schoolId, studentId, date }`
 * means a day that already has a mark (present, late, absent, excused, holiday)
 * is never touched, and a teacher's later bulk-register submission overwrites
 * the `missed` row and clears `autoMarked`. It only ever inserts, never
 * overwrites.
 *
 * The window is the last six weekdays up to yesterday (Accra time), bounded so
 * a single run cannot explode, and wide enough to survive a weekend or a missed
 * cron cycle without leaving Friday's register uncounted. Days outside the
 * school's current term are skipped.
 */
const SCHEDULE = "0 18 * * *";
const TIMEZONE = "Africa/Accra";
const WINDOW_DAYS = 6;

const startOfAccraDay = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) throw new Error("Invalid date");
  date.setUTCHours(0, 0, 0, 0);
  return date;
};

const isSchoolDay = (date) => {
  const day = date.getUTCDay();
  return day !== 0 && day !== 6;
};

/** The school's current term, falling back to Term 1 like the server does. */
const termForSchool = (school) =>
  String(school?.academic?.currentTerm || "Term 1").trim() || "Term 1";

/** The parent most likely to be reached, preferring the primary flag. */
const primaryParent = (student) => {
  const parents = Array.isArray(student.parents) ? student.parents : [];
  return (
    parents.find((p) => p.isPrimary && p.isAlive !== false) || parents[0] || null
  );
};

/**
 * Mark every unrecorded school day in the window as `missed` for every active
 * student of the given schools. Returns `{ marked, smsSent }`.
 *
 * Callable directly (e.g. from a one-off backfill script or an on-demand
 * endpoint) as well as from the cron tick.
 */
export const runStudentAttendanceSweep = async ({ schoolId } = {}) => {
  const today = startOfAccraDay();
  const from = startOfAccraDay(Date.now() - WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const to = startOfAccraDay(Date.now() - 24 * 60 * 60 * 1000); // yesterday

  const schoolDays = daysBetween(from, to).filter(isSchoolDay);
  if (schoolDays.length === 0) return { marked: 0, smsSent: 0 };

  const match = { deletedAt: null };
  if (schoolId) match.schoolId = schoolId;

  const schools = await School.find(match)
    .select("_id name academic sms")
    .lean();

  let totalMarked = 0;
  let totalSms = 0;

  for (const school of schools) {
    const sid = school._id;

    // Restrict the window to the school's actual term so holidays are never
    // auto-missed. A teacher can still overwrite with `holiday`/`excused`.
    const { start: termStart, end: termEnd } = resolveTermRange(
      termForSchool(school),
      resolveSchoolAcademicYear(school),
      school
    );
    const termStartDay = startOfAccraDay(termStart);
    const termEndDay = startOfAccraDay(termEnd);

    const inTermDays = schoolDays.filter(
      (day) => day >= termStartDay && day <= termEndDay
    );
    if (inTermDays.length === 0) continue;

    const students = await Student.find({ schoolId: sid, deletedAt: null })
      .select("_id studentName studentClass parents")
      .lean();

    const records = await Attendance.find({
      schoolId: sid,
      date: { $gte: from, $lte: to },
      deletedAt: null,
    }).lean();

    const markedKey = new Set();
    for (const record of records) {
      markedKey.add(`${record.studentId}:${isoDay(record.date)}`);
    }

    const operations = [];
    const smsStudents = new Map(); // studentId -> { student, firstMissedDate }
    let schoolMarked = 0;

    for (const student of students) {
      for (const day of inTermDays) {
        const key = `${student._id}:${isoDay(day)}`;
        if (markedKey.has(key)) continue;

        operations.push({
          insertOne: {
            doc: {
              schoolId: sid,
              studentId: student._id,
              className: student.studentClass,
              date: day,
              status: "missed",
              note: "Auto-marked: no register taken",
              markedBy: null,
              markedAt: new Date(),
              autoMarked: true,
              locationVerified: false,
            },
          },
        });

        if (!smsStudents.has(String(student._id))) {
          smsStudents.set(String(student._id), {
            student,
            firstMissedDate: isoDay(day),
          });
        }
        totalMarked += 1;
        schoolMarked += 1;
      }
    }

    if (operations.length > 0) {
      try {
        await Attendance.bulkWrite(operations, { ordered: false });
      } catch (error) {
        console.error("[STUDENT-ATTENDANCE-JOB] bulkWrite failed:", error.message);
      }

      // One SMS per affected student to the primary parent. Best-effort: a
      // failed send never fails the sweep or withholds the `missed` mark.
      for (const { student, firstMissedDate } of smsStudents.values()) {
        const parent = primaryParent(student);
        if (!parent || !parent.phone) continue;
        try {
          await sendSms({
            to: parent.phone,
            message:
              `${student.studentName} (${student.studentClass}) was marked missed on ${firstMissedDate} because no attendance was recorded. ` +
              `Contact ${school.name} if this is incorrect.`,
            school,
            purpose: "attendance_missed",
            studentId: student._id,
            parentName: parent.parentName,
            createdBy: null,
          });
          totalSms += 1;
        } catch (error) {
          console.error("[STUDENT-ATTENDANCE-JOB] sms failed:", error.message);
        }
      }
    }

    if (schoolMarked > 0) {
      await auditLog({
        action: AUDIT_ACTIONS.ATTENDANCE_AUTO_MISS,
        entity: "Attendance",
        entityId: null,
        userId: null,
        schoolId: sid,
        meta: {
          marked: schoolMarked,
          window: { from: isoDay(from), to: isoDay(to) },
        },
      });
    }
  }

  return { marked: totalMarked, smsSent: totalSms };
};

const job = new cron.CronJob(
  SCHEDULE,
  async () => {
    try {
      const result = await runStudentAttendanceSweep();
      if (result.marked > 0) {
        console.log(
          `[STUDENT-ATTENDANCE-JOB] Marked ${result.marked} day(s) missed, sent ${result.smsSent} sms(es)`
        );
      }
    } catch (error) {
      console.error("[STUDENT-ATTENDANCE-JOB] Sweep failed:", error.message);
    }
  },
  null,
  false,
  TIMEZONE
);

export default job;
