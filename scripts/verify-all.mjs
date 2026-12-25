import fs from 'fs';
import { readFile } from 'fs/promises';
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

async function pageCount(buf) {
  const data = new Uint8Array(buf);
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  return doc.numPages;
}
async function text(file) {
  const data = new Uint8Array(await readFile(file));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const page = await doc.getPage(1);
  const c = await page.getTextContent();
  return c.items.map((i) => i.str).join(' ');
}

let fail = 0;
const check = (label, ok) => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}`); if (!ok) fail++; };

{
  const buf = fs.readFileSync('pdf-out/no-scores.pdf');
  const t = await text('pdf-out/no-scores.pdf');
  console.log('no-scores.pdf');
  check('1 page', (await pageCount(buf)) === 1);
  check('no "0%"', !t.includes('0%'));
  check('no standalone F grade', !/(^|\s)F(\s|$)/.test(t));
const norm = (t) => t.replace(/\s+/g, ' ').trim();
check('average Not yet available', norm(t).includes('AVERAGE Not yet available'));
check('overall Not yet available', norm(t).includes('Overall total Not yet available'));
check('grade Not yet available', norm(t).includes('Grade Not yet available'));
  check('no "Term Term"', !t.includes('Term Term'));
}
{
  const buf = fs.readFileSync('pdf-out/ten-subjects.pdf');
  const t = await text('pdf-out/ten-subjects.pdf');
  console.log('ten-subjects.pdf');
  check('1 page', (await pageCount(buf)) === 1);
  check('average 72%', t.includes('72%'));
  check('no "0%"', !t.includes('0%'));
  check('has subject rows', t.includes('Subject 10'));
}
console.log(fail === 0 ? '\nALL CHECKS PASSED' : `\n${fail} CHECK(S) FAILED`);
process.exit(fail ? 1 : 0);
