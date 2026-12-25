import { generateReportCardPdf } from '../src/services/admin/reportCardPdf.service.js';
import { writeFileSync } from 'fs';

const school = {
  name: 'Kumasi Basic School',
  motto: 'Integrity Excellence',
  phone: '+233 24 000 0000',
  email: 'info@kumasibasic.edu.gh',
  address: '12 Cape Coast Rd, Kumasi',
};
const system = { name: 'SukuuPay', logoPath: null };

const base = {
  studentName: 'Ama Mensah',
  studentId: 'STU-2026-001',
  className: 'B1',
  term: 'Term 2',
  academicYear: '2026/2027',
  position: 4,
  classSize: 30,
  attendance: { present: 24, total: 30 },
  conduct: 'Good',
  teacherRemark: { text: 'Consistent effort.' },
  headRemark: { text: 'Keep it up.' },
  subjects: [
    { subject: 'Mathematics', classScore: 22, examScore: 55, totalScore: 77, grade: 'B+', subjectPosition: 2 },
    { subject: 'English', classScore: 20, examScore: 48, totalScore: 68, grade: 'B', subjectPosition: 5 },
  ],
};

const noScores = { ...base, average: null, grade: '', subjects: [] };
const ten = {
  ...base,
  average: 72,
  grade: 'B+',
  subjects: Array.from({ length: 10 }, (_, i) => ({
    subject: `Subject ${i + 1}`,
    classScore: 20 + (i % 8),
    examScore: 40 + (i % 25),
    totalScore: 60 + (i % 30),
    grade: 'B',
    subjectPosition: i + 1,
  })),
};

const out = process.argv[2] || 'pdf-out';
const a = await generateReportCardPdf(noScores, { school, student: { studentName: 'Ama Mensah', studentId: 'STU-2026-001' }, system });
const b = await generateReportCardPdf(ten, { school, student: { studentName: 'Ama Mensah', studentId: 'STU-2026-001' }, system });
writeFileSync(`${out}/no-scores.pdf`, a);
writeFileSync(`${out}/ten-subjects.pdf`, b);

for (const [name, buf] of [['no-scores', a], ['ten-subjects', b]]) {
  const s = buf.toString('latin1');
  const pages = (s.match(/\/Count\s+(\d+)/) || [])[1];
  console.log(name, 'pages=', pages, 'bytes=', buf.length);
}
