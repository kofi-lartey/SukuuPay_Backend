import cron from "cron";
import * as calendarService from "../services/calendar.service.js";

const runCalendarSweep = async () => {
  try {
    const result = await calendarService.runSweep();
    if (result && result.processed) {
      console.log(`[CALENDAR] sweep processed ${result.processed} calendar(s)`);
    }
  } catch (error) {
    console.error("[CALENDAR] sweep failed:", error && error.message);
  }
};

const job = new cron.CronJob(
  "*/5 * * * *",
  runCalendarSweep,
  null,
  false,
  "Africa/Accra"
);

export { runCalendarSweep };
export default job;
