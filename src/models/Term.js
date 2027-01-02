import mongoose from "mongoose";

const termSchema = new mongoose.Schema(
  {
    /**
     * The school this term belongs to. A term exists within one school's
     * academic calendar and is scoped by it everywhere it is queried.
     */
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },

    /**
     * The calendar year this term falls in, e.g. 2026. Clamped to a sane
     * range so typoed imports cannot create terms centuries away.
     */
    year: { type: Number, required: true, min: 2000, max: 2100 },

    /**
     * The term's position within its year: 1, 2, 3, or 4. Ghanaian basic
     * schools run three terms, but the schema allows four for schools on
     * different calendars.
     */
    number: { type: Number, required: true, min: 1, max: 4 },

    /** Optional dates until the school configures its weekly calendar. */
    start: { type: Date, default: null },

    end: { type: Date, default: null },

    /**
     * Total number of weeks that make up this term. Drives the weekly
     * lesson-plan grid, grading-period windows and automated scheduling.
     */
    durationWeeks: { type: Number, default: 13, min: 1, max: 24 },

    /**
     * The weeks that make up the term, each with its number within the term
     * and the date that week ends on. Drives the weekly lesson-plan grid.
     */
    weeks: [
      {
        number: { type: Number, required: true, min: 1, max: 24 },
        endingDate: { type: Date, required: true },
      },
    ],

    /**
     * Grading periods (class assessment, mid-term, end-of-term, etc.) expressed
     * as week ranges within this term. `dueDate` is the deadline for entering
     * marks for that window.
     */
    gradingPeriods: [
      {
        key: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        startWeek: { type: Number, required: true, min: 1, max: 24 },
        endWeek: { type: Number, required: true, min: 1, max: 24 },
        dueDate: { type: Date, default: null },
        weight: { type: Number, default: 0, min: 0, max: 100 },
      },
    ],

    /** Week numbers that contain no instruction (breaks/holidays). */
    holidayWeeks: { type: [Number], default: [] },

    /** How `weeks[]` was produced. */
    weekGenerationMode: {
      type: String,
      enum: ['manual', 'auto'],
      default: 'manual',
    },

    /** When report cards for this term are released. */
    reportCardReleaseDate: { type: Date, default: null },

    /**
     * The term the school is currently running. Exactly one per school is
     * meant to be true at any moment, enforced by application code rather
     * than a partial unique index because existing terms already carry
     * whatever value they had.
     */
    isCurrent: { type: Boolean, default: false, index: true },

    /** Soft-delete stamp. Null means the term is live. */
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

termSchema.index(
  { schoolId: 1, year: 1, number: 1 },
  { unique: true }
);

export const Term = mongoose.model("Term", termSchema);
