// Regression: approving a request must complete and record a sane pool balance.
//
// The existing smsPurchaseRequests suite is schema/index-only and never executes the
// approval, so the allocation's `balanceAfter` was never actually exercised — which is
// how a stale `pool` reference (undefined in that scope) slipped through and turned
// every approval into a masked 500. This drives the real approveSmsRequest with stubbed
// models and asserts it does not throw and that the allocation snapshot comes from the
// authoritative availability, not an undefined variable.
import { test, describe, afterEach, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';

import { SmsPurchaseRequest } from '../src/models/SmsPurchaseRequest.js';
import { PlatformSmsPoolEntry } from '../src/models/PlatformSmsPoolEntry.js';
import { School } from '../src/models/schoolModel.js';
import { SmsCreditTopUp } from '../src/models/smsCreditTopUpModel.js';
import auditService from '../src/utils/auditService.js';
import { approveSmsRequest } from '../src/services/smsPurchaseRequest.service.js';

// Fail fast on any unmocked database call instead of buffering for the driver's
// 10s timeout — the notification/settings fallbacks are caught and should be quick.
import mongoose from 'mongoose';
mongoose.set('bufferCommands', false);

// Force the ledger path in resolvePoolAvailability: with no Moolre credentials the
// provider balance is unreadable, so availability falls back to the ledger — deterministic,
// no gateway network call.
for (const key of [
  'MOOLRE_API_KEY',
  'MOOLRE_API_USER',
  'MOOLRE_SMS_VASKEY',
  'MOOLRE_SMS_SENDER_ID',
]) {
  delete process.env[key];
}

const makeRequest = (overrides = {}) => {
  const request = {
    _id: '507f1f77bcf86cd799439011',
    requestId: 'SMS-REQ-20260918-7KQ2M1',
    units: 100,
    totalPes: 2500,
    schoolId: '64b000000000000000000001',
    status: 'awaiting_approval',
    payment: { reference: 'MTN-123' },
    approvedBy: null,
    approvedAt: null,
    poolEntryId: null,
    decisionNote: '',
    async save() {
      this.status = 'approved';
      this.approvedAt = new Date();
      return this;
    },
    ...overrides,
  };
  return request;
};

describe('SMS purchase: approval records a sane pool balance', () => {
  let created;
  let schoolBalance;

  beforeEach(() => {
    created = undefined;
    schoolBalance = 250;
  });

  afterEach(() => {
    mock.restoreAll();
  });

  test('approve does not throw and snapshots balanceAfter from availability', async () => {
    const request = makeRequest();

    mock.method(SmsPurchaseRequest, 'findOne', async () => request);
    mock.method(PlatformSmsPoolEntry, 'aggregate', async () => [
      { totalToppedUp: 1000, totalAllocated: 0 }, // ledger available = 1000
    ]);
    mock.method(PlatformSmsPoolEntry, 'create', async (doc) => {
      created = doc;
      return { _id: '507f1f77bcf86cd799439012' };
    });
    mock.method(School, 'findByIdAndUpdate', () => ({
      select: () => ({ _id: request.schoolId, sms: { balance: 350 } }),
    }));
    mock.method(SmsCreditTopUp, 'create', async () => ({}));
    mock.method(auditService, 'log', async () => ({}));

    const result = await approveSmsRequest(request.requestId, { _id: 'admin1' });

    assert.equal(result.alreadyApproved, false);
    // The regression: this must be 1000 - 100, not a ReferenceError/undefined.
    assert.equal(created.balanceAfter, 900);
    assert.equal(created.units, 100);
    assert.equal(created.direction, 'allocation');
    assert.equal(String(created.requestId), request._id);
    assert.equal(request.status, 'approved');
    assert.equal(result.schoolBalance, 350);
  });

  test('approving an already-approved request is idempotent, not an error', async () => {
    const request = makeRequest({ status: 'approved' });
    mock.method(SmsPurchaseRequest, 'findOne', async () => request);

    const result = await approveSmsRequest(request.requestId, { _id: 'admin1' });
    assert.equal(result.alreadyApproved, true);
    assert.equal(created, undefined, 'no allocation should be written on a repeat approve');
  });

  test('approving a request that is not approvable is a 409, not a 500', async () => {
    const request = makeRequest({ status: 'rejected' });
    mock.method(SmsPurchaseRequest, 'findOne', async () => request);

    await assert.rejects(
      () => approveSmsRequest(request.requestId, { _id: 'admin1' }),
      (error) => {
        assert.equal(error.status, 409);
        assert.equal(error.code, 'SMS_REQUEST_NOT_APPROVABLE');
        return true;
      }
    );
  });
});