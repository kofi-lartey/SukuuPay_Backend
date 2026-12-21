import mongoose from "mongoose";

const planEventSchema = new mongoose.Schema(
  {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LessonPlan",
      required: true,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    type: {
      type: String,
      required: true,
    },
    comment: {
      type: String,
      default: "",
      trim: true,
    },
    at: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: false }
);

planEventSchema.index({ planId: 1, at: -1 });

export const PlanEvent = mongoose.model("PlanEvent", planEventSchema);
