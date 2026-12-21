import cron from "cron";
import { drainSmsQueue } from "../services/sms.service.js";

// Automates the SMS broadcast queue.
//
// `drainSmsQueue` used to be reachable only through `POST /sms/jobs/drain`
// (super-admin), so a queued or scheduled broadcast sat unprocessed until an
// operator manually triggered it. This cron drains the queue every minute so
// broadcasts go out on time without human intervention. The manual route stays
// as a fallback.
//
// `drainSmsQueue` is already single-flight (a module-level `draining` guard),
// so overlapping ticks — or a tick racing the manual endpoint — are safe: the
// second caller gets `{ skipped: true }` rather than double-sending a broadcast.
const runSmsQueueDrain = async () => {
  try {
    const result = await drainSmsQueue();
    if (result?.processed) {
      console.log(`[SMS-QUEUE] Drained ${result.processed} job(s)`);
    }
    return result;
  } catch (error) {
    console.error("[SMS-QUEUE] drain failed:", error.message);
    return { skipped: true, error: error.message };
  }
};

// Every minute.
const job = new cron.CronJob(
  "* * * * *",
  runSmsQueueDrain,
  null,
  false,
  "Africa/Accra"
);

export { runSmsQueueDrain };
export default job;