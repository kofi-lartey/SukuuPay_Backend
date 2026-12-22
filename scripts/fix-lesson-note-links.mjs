import mongoose from "mongoose";
import { MONGODB_URI } from "../src/config/env.js";
import { Notification } from "../src/models/Notification.js";

const OLD_PREFIX = "/academics/lesson-notes/review/";
const NEW_PREFIX = "/dashboard/academics/lesson-notes/review/";

async function main() {
  await mongoose.connect(MONGODB_URI);

  const notifications = await Notification.find({
    link: { $regex: `^${OLD_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` },
  }).lean();

  let fixed = 0;
  for (const n of notifications) {
    const suffix = n.link.slice(OLD_PREFIX.length);
    await Notification.updateOne({ _id: n._id }, { $set: { link: NEW_PREFIX + suffix } });
    fixed++;
  }

  console.log(`Fixed ${fixed} notification(s): ${OLD_PREFIX} -> ${NEW_PREFIX}`);

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
