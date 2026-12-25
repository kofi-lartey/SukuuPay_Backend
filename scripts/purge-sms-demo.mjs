import fs from 'node:fs';
import mongoose from 'mongoose';
import 'dotenv/config';

const APPLY = process.argv.includes('--apply');
const OUT = 'sms-demo-backup.json';

await mongoose.connect(process.env.MONGODB_URI);
const db = mongoose.connection.db;

const POOL_IDS = ['POOL-20261111-J1BNDE', 'POOL-20261111-LPQPS3'];
const REQUEST_IDS = ['SMS-REQ-20261111-GS416T', 'SMS-REQ-20261111-WJVURY'];
const TOPUP_IDS = ['6abd315bc96e2632dd08a1c9', '6af49175aa2874e36680b3d1'];
// The two schools whose SMS balances are funded entirely by the demo entries above.
const SCHOOL_IDS = ['6abcd6a314a83fe94d88ce7b', '6af452c12875d376f4e37ada'];

const asObj = (d) => (d ? JSON.parse(JSON.stringify(d)) : null);

const backup = {
  poolEntries: (await db.collection('platformsmspoolentries').find({ entryId: { $in: POOL_IDS } }).toArray()).map(asObj),
  creditTopUps: (await db.collection('smscredittopups').find({ _id: { $in: TOPUP_IDS.map((id) => new mongoose.Types.ObjectId(id)) } }).toArray()).map(asObj),
  purchaseRequests: (await db.collection('smspurchaserequests').find({ requestId: { $in: REQUEST_IDS } }).toArray()).map(asObj),
  schools: (await db.collection('schools').find({ _id: { $in: SCHOOL_IDS.map((id) => new mongoose.Types.ObjectId(id)) } }).toArray()).map(asObj),
};

console.log('Backup contents:');
console.log('  pool entries:', backup.poolEntries.length);
console.log('  credit topups:', backup.creditTopUps.length);
console.log('  purchase requests:', backup.purchaseRequests.length);
console.log('  schools:', backup.schools.length);

if (!APPLY) {
  fs.writeFileSync(OUT, JSON.stringify(backup, null, 2));
  console.log(`\nDRY RUN. Backup written to ${OUT}. Re-run with --apply to delete.`);
  await mongoose.disconnect();
  process.exit(0);
}

fs.writeFileSync(OUT, JSON.stringify(backup, null, 2));
console.log(`\nBackup written to ${OUT} before deletion.`);

const delPool = await db.collection('platformsmspoolentries').deleteMany({ entryId: { $in: POOL_IDS } });
const delReqs = await db.collection('smspurchaserequests').deleteMany({ requestId: { $in: REQUEST_IDS } });
const delTops = await db.collection('smscredittopups').deleteMany({ _id: { $in: TOPUP_IDS.map((id) => new mongoose.Types.ObjectId(id)) } });

// Reset the two schools' SMS balances to 0 — the only credit they held came from
// the demo entries just removed. Record the prior values in the backup (done above).
const schoolRes = [];
for (const id of SCHOOL_IDS) {
  const before = await db.collection('schools').findOne({ _id: new mongoose.Types.ObjectId(id) }, { projection: { 'sms.balance': 1 } });
  const r = await db.collection('schools').updateOne(
    { _id: new mongoose.Types.ObjectId(id) },
    { $set: { 'sms.balance': 0 } }
  );
  schoolRes.push({ id, before: before?.sms?.balance ?? 0, matched: r.matchedCount, modified: r.modifiedCount });
}

console.log('\nDeleted:');
console.log('  platformsmspoolentries:', delPool.deletedCount);
console.log('  smspurchaserequests:', delReqs.deletedCount);
console.log('  smscredittopups:', delTops.deletedCount);
console.log('\nSchool balances reset to 0 (before → after):');
schoolRes.forEach((s) => console.log(`  ${s.id}  ${s.before} → 0  (matched=${s.matched}, modified=${s.modified})`));

await mongoose.disconnect();