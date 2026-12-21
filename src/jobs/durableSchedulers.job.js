import cron from "cron";
import { runDueEmailJobs } from "../services/emailMessaging.service.js";
import { runDueWhatsAppJobs } from "../services/whatsapp.service.js";

// Durable scheduler for delayed bulk jobs.
//
// Bulk email and WhatsApp sends scheduled for the future used to rely on an
// in-process `setTimeout`, which is lost on restart and does not work across
// multiple instances. This poll instead runs any job whose `scheduledAt` has
// arrived (or that was queued without a schedule) using the existing idempotent
// runners (`runEmailJob` / `runWhatsAppJob`), so scheduled sends survive a
// restart and are picked up by any instance.
//
// Only one instance should run this cron; if more than one does, the runners are
// idempotent (they no-op unless the job is still `queued`/`processing`), so a
// job is never delivered twice.
const runDurableSchedulers = async () => {
  try {
    await runDueEmailJobs();
  } catch (error) {
    console.error("[SCHEDULER] runDueEmailJobs failed:", error.message);
  }

  try {
    await runDueWhatsAppJobs();
  } catch (error) {
    console.error("[SCHEDULER] runDueWhatsAppJobs failed:", error.message);
  }
};

// Every minute.
const job = new cron.CronJob(
  "* * * * *",
  runDurableSchedulers,
  null,
  false,
  "Africa/Accra"
);

export { runDurableSchedulers };
export default job;