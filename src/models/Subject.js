import mongoose from "mongoose";

const subjectSchema = new mongoose.Schema(
  {
    /**
     * The school this subject belongs to. GES default subjects are scoped to
     * the school that adopts them; custom subjects are owned outright.
     */
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },

    /** The subject's name, e.g. "Mathematics" or "Basic Design & Technology". */
    name: { type: String, required: true, trim: true, maxlength: 100 },

    /**
     * True when the school admin added the subject themselves; false when it
     * is one of the GES defaults seeded into every school.
     */
    isCustom: { type: Boolean, default: false },

    /** Soft-delete stamp. Null means the subject is live. */
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

/**
 * A school may not carry two live subjects with the same name. Deleted
 * subjects (`deletedAt` set) are excluded so a school can re-use a name
 * after retiring an old subject, and two deleted rows do not collide either.
 */
subjectSchema.index(
  { schoolId: 1, name: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } }
);

export const Subject = mongoose.model("Subject", subjectSchema);
