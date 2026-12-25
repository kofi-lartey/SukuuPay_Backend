import fs from 'fs';
import { readFile } from 'fs/promises';
import { createRequire } from 'module';
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

async function text(file) {
  const data = new Uint8Array(await readFile(file));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  const page = await doc.getPage(1);
  const content = await page.getTextContent();
  return content.items.map((i) => i.str).join(' ');
}

for (const f of ['pdf-out/no-scores.pdf', 'pdf-out/ten-subjects.pdf']) {
  const t = await text(f);
  console.log('==', f);
  console.log('  Term 2:', t.includes('Term 2'));
  console.log('  Not yet available:', t.includes('Not yet available'));
  console.log('  0%:', t.includes('0%'));
  console.log('  UNAPPROVED:', t.includes('UNAPPROVED'));
  console.log('  Grade:', t.includes('Grade'));
  console.log('  sample:', t.slice(0, 200));
}
