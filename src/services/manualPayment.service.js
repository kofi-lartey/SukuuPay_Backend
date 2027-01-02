import mongoose from "mongoose";
import { ManualPayment } from "../models/ManualPayment.js";
import { Student } from "../models/studentModel.js";
import { Payment } from "../models/paymentModel.js";
import { PaymentPlan } from "../models/paymentPlanModel.js";
import ApiError from "../utils/ApiError.js";
import { School } from "../models/schoolModel.js";
import { Counter } from "../models/counterModel.js";
import * as auditService from "../utils/auditService.js";
import { notifyPaymentSettled } from "./paymentNotification.service.js";

/**
 * Record a payment taken at the bursar's desk.
 *
 * Cash, a cheque, a bank transfer into the school's account — the money that
 * never touches a Mobile Money prompt but is real, and has to land in the same
 * ledger as everything else or the school's collected figure is wrong. There was
 * no endpoint for it at all, so the dashboard's "Record Manual Payment" button
 * had nothing to call.
 *
 * The mechanics that make this more than a wrapper around `Payment.create`:
 *
 * - **It settles the student.** `Student.totalPaid` and `balance` are
 *   denormalised onto the record, and the roster, the KPI band and every report
 *   read them. A payment row that does not also move the student's balance is a
 *   payment the school cannot see.
 * - **It is transactional.** A recorded payment with an unchanged balance is the
 *   exact failure a bursar cannot detect by looking at the student, because the
 *   payment is in the list and the balance is unchanged. Both or neither.
 * - **It cannot overpay silently.** An amount beyond the balance is refused
 *   unless `allowOverpayment` is set, because a balance that flips negative
 *   turns every "owes money" figure in the product into a credit nobody
 *   explained.
 * - **`settlement.appliedAt` is set.** The provider webhook that normally
 *   claims a settlement checks it first, so a later callback for a
 *   provider-invented reference is a no-op rather than a second credit.
 * - **It tells the parent.** Cash taken at the desk is still the family's
 *   money, and the parent is still owed a receipt — the same receipt a
 *   gateway payment sends. The notification is raised after the transaction
 *   commits, so a rollback cannot leave a family told about a payment that
 *   was never recorded.
 *
 * Amounts are integer pesewas, like every other money field in this API.
 */
export const recordManualPayment = async (body, user) => {
  const {
    studentRef,
    amount,
    method = "cash",
    reference = null,
    notes = null,
    receivedAt = null,
    allowOverpayment = false,
  } = body;

  if (!studentRef) {
    throw new ApiError("A student is required", 400, "STUDENT_REQUIRED");
  }
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new ApiError(
      "Amount must be a positive whole number of pesewas",
      400,
      "INVALID_AMOUNT"
    );
  }
  if (!["cash", "card", "bank_transfer"].includes(method)) {
    // `momo` is excluded on purpose: a Mobile Money payment has a provider
    // callback that confirms it, and a manual "momo" row would be a second,
    // unauthenticated claim on money the gateway may also report.
    throw new ApiError(
      "Method must be cash, card or bank_transfer",
      400,
      "INVALID_METHOD"
    );
  }

  const session = await Payment.startSession();
  try {
    let result;
    // The payment the notification is raised for, once the transaction commits.
    let notify = null;
    await session.withTransaction(async () => {
      const isObjectId = mongoose.Types.ObjectId.isValid(studentRef);
      const student = await Student.findOne({
        ...(isObjectId
          ? { $or: [{ studentId: String(studentRef).toUpperCase() }, { _id: studentRef }] }
          : { studentId: String(studentRef).toUpperCase() }),
        // A school admin is confined to their own school; a super_admin is not,
        // which is the only case that can legitimately record against another
        // school's student.
        ...(user.role === "super_admin" ? {} : { schoolId: user.schoolId }),
        deletedAt: null,
      }).session(session);

      if (!student) {
        throw new ApiError("Student not found", 404, "NOT_FOUND");
      }

      const school = await School.findById(student.schoolId).session(session);
      if (!school) {
        throw new ApiError("School not found", 404, "NOT_FOUND");
      }

      const balance = student.balance || 0;

      if (amount > balance && !allowOverpayment) {
        throw new ApiError(
          `That is more than the ${balance} pesewas outstanding. Set allowOverpayment to record a credit.`,
          400,
          "AMOUNT_EXCEEDS_BALANCE"
        );
      }

      // Link to active installment plan if present.
      const at = receivedAt ? new Date(receivedAt) : new Date();
      const sequence = await nextPaymentSequence(school._id, session);
      const paymentId = `PAY-MAN-${sequence}`;

      const payment = await Payment.create(
        [
          {
            paymentId,
            studentId: student._id,
            schoolId: student.schoolId,
            paymentPlanId: null,
            amount,
            currency: "GHS",
            status: "completed",
            paymentMethod: method,
            provider: "manual",
            momoPhoneNumber: null,
            momoNetwork: "UNKNOWN",
            description: notes || `Manual payment — ${method.replace(/_/g, " ")}`,
            reference: reference || null,
            receiptNumber: `RCP-${paymentId}`,
            receiptGeneratedAt: at,
            initiatedAt: at,
            completedAt: at,
            settlement: { appliedAt: at, reference: reference || null },
            createdBy: user._id,
          },
        ],
        { session }
      );

      const activePlan = await PaymentPlan.findOne({ studentId: student._id, planStatus: "active", deletedAt: null }).session(session);
      const createdPayment = payment[0];
      if (activePlan) {
        createdPayment.paymentPlanId = activePlan._id;
        await createdPayment.save({ session });
      }

      // The student is moved in the same transaction...
      student.totalPaid = (student.totalPaid || 0) + amount;
      student.balance = (student.totalOwed || 0) - student.totalPaid;
      student.updatedBy = user._id;
      await student.save({ session });

      await School.updateOne(
        { _id: school._id },
        { $inc: { "stats.totalPaymentsThisMonth": 1 } },
        { session }
      );

      await auditService.log({
        action: "payment.record_manual",
        entity: "Payment",
        entityId: createdPayment._id,
        userId: user._id,
        schoolId: student.schoolId,
        meta: { paymentId, studentRef, amount, method, balanceAfter: student.balance, paymentPlanId: activePlan?._id || null },
      });

      result = {
        payment: createdPayment.toJSON(),
        student: {
          _id: student._id,
          studentId: student.studentId,
          totalPaid: student.totalPaid,
          balance: student.balance,
        },
      };

      notify = createdPayment;
    });

    if (notify?.paymentPlanId) {
      try {
        const { applyCompletedPaymentToPlan } = await import("./paymentPlan.service.js");
        await applyCompletedPaymentToPlan(notify);
      } catch (err) {
        console.error("[MANUAL-PAYMENT] Plan application failed:", err?.message);
      }
    }

    if (notify) {
      try {
        let notifyResult = await notifyPaymentSettled(notify);
        // Resend once if the first SMS did not go out.
        if (notifyResult?.parent?.sent === false) {
          await Payment.updateOne(
            { _id: notify._id },
            { $set: { "notification.sentAt": null } }
          );
          notifyResult = await notifyPaymentSettled(notify);
        }
        if (notifyResult?.parent?.sent === false) {
          console.error(
            `[MANUAL-PAYMENT] Failed to notify for ${notify.paymentId}:`,
            notifyResult.parent.reason
          );
        }
      } catch (error) {
        console.error(
          `[MANUAL-PAYMENT] Failed to notify for ${notify.paymentId}:`,
          error.message
        );
      }
    }

    return result;
  } finally {
    await session.endSession();
  }
};

/**
 * A per-school sequence for the manual-payment id.
 *
 * Counter-based, like `studentId`: `Payment.findOne().sort().limit(1)` is a
 * read-then-write race, and two bursars recording cash at the same moment would
 * produce the same `paymentId` and trip the unique index on one of them.
 */
const nextPaymentSequence = async (schoolId, session) => {
  const year = new Date().getFullYear();
  const doc = await Counter.findOneAndUpdate(
    { key: `payment:manual:${schoolId}:${year}` },
    { $inc: { seq: 1 } },
    { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true, session }
  );
  return `${year}-${String(doc?.seq || 1).padStart(6, "0")}`;
};

export const resendManualPaymentReceipt = async (paymentId, user) => {
  const payment = await Payment.findById(paymentId);
  if (!payment) throw new ApiError("Payment not found", 404, "NOT_FOUND");
  await Payment.updateOne({ _id: payment._id }, { $set: { "notification.sentAt": null } });
  const result = await notifyPaymentSettled(payment);
  return result;
};


// ── Manual reference-code payment flow (temporary fallback) ──

const generateReferenceCode = async (studentName) => {
  const initials = (studentName || "")
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase() || "ST";

  let isUnique = false;
  let code = "";

  while (!isUnique) {
    const numbers = Math.floor(100 + Math.random() * 900).toString();
    code = `${initials}${numbers}`;
    const existing = await ManualPayment.findOne({ referenceCode: code, status: "pending" });
    if (!existing) isUnique = true;
  }

  return code;
};

export const createManualPaymentIntent = async (token, amountExpected, options = {}) => {
  const student = await Student.findOne({
    uniquePayLinkToken: String(token || "").toUpperCase(),
    deletedAt: null,
  });
  if (!student) throw new ApiError("Student not found", 404);

  const referenceCode = await generateReferenceCode(student.studentName);

  const manualPayment = await ManualPayment.create({
    schoolId: student.schoolId,
    studentId: student._id,
    referenceCode,
    expectedAmount: amountExpected,
  });

  const plan = options.paymentPlanId
    ? await PaymentPlan.findOne({ _id: options.paymentPlanId, studentId: student._id, deletedAt: null })
    : await PaymentPlan.findOne({ studentId: student._id, planStatus: "active", deletedAt: null });

  if (options.paymentPlanId && !plan) {
    throw new ApiError("Payment plan not found", 404, "PLAN_NOT_FOUND");
  }
  if (plan && plan.planStatus !== "active") {
    throw new ApiError("Selected payment plan is not active", 400, "PLAN_NOT_ACTIVE");
  }

  await Payment.create({
    schoolId: student.schoolId,
    studentId: student._id,
    amount: amountExpected,
    currency: "GHS",
    status: "pending",
    paymentMethod: "momo",
    provider: "manual",
    reference: referenceCode,
    description: plan
      ? `Manual MoMo payment for ${student.studentName} (Plan: ${plan.planName})`
      : `Manual MoMo payment for ${student.studentName}`,
    createdBy: student.createdBy || null,
    paymentPlanId: plan?._id || null,
  });

  return manualPayment;
};

export const confirmManualPayment = async (referenceCode, amountReceived, accountantId) => {
  const manualPayment = await ManualPayment.findOne({
    referenceCode: String(referenceCode).toUpperCase(),
    status: "pending",
  });

  if (!manualPayment) {
    throw new ApiError("Invalid or expired reference code", 404);
  }

  let payment = await Payment.findOne({ reference: manualPayment.referenceCode, status: "pending" });
  const alreadySettled = Boolean(payment?.settlement?.appliedAt);
  if (payment) {
    if (payment.status === "completed") return payment;
    payment.amount = amountReceived;
    payment.amountCharged = amountReceived;
    payment.amountCredited = amountReceived;
    payment.status = "completed";
    payment.completedAt = new Date();
    payment.settlement = { ...(payment.settlement || {}), appliedAt: payment.settlement?.appliedAt || new Date(), reference: manualPayment.referenceCode };
    await payment.save();
  } else {
    payment = await Payment.create({
      schoolId: manualPayment.schoolId,
      studentId: manualPayment.studentId,
      amount: amountReceived,
      amountCharged: amountReceived,
      amountCredited: amountReceived,
      currency: "GHS",
      gateway: "manual",
      provider: "manual",
      status: "completed",
      completedAt: new Date(),
      settlement: { appliedAt: new Date(), reference: manualPayment.referenceCode },
      paymentMethod: "cash",
      reference: manualPayment.referenceCode,
      receiptNumber: `RCP-MAN-${Date.now()}`,
      createdBy: accountantId,
    });
  }

  const student = await Student.findById(manualPayment.studentId);
  if (!student) throw new ApiError("Student not found", 404, "NOT_FOUND");

  if (!alreadySettled) {
    student.totalPaid = (student.totalPaid || 0) + amountReceived;
    student.balance = Math.max(0, (student.totalOwed || 0) - student.totalPaid);
    await student.save();
  }

  const activePlan = payment.paymentPlanId
    ? await PaymentPlan.findById(payment.paymentPlanId)
    : await PaymentPlan.findOne({ studentId: student._id, planStatus: "active" });
  if (activePlan) {
    const { applyCompletedPaymentToPlan } = await import("./paymentPlan.service.js");
    await applyCompletedPaymentToPlan(payment);
  }

  manualPayment.status = "completed";
  manualPayment.completedAt = new Date();
  manualPayment.completedBy = accountantId;
  manualPayment.amountReceived = amountReceived;
  await manualPayment.save();

  return payment;
};
