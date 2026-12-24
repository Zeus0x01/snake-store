import assert from 'node:assert/strict';
import {
  generateTelegramLinkToken,
  isValidTelegramLinkToken,
  telegramDeepLink,
  parseTelegramUpdate,
  verifyWebhookSecret,
  escapeTelegramHtml,
  telegramUpdateKey,
} from '../src/lib/payment-telegram';

const token = generateTelegramLinkToken();
assert.match(token, /^[A-Za-z0-9_-]{16,64}$/);
assert.equal(isValidTelegramLinkToken(token), true);
assert.equal(isValidTelegramLinkToken('short'), false);
assert.equal(isValidTelegramLinkToken('bad token!'), false);
assert.equal(new Set(Array.from({ length: 20 }, generateTelegramLinkToken)).size, 20);

assert.equal(telegramDeepLink('@SNAKE0x01_BOT', token), `https://t.me/SNAKE0x01_BOT?start=${token}`);
assert.equal(telegramDeepLink('SNAKE0x01_BOT', 'bad token'), null);
assert.equal(telegramDeepLink('', token), null);

const start = parseTelegramUpdate({ update_id: 1, message: { message_id: 11, chat: { id: 12345 }, text: `/start ${token}` } });
assert.deepEqual(start, { kind: 'start', chatId: '12345', messageId: 11, token });
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 12, chat: { id: -100999 }, text: '/start@SNAKE0x01_BOT abc' } }),
  { kind: 'start', chatId: '-100999', messageId: 12, token: null },
);
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 13, chat: { id: 5 }, text: '/start' } }),
  { kind: 'start', chatId: '5', messageId: 13, token: null },
);

// largest photo picked
assert.deepEqual(
  parseTelegramUpdate({
    message: {
      message_id: 21,
      chat: { id: 12345 },
      photo: [
        { file_id: 'small', width: 90, height: 90, file_size: 1000 },
        { file_id: 'large', width: 1280, height: 720, file_size: 90000 },
        { file_id: 'mid', width: 320, height: 320, file_size: 5000 },
      ],
    },
  }),
  { kind: 'photo', chatId: '12345', messageId: 21, fileId: 'large' },
);

// image documents accepted; non-image documents become 'other'
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 22, chat: { id: 1 }, document: { file_id: 'doc1', mime_type: 'image/png' } } }),
  { kind: 'photo', chatId: '1', messageId: 22, fileId: 'doc1' },
);
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 23, chat: { id: 1 }, document: { file_id: 'doc2', mime_type: 'application/pdf' } } }),
  { kind: 'other', chatId: '1', messageId: 23 },
);
assert.equal(parseTelegramUpdate({ callback_query: {} }).kind, 'ignore');
assert.deepEqual(
  parseTelegramUpdate({ message: { message_id: 24, chat: { id: 7 }, text: 'hello' } }),
  { kind: 'text', chatId: '7', messageId: 24, text: 'hello' },
);

assert.equal(verifyWebhookSecret('s3cret', 's3cret'), true);
assert.equal(verifyWebhookSecret('wrong', 's3cret'), false);
assert.equal(verifyWebhookSecret('', ''), false);
assert.equal(verifyWebhookSecret('s3cret', ''), false);
assert.equal(verifyWebhookSecret(null, 's3cret'), false);

const esc = escapeTelegramHtml('<b>A & B</b>');
assert.equal(esc.includes('<'), false);
assert.equal(esc.includes('>'), false);
const AMP = String.fromCharCode(38);
assert.ok(esc.includes(AMP + 'lt;b' + AMP + 'gt;'));
assert.ok(esc.includes(AMP + 'amp;'));

assert.equal(telegramUpdateKey('-100123', 55), 'tg:-100123:55');
console.log('payment-telegram.test.ts: all assertions passed');
