import assert from 'node:assert/strict';
import { normalizeOcrText, evaluatePaymentReceipt } from '../src/lib/payment-ocr';

const ORDER_CREATED = new Date('2026-12-24T15:00:00Z'); // 17:00 Cairo
const NOW = new Date('2026-12-24T16:00:00Z'); // 18:00 Cairo

assert.equal(normalizeOcrText('المبلغ ١٥٠٠٫٥٠'), 'المبلغ 1500.50');
assert.equal(normalizeOcrText('  amount   1,500\tEGP '), 'amount 1,500 EGP');

const arabicSuccess = [
  'إنستاباي',
  'تم التحويل بنجاح',
  'المبلغ: 1,500.00 جنيه',
  'إلى: ahmed@instapay',
  'التاريخ: 24/12/2026 05:30 م',
  'رقم العملية: IPN-884412',
].join('\n');
const base = {
  text: arabicSuccess,
  orderTotal: 1500,
  orderCreatedAt: ORDER_CREATED,
  now: NOW,
  instapayHandle: 'ahmed@instapay',
  recipientName: null,
};
const auto = evaluatePaymentReceipt(base);
assert.equal(auto.decision, 'AUTO_VERIFY');
assert.deepEqual(auto.checks, { amount: true, recipient: true, date: true });
assert.deepEqual(auto.reasons, []);
assert.equal(auto.extracted.amount, 1500);
assert.ok(auto.extracted.date);
assert.equal(auto.extracted.reference, 'IPN-884412');

// Arabic-Indic digits + English labels + ISO date/time
const indic = evaluatePaymentReceipt({
  ...base,
  text: 'Transfer successful\nAmount: ١٥٠٠٫٠٠ EGP\nTo: ahmed@instapay\nDate: 2026-12-24 17:20\nRef: TXN99881',
});
assert.equal(indic.decision, 'AUTO_VERIFY');
assert.equal(indic.extracted.amount, 1500);
assert.equal(indic.extracted.reference, 'TXN99881');

// recipient name only (normalized alef/yaa)
const nameMatch = evaluatePaymentReceipt({
  ...base,
  text: 'المبلغ: 1500\nإلى: احمد حمدى\nالتاريخ: 2026-12-24',
  instapayHandle: null,
  recipientName: 'أحمد حمدي',
});
assert.equal(nameMatch.checks.recipient, true);

// mismatch matrix
const wrongAmount = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('1,500.00', '1,400.00') });
assert.equal(wrongAmount.decision, 'NEEDS_REVIEW');
assert.deepEqual(wrongAmount.checks, { amount: false, recipient: true, date: true });
assert.deepEqual(wrongAmount.reasons, ['AMOUNT_MISMATCH']);

const wrongRecipient = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('ahmed@instapay', 'other@instapay') });
assert.deepEqual(wrongRecipient.checks, { amount: true, recipient: false, date: true });
assert.deepEqual(wrongRecipient.reasons, ['RECIPIENT_UNVERIFIED']);

const noConfig = evaluatePaymentReceipt({ ...base, instapayHandle: null, recipientName: null });
assert.equal(noConfig.checks.recipient, false);
assert.deepEqual(noConfig.reasons, ['RECIPIENT_UNVERIFIED']);

const missingDate = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('التاريخ: 24/12/2026 05:30 م', '') });
assert.equal(missingDate.checks.date, false);
assert.deepEqual(missingDate.reasons, ['DATE_MISSING']);

const outOfWindow = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('05:30 م', '08:00 م') });
assert.equal(outOfWindow.checks.date, false);
assert.deepEqual(outOfWindow.reasons, ['DATE_OUT_OF_RANGE']);

// date-only: Cairo calendar day, not midnight
const dateOnlySameDay = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('24/12/2026 05:30 م', '2026-12-24') });
assert.equal(dateOnlySameDay.checks.date, true);
const dateOnlyPrevDay = evaluatePaymentReceipt({ ...base, text: arabicSuccess.replace('24/12/2026 05:30 م', '2026-12-23') });
assert.equal(dateOnlyPrevDay.checks.date, false);
assert.deepEqual(dateOnlyPrevDay.reasons, ['DATE_OUT_OF_RANGE']);

// ambiguous dd/mm accepted when the dd/mm reading is in range
const ambiguous = evaluatePaymentReceipt({
  ...base,
  text: arabicSuccess.replace('24/12/2026 05:30 م', '05/12/2026'),
  orderCreatedAt: new Date('2026-12-05T15:00:00Z'),
  now: new Date('2026-12-05T16:00:00Z'),
});
assert.equal(ambiguous.checks.date, true);

// empty text -> all three missing reasons, ordered
const empty = evaluatePaymentReceipt({ ...base, text: '' });
assert.equal(empty.decision, 'NEEDS_REVIEW');
assert.deepEqual(empty.reasons, ['AMOUNT_MISSING', 'RECIPIENT_UNVERIFIED', 'DATE_MISSING']);

// regression: English labels must not match inside other words (Subtotal != Total)
const subtotalFirst = evaluatePaymentReceipt({
  ...base,
  text: 'Subtotal: 1,400\nTotal: 1,500\nإلى: ahmed@instapay\nالتاريخ: 24/12/2026 05:30 م',
});
assert.equal(subtotalFirst.extracted.amount, 1500);
assert.equal(subtotalFirst.checks.amount, true);
assert.equal(subtotalFirst.decision, 'AUTO_VERIFY');

// regression: date/time fragments must never be treated as the fallback amount
const dateOnlyTokens = evaluatePaymentReceipt({
  ...base,
  orderTotal: 2026,
  text: 'إلى: ahmed@instapay\nالتاريخ: 24/12/2026 05:30 م',
});
assert.equal(dateOnlyTokens.checks.amount, false);
assert.deepEqual(dateOnlyTokens.reasons, ['AMOUNT_MISSING']);
assert.equal(dateOnlyTokens.decision, 'NEEDS_REVIEW');

// regression: single unlabeled money token still matches when the rest is valid
const unlabeledMoney = evaluatePaymentReceipt({
  ...base,
  text: 'تحويل ناجح 1500 جنيه\nإلى: ahmed@instapay\nالتاريخ: 24/12/2026 05:30 م',
});
assert.equal(unlabeledMoney.extracted.amount, 1500);
assert.equal(unlabeledMoney.checks.amount, true);
assert.equal(unlabeledMoney.decision, 'AUTO_VERIFY');

console.log('payment-ocr.test.ts: all assertions passed');
