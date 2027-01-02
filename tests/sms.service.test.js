import assert from 'node:assert/strict';
import test, { after, describe, mock } from 'node:test';
import { extractTokens, renderBody, countSmsParts, estimateCost, assertTokensValid, previewTemplate } from '../src/services/sms.service.js';
import { School } from '../src/models/schoolModel.js';

const fakeSchool = {
  _id: '64b000000000000000000001',
  name: 'Prampram Bole D/A',
  sms: { provider: 'arke', senderId: 'SukuuPay' },
  academic: {
    ptaMeeting: {
      date: new Date('2027-01-10T00:00:00.000Z'),
      time: '7:30 AM',
      venue: 'School Hall',
      agenda: 'Attitude of wards',
    },
    currentTerm: 'Term 2',
    currentYear: '2026/2027',
  },
};

const fakeSchoolQuery = {
  select: () => ({ lean: () => Promise.resolve(fakeSchool) }),
};

test('token extraction deduplicates and keeps first-appearance order', () => {
  assert.deepEqual(extractTokens('Hi {parentName}, {studentName} owes {balance} (of {balance})'), [
    'parentName',
    'studentName',
    'balance',
  ]);
  assert.deepEqual(extractTokens('no tokens here'), []);
});

test('renderBody substitutes known values and leaves the rest visible', () => {
  const rendered = renderBody('Hi {parentName}, {balance} by {dueDate}', {
    parentName: 'Mr. Mensah',
    balance: '550.00',
    dueDate: '',
  });
  // The blank date stays as the literal token on purpose: a blank reads as
  // addressed to nobody, and `{dueDate}` is a bug the school can see.
  assert.equal(rendered, 'Hi Mr. Mensah, 550.00 by {dueDate}');
});

test('an unknown token is rejected with the offending name in the message', () => {
  assert.throws(
    () => assertTokensValid('Hi {parentname}'),
    (error) => {
      assert.equal(error.code, 'UNKNOWN_SMS_TOKEN');
      assert.match(error.message, /\{parentname\}/);
      return true;
    }
  );
});

test('every known token is accepted', () => {
  const body = '{parentName} {studentName} {studentClass} {balance} {amountPaid} {dueDate} {schoolName} {payLink} {term}';
  assert.equal(assertTokensValid(body).length, 9);
});

test('segment counting follows the GSM-7 concat rules', () => {
  assert.equal(countSmsParts('a'.repeat(160)), 1);
  assert.equal(countSmsParts('a'.repeat(161)), 2);
  assert.equal(countSmsParts('a'.repeat(313)), 2);
  assert.equal(countSmsParts('a'.repeat(314)), 3);
  assert.equal(countSmsParts(''), 1);
});

test('a non-GSM-7 character halves the characters per segment', () => {
  // An emoji is UCS-2: 70 characters per part, so 71 is already two parts where
  // GSM-7 would have made it one. This is a cost the school must be able to see
  // before sending, not discover on the bill.
  const text = 'a'.repeat(70);
  assert.equal(countSmsParts(text), 1);
  assert.equal(countSmsParts(`${text}\u{1F600}`), 2);
});

test('estimated cost is segments times recipients', () => {
  assert.equal(estimateCost('a'.repeat(400), 87), 3 * 87);
  assert.equal(estimateCost('short', 10), 10);
});

// Regression: a school's `academic.ptaMeeting` is what fills the PTA tokens.
// `loadSchool` used to project only `name`/`schoolCode`/`sms.*`, so every bulk
// send and preview rendered `{ptaDate}`, `{ptaTime}`, `{ptaVenue}` and `{agenda}`
// as literal text on the handset. The projection now carries `academic`, so the
// preview renders the real meeting details.
describe('PTA token rendering', () => {
  after(() => mock.restoreAll());

  test('previewTemplate renders the school\'s PTA meeting details', async () => {
    mock.method(School, 'findById', () => fakeSchoolQuery);

    const result = await previewTemplate(
      {
        body: 'Dear {parentName}, {schoolName} invites you to a PTA meeting on {ptaDate} at {ptaTime}, {ptaVenue}. Agenda: {agenda}. Hope to see you.',
        sample: { parentName: 'Sir Pop' },
      },
      { _id: '64b000000000000000000002', role: 'school_admin', schoolId: '64b000000000000000000001' }
    );

    assert.equal(
      result.rendered,
      'Dear Sir Pop, Prampram Bole D/A invites you to a PTA meeting on 10 Jan 2027 at 7:30 AM, School Hall. Agenda: Attitude of wards. Hope to see you.'
    );
    assert.deepEqual(result.unresolvedTokens, []);
  });
});
