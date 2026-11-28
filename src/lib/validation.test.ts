import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMailtoHref,
  estimateBase64Bytes,
  isSafeHttpUrl,
  MAX_UPLOAD_BYTES,
  validateUploadMeta,
} from './validation';

test('validateUploadMeta accepts valid JPG/PNG/PDF within 10 MB', () => {
  assert.deepEqual(validateUploadMeta('image/png', 1024), { ok: true });
  assert.deepEqual(validateUploadMeta('image/jpeg', MAX_UPLOAD_BYTES), { ok: true });
  assert.deepEqual(validateUploadMeta('application/pdf', 512000), { ok: true });
});

test('validateUploadMeta rejects oversized files and disallowed types', () => {
  const tooLarge = validateUploadMeta('image/png', MAX_UPLOAD_BYTES + 1);
  assert.equal(tooLarge.ok, false);

  const badMime = validateUploadMeta('text/html', 100);
  assert.equal(badMime.ok, false);

  const empty = validateUploadMeta('image/png', 0);
  assert.equal(empty.ok, false);
});

test('isSafeHttpUrl allows http/https and rejects javascript/data schemes', () => {
  assert.equal(isSafeHttpUrl('https://www.trai.gov.in/'), true);
  assert.equal(isSafeHttpUrl('http://example.org/help'), true);
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeHttpUrl('not a url'), false);
});

test('buildMailtoHref encodes spaces as %20 and sanitizes recipient', () => {
  const href = buildMailtoHref(
    'Billing Dispute: Oct 2026',
    'Hello Team,\nPlease refund ₹98.',
    'support@inditel.example',
  );
  assert.ok(href.startsWith('mailto:support@inditel.example?'));
  assert.ok(href.includes('Billing%20Dispute'));
  assert.ok(!href.includes('+'));
});

test('estimateBase64Bytes computes decoded byte length', () => {
  const b64 = Buffer.from('hello world').toString('base64');
  assert.equal(estimateBase64Bytes(b64), 11);
});
