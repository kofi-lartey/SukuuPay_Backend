import cron from "cron";
import { School } from "../models/schoolModel.js";
import { addMonths } from "../utils/dateHelpers.js";
import * as auditService from "../utils/auditService.js";

// Every hour: proactively flip three-month trials whose `trialEndsAt` has
// elapsed to `expired`, stamp the end of the mandatory three-month lockdown,
// and write the audit row — so dashboards, emails and reports reflect the
// lockdown without waiting for the school's next request. The request-time
// `trialExpiryMiddleware` remains the enforcement boundary; this keeps state
// consistent.
const runTrialExpirySweep = async () => {
  const now = new Date();

  const lapsed = await School.find({
    "subscription.status": "trial",
    "subscription.trialEndsAt": { $lt: now },
  }).select("_id subscription.trialEndsAt");

  if (lapsed.length === 0) return;

  const ids = lapsed.map((s) => s._id);

  await School.updateMany(
    { _id: { $in: ids } },
    {
      $set: {
        "subscription.status": "expired",
        "subscription.paymentStatus": "none",
        "subscription.expiredAt": now,
        "subscription.lockdownEndsAt": addMonths(now, 3),
        "subscription.updatedAt": now,
      },
    }
  );

  await Promise.all(
    lapsed.map((s) =>
      auditService.log({
        action: "subscription.trial_expired",
        entity: "School",
        entityId: s._id,
        userId: null,
        schoolId: s._id,
        meta: {
          trialEndsAt: s.subscription?.trialEndsAt,
          lockdownEndsAt: addMonths(now, 3),
          swept: true,
        },
      })
    )
  );

  console.log(
    `[TRIAL-EXPIRY] Locked down ${lapsed.length} lapsed trial(s) at ${now.toISOString()}`
  );
};

const job = new cron.CronJob(
  "0 * * * *",
  runTrialExpirySweep,
  null,
  false,
  "Africa/Accra"
);

export default job;