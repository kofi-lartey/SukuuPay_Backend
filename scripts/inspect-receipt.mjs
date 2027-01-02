import mongoose from 'mongoose';
import { MONGODB_URI } from '../src/config/env.js';
import { Payment } from '../src/models/paymentModel.js';

const run = async () => {
  await mongoose.connect(MONGODB_URI);
  const p = await Payment.findOne({ receiptNumber: 'RCP-20270102-0001' }).lean();
  console.log(JSON.stringify(p, null, 2));
  await mongoose.disconnect();
};
run().catch(async (e) => { console.error(e); try { await mongoose.disconnect(); } catch {} process.exit(1); });
