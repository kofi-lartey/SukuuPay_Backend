import mongoose from "mongoose";

const assetSchema = new mongoose.Schema(
  {
    lessonId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Lesson",
      required: true,
      index: true,
    },
    url: { type: String, required: true, trim: true },
    type: { type: String, required: true, trim: true },
    size: { type: Number, required: true },
  },
  { timestamps: true }
);

export const Asset = mongoose.model("Asset", assetSchema);
