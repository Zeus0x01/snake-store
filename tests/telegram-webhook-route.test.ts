import assert from 'node:assert/strict';
import { POST, GET } from '../src/app/api/telegram/webhook/route';

async function main() {
  const saved = process.env.TELEGRAM_WEBHOOK_SECRET;
  try {
    process.env.TELEGRAM_WEBHOOK_SECRET = 'route-secret';
    const url = 'http://localhost/api/telegram/webhook';
    const call = (headers: Record<string, string>, body = '{}') =>
      POST(new Request(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body }));

    assert.equal((await call({ 'x-telegram-bot-api-secret-token': 'wrong' })).status, 401);
    assert.equal((await call({})).status, 401);
    assert.equal((await call({ 'x-telegram-bot-api-secret-token': 'route-secret' }, '{bad json')).status, 200);
    const ok = await call({ 'x-telegram-bot-api-secret-token': 'route-secret' }, JSON.stringify({ update_id: 1 }));
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).ok, true);
    assert.equal((await GET()).status, 405);

    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    assert.equal((await call({ 'x-telegram-bot-api-secret-token': '' })).status, 401);
    console.log('telegram-webhook-route.test.ts: all assertions passed');
  } finally {
    if (saved === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET;
    else process.env.TELEGRAM_WEBHOOK_SECRET = saved;
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
