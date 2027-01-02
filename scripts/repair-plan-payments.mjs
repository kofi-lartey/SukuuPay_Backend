import mongoose from 'mongoose';
import { MONGODB_URI } from '../src/config/env.js';
import { Payment } from '../src/models/paymentModel.js';
import { PaymentPlan } from '../src/models/paymentPlanModel.js';
import { applyCompletedPaymentToPlan } from '../src/services/paymentPlan.service.js';

const run = async () => {
  await mongoose.connect(MONGODB_URI);
  const plans = await PaymentPlan.find({ planStatus: { $in: ['active','defaulted'] }, deletedAt: null });
  let applied = 0;
  for (const plan of plans) {
    const payments = await Payment.find({
      studentId: plan.studentId,
      schoolId: plan.schoolId,
      status: 'completed',
      deletedAt: null,
    }).sort({ completedAt: 1, createdAt: 1 });
    for (const p of payments) {
      if (!p.paymentPlanId) { p.paymentPlanId = plan._id; await p.save(); }
      const res = await applyCompletedPaymentToPlan(p);
      if (res && !res.duplicate && res.applied?.length) applied++;
    }
  }
  console.log(JSON.stringify({ ok: true, plans: plans.length, applied }));
  await mongoose.disconnect();
};
run().catch(async (e) => { console.error(e); try { await mongoose.disconnect(); } catch {} process.exit(1); });
