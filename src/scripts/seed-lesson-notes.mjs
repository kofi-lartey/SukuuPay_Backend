import mongoose from 'mongoose';
import { MONGODB_URI } from '../config/env.js';
import { School } from '../models/schoolModel.js';
import { Class } from '../models/Class.js';
import { User } from '../models/userModel.js';
import { Subject } from '../models/Subject.js';
import { Term } from '../models/Term.js';
import { LessonPlan } from '../models/LessonPlan.js';
import { Lesson } from '../models/Lesson.js';
import { PlanEvent } from '../models/PlanEvent.js';

const SCHOOL_NAME = 'SukuuPay Basic School';
const SCHOOL_CODE = 'SCH-LN-DEMO';
const YEAR = new Date().getFullYear().toString();
const TERMS_PER_YEAR = 3;
const WEEKS_PER_TERM = 12;

/**
 * GES (Ghana Education Service) subjects per basic-school level.
 * B1-B3 = lower primary, B4-B6 = upper primary, B7-B9 = JHS.
 */
const GES_SUBJECTS_BY_LEVEL = {
  B1: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education'],
  B2: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education'],
  B3: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education'],
  B4: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education', 'Computing'],
  B5: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education', 'Computing'],
  B6: ['English Language', 'Mathematics', 'Science', 'Our World Our People', 'Creative Arts', 'Ghanaian Language', 'Religious and Moral Education', 'Physical Education', 'Computing'],
  B7: ['English Language', 'Mathematics', 'Integrated Science', 'Social Studies', 'Ghanaian Language', 'Religious and Moral Education', 'Creative Arts', 'Physical Education', 'Computing', 'French', 'Career Technology'],
  B8: ['English Language', 'Mathematics', 'Integrated Science', 'Social Studies', 'Ghanaian Language', 'Religious and Moral Education', 'Creative Arts', 'Physical Education', 'Computing', 'French', 'Career Technology'],
  B9: ['English Language', 'Mathematics', 'Integrated Science', 'Social Studies', 'Ghanaian Language', 'Religious and Moral Education', 'Creative Arts', 'Physical Education', 'Computing', 'French', 'Career Technology'],
};

const LEVELS = Object.keys(GES_SUBJECTS_BY_LEVEL);

const samplePhaseContent = {
  phase1: '<p>Greet learners and review the previous lesson through questioning.</p><p>Introduce the new topic and state the learning objective.</p>',
  phase2: '<p>Present new content using examples and demonstrations.</p><p>Guide learners through a group activity.</p><p>Ask questions to check understanding.</p>',
  phase3: '<p>Summarise key points of the lesson.</p><p>Assign a short class exercise to assess learning.</p>',
};

const sampleResources = {
  phase1: 'Chalkboard, chalk',
  phase2: 'Textbook, wall charts, counters',
  phase3: 'Exercise books, pencils',
};

async function ensureSchool() {
  let school = await School.findOne({ schoolCode: SCHOOL_CODE });
  if (school) return school;

  const createdBy = await User.findOne({ role: 'super_admin' }) ||
    await User.create({
      name: 'System Seeder',
      email: `seeder-${Date.now()}@sukupay.local`,
      role: 'super_admin',
      status: 'active',
    });

  school = await School.create({
    name: SCHOOL_NAME,
    slug: 'sukupay-basic-school',
    schoolCode: SCHOOL_CODE,
    type: 'Public',
    schoolLevel: 'Basic/Primary',
    schoolOwnership: 'Public',
    region: 'Greater Accra',
    city: 'Accra',
    address: 'Demo Accra',
    phone: '0200000000',
    email: `demo-${Date.now()}@sukupay.edu.gh`,
    createdBy: createdBy._id,
    status: 'active',
    academic: {
      currentTerm: 'Term 1',
      currentYear: YEAR,
      termsPerYear: TERMS_PER_YEAR,
      classes: LEVELS.map((l) => ({ level: l, className: `${l} A` })),
    },
  });
  return school;
}

async function ensureTeacher(schoolId, name, emailSuffix) {
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}-${emailSuffix}@sukupay.edu.gh`;
  let teacher = await User.findOne({ email, schoolId });
  if (teacher) return teacher;

  teacher = await User.create({
    name,
    email,
    role: 'teacher',
    schoolId,
    status: 'active',
    isEmailVerified: true,
    assignedClasses: [],
  });
  return teacher;
}

async function ensureClass(schoolId, level, teacher) {
  let klass = await Class.findOne({ schoolId, className: `${level} A` });
  if (klass) {
    // refresh teacher if missing
    if (!klass.classTeacherId) klass.classTeacherId = teacher._id;
    await klass.save();
    return klass;
  }

  const subjects = GES_SUBJECTS_BY_LEVEL[level];
  const subjectTeachers = subjects.map((s) => ({ subject: s, teacherId: teacher._id }));

  klass = await Class.create({
    schoolId,
    className: `${level} A`,
    level,
    classTeacherId: teacher._id,
    subjectTeachers,
    subjects,
  });
  return klass;
}

async function ensureSubjects(schoolId, level) {
  const subjects = GES_SUBJECTS_BY_LEVEL[level];
  const created = [];
  for (const name of subjects) {
    let subj = await Subject.findOne({ schoolId, name, deletedAt: null });
    if (!subj) {
      subj = await Subject.create({ schoolId, name, isCustom: false });
    }
    created.push(subj);
  }
  return created;
}

async function ensureTerms(schoolId) {
  const created = [];
  const now = new Date();
  for (let t = 1; t <= TERMS_PER_YEAR; t++) {
    const start = new Date(now.getFullYear(), (t - 1) * 4, 1);
    const end = new Date(now.getFullYear(), t * 4 - 1, 28);
    const weeks = [];
    for (let w = 1; w <= WEEKS_PER_TERM; w++) {
      weeks.push({ number: w, endingDate: new Date(start.getTime() + w * 7 * 24 * 60 * 60 * 1000) });
    }
    let term = await Term.findOne({ schoolId, year: YEAR, number: t });
    if (!term) {
      term = await Term.create({
        schoolId,
        year: YEAR,
        number: t,
        start,
        end,
        weeks,
        isCurrent: t === 1,
      });
    } else {
      term.weeks = weeks;
      term.isCurrent = t === 1;
      await term.save();
    }
    created.push(term);
  }
  return created;
}

async function seedPlans(schoolId, classes, teachers, subjectsByLevel, terms) {
  const term1 = terms[0];
  const plans = [];
  const events = [];

  // Pick a subset of class-subject combinations to seed plans for
  for (let i = 0; i < Math.min(classes.length, 6); i++) {
    const klass = classes[i];
    const level = klass.level;
    const subjectList = subjectsByLevel[level];
    if (!subjectList || subjectList.length === 0) continue;

    // Pick 2 subjects per class
    const subjects = subjectList.slice(0, 2);
    for (const subjectName of subjects) {
      const subject = await Subject.findOne({ schoolId, name: subjectName });
      if (!subject) continue;

      const teacher = teachers[i] || teachers[0];
      const weekNumber = 3;

      // Upsert by unique index
      let plan = await LessonPlan.findOne({
        teacherId: teacher._id,
        classId: klass._id,
        subjectId: subject._id,
        weekNumber,
        termId: term1._id,
      });

      const isNew = !plan;
      if (isNew) {
        plan = new LessonPlan({
          schoolId,
          teacherId: teacher._id,
          classId: klass._id,
          subjectId: subject._id,
          termId: term1._id,
          weekNumber,
          status: 'SUBMITTED',
          classSize: 35,
          submittedAt: new Date(),
        });
        await plan.save();
      }

      // Lessons (Mon-Fri) - only create if none exist
      const existingLessons = await Lesson.countDocuments({ planId: plan._id });
      if (existingLessons === 0) {
        const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
        for (let d = 0; d < days.length; d++) {
          await Lesson.create({
            planId: plan._id,
            day: days[d],
            duration: 60,
            strand: `Strand ${d + 1}`,
            subStrand: `Sub-strand ${d + 1}.1`,
            contentStandard: `B${level.replace('B', '')}.1.${d + 1}.1`,
            indicator: `B${level.replace('B', '')}.1.${d + 1}.1.1`,
            performanceIndicator: `Learner can demonstrate understanding of concept ${d + 1}`,
            coreCompetencies: ['Critical thinking', 'Communication'],
            references: ['GES Curriculum Framework'],
            keywords: ['lesson', subjectName],
            ...samplePhaseContent,
            phase1Resources: sampleResources.phase1,
            phase2Resources: sampleResources.phase2,
            phase3Resources: sampleResources.phase3,
          });
        }
      }

      // Add audit events
      const eventTypes = ['submit'];
      if (plan.status === 'APPROVED') eventTypes.push('approve');
      if (plan.status === 'RETURNED') eventTypes.push('return');
      for (const type of eventTypes) {
        let ev = await PlanEvent.findOne({ planId: plan._id, type, actorId: teacher._id });
        if (!ev) {
          ev = await PlanEvent.create({ planId: plan._id, actorId: teacher._id, type, comment: `Seeded ${type} event` });
        }
        events.push(ev);
      }

      plans.push(plan);
    }
  }

  // Approve a few plans and return a few for variety
  const toApprove = plans.slice(0, 2);
  const toReturn = plans.slice(2, 4);
  const admin = await User.findOne({ schoolId, role: 'school_admin' }) || teachers[0];

  for (const plan of toApprove) {
    plan.status = 'APPROVED';
    plan.reviewedAt = new Date();
    plan.reviewerId = admin._id;
    plan.reviewComment = 'Well structured lesson notes. Approved.';
    await plan.save();
    await PlanEvent.create({ planId: plan._id, actorId: admin._id, type: 'approve', comment: plan.reviewComment });
  }
  for (const plan of toReturn) {
    plan.status = 'RETURNED';
    plan.reviewedAt = new Date();
    plan.reviewerId = admin._id;
    plan.reviewComment = 'Please complete the reflection phase and add more resources.';
    await plan.save();
    await PlanEvent.create({ planId: plan._id, actorId: admin._id, type: 'return', comment: plan.reviewComment });
  }

  return { plans, events };
}

async function run() {
  await mongoose.connect(MONGODB_URI);
  try {
    const school = await ensureSchool();
    const schoolId = school._id;
    console.log(`School: ${school.name} (${schoolId})`);

    // Teachers - one per class level
    const teachers = [];
    for (let i = 0; i < LEVELS.length; i++) {
      const t = await ensureTeacher(schoolId, `Teacher ${LEVELS[i]}`, `t${i}`);
      teachers.push(t);
    }
    console.log(`Teachers: ${teachers.length}`);

    // Classes
    const classes = [];
    for (const level of LEVELS) {
      const klass = await ensureClass(schoolId, level, teachers[LEVELS.indexOf(level)]);
      classes.push(klass);
    }
    console.log(`Classes: ${classes.length}`);

    // Subjects per level
    const subjectsByLevel = {};
    for (const level of LEVELS) {
      subjectsByLevel[level] = await ensureSubjects(schoolId, level);
    }
    const totalSubjects = Object.values(subjectsByLevel).reduce((a, b) => a + b.length, 0);
    console.log(`Subjects: ${totalSubjects}`);

    // Terms
    const terms = await ensureTerms(schoolId);
    console.log(`Terms: ${terms.length}`);

    // Plans
    const { plans, events } = await seedPlans(schoolId, classes, teachers, subjectsByLevel, terms);
    console.log(`Lesson plans: ${plans.length}`);
    console.log(`Plan events: ${events.length}`);

    console.log('\nSeed complete.');
  } finally {
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
