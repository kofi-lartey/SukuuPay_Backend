import mongoose from 'mongoose';
import { MONGODB_URI } from '../src/config/env.js';
import { Payment } from '../src/models/paymentModel.js';
import { PaymentPlan } from '../src/models/paymentPlanModel.js';
import { recomputePlanProgress } from '../src/models/paymentPlanModel.js';

const run = async () => {
  await mongoose.connect(MONGODB_URI);
  const plan = await PaymentPlan.findById('6b33d5c7a7acb9549eed02e0');
  console.log('before', JSON.stringify(plan.installments.map(i=>({n:i.installmentNumber,amount:i.amount,amountPaid:i.amountPaid,status:i.status})), null, 2));
  // Reset tranches
  plan.installments.forEach((i, idx) => {
    i.amountPaid = 0;
    i.status = 'pending';
    i.paymentIds = [];
  });
  // Apply 300 to first, 10 to second
  plan.installments[0].amountPaid = 30000;
  plan.installments[0].status = 'paid';
  plan.installments[1].amountPaid = 1000;
  plan.installments[1].status = 'partial';
  recomputePlanProgress(plan);
  await plan.save();
  console.log('after', JSON.stringify(plan.installments.map(i=>({n:i.installmentNumber,amount:i.amount,amountPaid:i.amountPaid,status:i.status})), null, 2));
  console.log('totalPaid', plan.totalPaid, 'remaining', plan.totalRemaining);

  // Unlink the 500 payment from this plan (it was general fee, not plan)
  const res = await Payment.updateOne({ paymentId: 'PAY-MAN-2026-000002' }, { $set: { paymentPlanId: null } });
  console.log('unlink 500:', res.modifiedCount);

  await mongoose.disconnect();
};
run().catch(async (e) => { console.error(e); try { await mongoose.disconnect(); } catch {} process.exit(1); });
