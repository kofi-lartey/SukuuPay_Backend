import { Attendance } from "../../models/Attendance.js";
import ApiError from "../../utils/ApiError.js";
import { TeacherAttendance } from "../../models/TeacherAttendance.js";
import { Timetable } from "../../models/Timetable.js";
import { Grade } from "../../models/Grade.js";
import { ReportCard } from "../../models/ReportCard.js";
import { loadTeacherScope } from "../../utils/teacherScope.js";
import { resolveTerm } from "../parent/portalContext.js";
import { isoDay, resolveSchoolAcademicYear } from "../../utils/termDates.js";

/** Weekday names, in the order the register is kept. */
const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/**
 * The greeting for an hour of the day, in Ghana.
 *
 * Pure and exported so the client can produce the same words while the
 * dashboard's payload is in flight, and so both are unit-testable against the
 * same table. The boundaries — before noon, before 17:00, after — are the
 * school's working day rather than a clock's: 12:00 is when morning registration
 * and the first two periods are over, and 17:00 is when the afternoon ends and
 * only marking is left.
 */
export const greetingForHour = (hour) => {
  const h = Number(hour);
  if (!Number.isFinite(h)) return "Good morning";
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
};

/**
 * The current weekday, calendar day and greeting, all read in Accra.
 *
 * The weekday is read through `Intl` with an explicit `Africa/Accra` zone
 * rather than with `getDay()`, because the process may run in any timezone: a
 * container set to US Eastern would call a Monday afternoon a Sunday evening
 * and every teacher would be told the wrong day's attendance was pending.
 * Ghana observes no daylight saving, so no branch is needed.
 *
 * The *greeting* is computed the same way and for the same reason. It used to be
 * derived in the browser from `new Date().getHours()`, which made the words a
 * property of the teacher's laptop clock rather than of the school day: a device
 * set to US Eastern read 03:00 for a 12:30 Accra lunchtime, and the teacher was
 * told "Good morning" while marking the afternoon's papers. Deriving it here, in
 * Africa/Accra, makes one sentence the same for every teacher in the school.
 *
 * The date is normalised to 00:00 UTC, which *is* Accra midnight (UTC+0), so it
 * matches the `date` values `Attendance` rows are stored with.
 */
const accraToday = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Accra",
    weekday: "long",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const weekday = parts.find((part) => part.type === "weekday")?.value;
  const hour = Number(parts.find((part) => part.type === "hour")?.value);

  const date = new Date(now);
  date.setUTCHours(0, 0, 0, 0);

  return { weekday, hour, greeting: greetingForHour(hour), date };
};

/**
 * `GET /teacher/dashboard`
 *
 * The teacher's home summary. Every figure on it is *derived* — there is no
 * stored counter to go stale — so it stays correct as marks and grades
 * accumulate, and a school that has never taken a register sees zeros rather
 * than an error.
 *
 * Three pending counts, each answering a question a teacher opens the portal
 * to ask: has anyone marked the register today, has a class gone ungraded this
 * term, and is there a compiled report card a headteacher has not published.
 */
export const getTeacherDashboard = async (user) => {
  const { school, classes } = await loadTeacherScope(user, user.schoolId);
  const classNames = classes.map((entry) => entry.className);
  const { weekday, hour, greeting, date } = accraToday();
  const term = resolveTerm(undefined, school);
  const academicYear = resolveSchoolAcademicYear(school);

  // Classes already marked today, in one distinct query across all of them.
  const markedToday = classNames.length
    ? await Attendance.distinct("className", {
        schoolId: user.schoolId,
        className: { $in: classNames },
        date,
        deletedAt: null,
      })
    : [];
  const markedSet = new Set(markedToday);
  const pendingAttendance = classNames.filter((name) => !markedSet.has(name)).length;

  // Classes with no grade book rows for this term and year at all. Counted per
  // class rather than per student-on-subject, because the honest per-student
  // answer is a cross-product nobody can act on, and a class that has not been
  // graded *at all* is the one that needs chasing.
  const gradedThisTerm = classNames.length
    ? await Grade.distinct("className", {
        schoolId: user.schoolId,
        className: { $in: classNames },
        term,
        academicYear,
        deletedAt: null,
      })
    : [];
  const gradedSet = new Set(gradedThisTerm);
  const pendingGrades = classNames.filter((name) => !gradedSet.has(name)).length;

  // Report cards a teacher has compiled and a headteacher has not published.
  const draftReports = classNames.length
    ? await ReportCard.countDocuments({
        schoolId: user.schoolId,
        className: { $in: classNames },
        status: "draft",
        deletedAt: null,
      })
    : 0;

  const pending = [];
  if (pendingAttendance > 0) {
    pending.push({
      id: "attendance",
      label: `${pendingAttendance} ${
        pendingAttendance === 1 ? "class has" : "classes have"
      } attendance pending today`,
      to: "/teacher/attendance",
    });
  }
  if (pendingGrades > 0) {
    pending.push({
      id: "grades",
      label: `${pendingGrades} ${
        pendingGrades === 1 ? "class has" : "classes have"
      } no grades entered this term`,
      to: "/teacher/grades",
    });
  }
  if (draftReports > 0) {
    pending.push({
      id: "records",
      label: `${draftReports} report ${
        draftReports === 1 ? "card is" : "cards are"
      } awaiting publication`,
      to: "/teacher/records",
    });
  }

  return {
    teacherName: user.name,
    greeting,
    /**
     * The Accra hour the greeting was computed from, so the client can keep the
     * words current without re-deriving the timezone itself.
     */
    greetingHour: hour,
    classCount: classes.length,
    totalStudents: classes.reduce((sum, entry) => sum + entry.studentCount, 0),
    today: weekday || DAY_NAMES[new Date().getDay()],
    date: isoDay(date),
    term,
    pendingAttendance,
    pendingGrades,
    pending,
  };
};


/**
 * Marks a teacher as "Present" or "Late" for their current period.
 *
 * The teacher accepts their current class period through the dashboard's
 * CurrentPeriodWidget. The record is keyed by teacher, timetable, date and
 * period so a teacher can accept multiple periods in one day. Late status is
 * derived from the wall-clock start time of the period against the moment the
 * teacher accepted — a teacher who accepts more than 10 minutes after the
 * period began is marked late, otherwise present.
 *
 * `missed` is not written here. A period the teacher never accepts is marked
 * missed by the scheduled job (`jobs/teacherAttendance.job.js`) once the
 * period's end time has passed, so the dashboard does not need to guess.
 */
export const acceptCurrentPeriod = async (teacherId, schoolId, timetableId, day, periodNumber) => {
  const now = new Date();
  const today = new Date(now);
  today.setUTCHours(0, 0, 0, 0);

  const timetable = await Timetable.findById(timetableId).lean();
  if (!timetable) {
    throw new ApiError("Timetable not found", 404, "NOT_FOUND");
  }
  if (
    timetable.status !== "approved" &&
    timetable.status !== "published" &&
    timetable.submissionStatus !== "approved" &&
    timetable.submissionStatus !== "published"
  ) {
    throw new ApiError("Timetable is not approved or published", 403, "TIMETABLE_NOT_LIVE");
  }

  const periods = timetable.days?.[day] || [];
  const period = periods.find((p) => p.period === periodNumber);
  if (!period) {
    throw new ApiError("Period not found in timetable", 404, "PERIOD_NOT_FOUND");
  }

  const startMatch = String(period.startTime || "").match(/^(\d{1,2}):(\d{2})/);
  if (!startMatch) {
    throw new ApiError("Period start time is invalid", 400, "INVALID_START_TIME");
  }
  const startHour = Number(startMatch[1]);
  const startMinute = Number(startMatch[2]);

  const startTimestamp = new Date(today);
  startTimestamp.setUTCHours(startHour, startMinute, 0, 0);

  const diffMinutes = Math.round((now - startTimestamp) / 60000);
  const status = diffMinutes > 10 ? "late" : "present";

  const record = await TeacherAttendance.findOneAndUpdate(
    {
      schoolId: timetable.schoolId,
      teacherId,
      date: today,
      className: timetable.className,
    },
    {
      $set: {
        schoolId: timetable.schoolId,
        teacherId,
        date: today,
        timetableId,
        className: timetable.className,
        subject: period.subject,
        periodNumber,
        status,
        arrivedAt: now,
        minutesLate: Math.max(0, diffMinutes),
        markedBy: teacherId,
        markedAt: now,
        deletedAt: null,
      },
    },
    { upsert: true, returnDocument: 'after' }
  ).lean();

  return record;
};

