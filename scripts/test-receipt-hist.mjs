import { generateReceiptPdf } from '../src/utils/receiptService.js';
import fs from 'fs';
const p = { amount: 1000, receiptNumber: 'TEST-1', paymentMethod: 'cash', completedAt: new Date(), paymentHistory: [{ date: new Date(), amount: 1000, reference: 'R1', method: 'cash' }, { date: new Date(), amount: 2000, reference: 'R2', method: 'momo' }] };
const student = { studentName: 'Test', studentId: 'T1', studentClass: 'JHS 1', totalOwed: 5000, totalPaid: 3000, balance: 2000 };
const school = { name: 'S', address: 'A' };
const buf = await generateReceiptPdf(p, { student, school });
fs.writeFileSync('C:/Users/kofiLartey/Desktop/SukuuPay/Backend/test-receipt-hist.pdf', buf);
console.log('bytes', buf.length, 'historyText', buf.includes(Buffer.from('Payment history')) ? 'yes' : 'no');
