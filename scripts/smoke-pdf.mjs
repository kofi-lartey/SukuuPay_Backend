// Smoke-test the PDF builder with a mock card. Runs from Backend so relative
// font paths resolve the same way they do in production.
const { generateReportCardPdf } = await import('../src/services/admin/reportCardPdf.service.js');

const card = {
  studentName: 'Test Student',
  studentId: 'STU-001',
  className: 'B1',
  term: 'Term 1',
  academicYear: '2026/2027',
  average: 78,
  position: 3,
  classSize: 30,
  grade: 'B',
  attendance: { present: 20, total: 22 },
  conduct: 'Good',
  teacherRemark: { text: 'Keep it up' },
  headRemark: { text: 'Well done' },
  subjects: [
    { subject: 'Mathematics', classScore: 24, examScore: 58, totalScore: 82, grade: 'B', subjectPosition: 2 },
    { subject: 'English', classScore: 20, examScore: 45, totalScore: 65, grade: 'C', subjectPosition: 5 },
  ],
};

try {
  const buf = await generateReportCardPdf(card, {
    school: { name: 'Test School' },
    student: { studentName: 'Test Student', studentId: 'STU-001' },
  });
  const ok = buf.slice(0, 5).toString() === '%PDF-';
  console.log('bytes', buf.length, 'isPdf', ok);
  process.exit(ok ? 0 : 1);
} catch (e) {
  console.error('FAILED', e);
  process.exit(1);
}
