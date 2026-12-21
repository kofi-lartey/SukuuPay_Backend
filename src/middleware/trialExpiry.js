import { School } from "../models/schoolModel.js";
import { addMonths } from "../utils/dateHelpers.js";
import * as auditService from "../utils/auditService.js";

/**
 * Trial expiry + lockdown middleware.
 *
 * Runs after `authenticate` on every school-scoped request. Enforces the
 * three-month trial and the lockdown that follows it:
 *
 *   - `status: "trial"` with `trialEndsAt` in the past → flip to `"expired"`,
 *     stamp `expiredAt`, and set `lockdownEndsAt = trialEndsAt + 3 months`
 *     (the mandatory minimum lock window). The request is answered with a
 *     403 whose body carries `redirectToPricing: true`.
 *   - `status: "expired"` (the lockdown) → refuse access with the same 403
 *     until the school upgrades. The lockdown date is a floor, not an
 *     auto-unlock: access returns only when a paid subscription is approved.
 *
 * Schools that are `active`, `grace`, `locked`, `suspended` or `cancelled`
 * are left alone — those are handled by `subscriptionGraceMiddleware` and the
 * manual-payment approval flow.
 *
 * The upgrade endpoint itself (`POST /schools/me/subscription/payment`) is
 * exempt, or a school whose trial just lapsed could not start the payment that
 * ends the lockdown.
 *
 * Never throws: a check failure is logged and the request passes through, so a
 * database hiccup cannot strand every school on the platform.
 */
export const trialExpiryMiddleware = async (req, res, next) => {
  if (!req.user?.schoolId) return next();
  // The payment-initiation route must stay reachable while expired/locked.
  if (req.path === "/me/subscription/payment") return next();
  // Read-only requests are allowed through so the upgrade/subscription pages can
  // still load the school and show its status; the client redirects to the
  // upgrade page on seeing `expired`. Writes are refused below.
  const isReadOnly = req.method === "GET" || req.method === "HEAD";

  try {
    const school = await School.findById(req.user.schoolId).select(
      "subscription.plan subscription.status subscription.trialEndsAt subscription.expiredAt subscription.lockdownEndsAt subscription.paymentStatus"
    );
    if (!school) return next();

    const sub = school.subscription || {};
    const now = new Date();

    // A live trial whose end date has passed needs expiring.
    if (
      sub.status === "trial" &&
      sub.trialEndsAt &&
      new Date(sub.trialEndsAt).getTime() < now.getTime()
    ) {
      school.subscription.status = "expired";
      school.subscription.paymentStatus = "none";
      school.subscription.expiredAt = now;
      // Three-month lockdown floor, measured from the moment the trial lapsed.
      school.subscription.lockdownEndsAt = addMonths(now, 3);
      await school.save();

      await auditService.log({
        action: "subscription.trial_expired",
        entity: "School",
        entityId: school._id,
        userId: null,
        schoolId: school._id,
        meta: { trialEndsAt: sub.trialEndsAt, lockdownEndsAt: school.subscription.lockdownEndsAt },
      });

      if (isReadOnly) return next();

      return res.status(403).json({
        success: false,
        message: "Your free trial has ended. Select a paid plan to continue.",
        code: "TRIAL_EXPIRED",
        redirectToPricing: true,
      });
    }

    // Already in the post-trial lockdown: block writes until the school upgrades.
    if (sub.status === "expired") {
      if (isReadOnly) return next();

      return res.status(403).json({
        success: false,
        message: "Your free trial has ended. Select a paid plan to regain access.",
        code: "TRIAL_EXPIRED",
        redirectToPricing: true,
      });
    }

    next();
  } catch (error) {
    // Never let a trial check break a working request: log and pass through.
    console.error("[trial-expiry] check failed:", error.message);
    next();
  }
};