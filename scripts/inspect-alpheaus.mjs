import mongoose from 'mongoose';
import { MONGODB_URI } from '../src/config/env.js';
import { Student } from '../src/models/studentModel.js';
import { Payment } from '../src/models/paymentModel.js';

const run = async () => {
  await mongoose.connect(MONGODB_URI);
  const s = await Student.findOne({ studentId: 'PBD001-2025-0003' }).lean();
  console.log('student', JSON.stringify({ totalOwed: s.totalOwed, totalPaid: s.totalPaid, balance: s.balance }, null, 2));
  const ps = await Payment.find({ studentId: s._id, deletedAt: null }).lean();
  console.log('payments', ps.map(p => ({ id: p.paymentId, amount: p.amount, status: p.status, method: p.paymentMethod, plan: p.paymentPlanId })));
  await mongoose.disconnect();
};
run().catch(async (e) => { console.error(e); try { await mongoose.disconnect(); } catch {} process.exit(1); });
