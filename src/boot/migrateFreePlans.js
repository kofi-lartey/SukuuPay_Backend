import { School } from '../models/schoolModel.js';
import { addDays } from '../utils/dateHelpers.js';
import { getProvisioningDefaults } from '../services/platformSettings.service.js';

/**
 * One-shot boot migration: retire the permanent `free` plan.
 *
 * The published tiers are now Trial / Starter / Growth. `free` is no longer a
 * selectable plan and has been removed from the `School.subscription.plan`
 * enum, so a school still carrying `plan: "free"` is left with a value the
 * schema no longer accepts — and the next save of that school fails validation.
 *
 * Each such school is moved onto a fresh three-month trial (status `trial`,
 * `trialStartedAt = now`, `trialEndsAt = now + features.trialDays`), which is
 * the least disruptive conversion: nobody is locked out by a deploy, and the
 * trial then lapses into the standard lockdown if it is not upgraded.
 *
 * Runs on every boot and is idempotent: it matches only schools still on
 * `free`, so re-runs are a no-op.
 */
export const migrateFreePlans = async () => {
  const now = new Date();
  const { trialDays } = await getProvisioningDefaults();
  const trialEndsAt = addDays(now, Number(trialDays) || 0);

  const result = await School.updateMany(
    {
      deletedAt: null,
      'subscription.plan': 'free',
    },
    {
      $set: {
        'subscription.plan': 'trial',
        'subscription.status': 'trial',
        'subscription.trialStartedAt': now,
        'subscription.trialEndsAt': trialEndsAt,
        'subscription.expiredAt': null,
        'subscription.lockdownEndsAt': null,
        'subscription.paymentStatus': 'none',
      },
    }
  );

  if (result.nModified > 0) {
    console.log(
      `[plan-migration] moved ${result.nModified} school(s) from the retired ` +
        `"free" plan onto a fresh ${trialDays}-day trial`
    );
  }

  return { migrated: result.nModified, matched: result.n };
};

export default migrateFreePlans;