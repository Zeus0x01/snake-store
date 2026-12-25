import assert from 'node:assert/strict';
import {
  buildExpoPushMessage,
  chunkExpoMessages,
  isExpoPushToken,
  sendExpoPushMessages,
} from '../src/server/expo-push';

async function main() {
  // Token validation
  assert.equal(isExpoPushToken('ExponentPushToken[abcDEF123_-]'), true);
  assert.equal(isExpoPushToken('ExpoPushToken[xyz987]'), true);
  assert.equal(isExpoPushToken('ExponentPushToken[]'), false);
  assert.equal(isExpoPushToken('ExponentPushToken[abc def]'), false);
  assert.equal(isExpoPushToken('invalid'), false);
  assert.equal(isExpoPushToken(''), false);
  assert.equal(isExpoPushToken(null), false);

  // Message shape
  const msg = buildExpoPushMessage({
    token: 'ExponentPushToken[abc123]',
    title: '  طلب جديد\nSNK-1  ',
    body: 'تفاصيل',
    data: { orderId: 'o1' },
  });
  assert.equal(msg.to, 'ExponentPushToken[abc123]');
  assert.equal(msg.title, 'طلب جديد SNK-1');
  assert.equal(msg.sound, 'default');
  assert.equal(msg.channelId, 'snake_orders');
  assert.equal(msg.priority, 'high');
  assert.deepEqual(msg.data, { orderId: 'o1' });

  const silent = buildExpoPushMessage({ token: 'ExponentPushToken[abc123]', title: 't', body: 'b', sound: false });
  assert.equal(silent.sound, undefined);
  assert.equal(silent.channelId, 'snake_orders_silent');
  assert.equal(silent.priority, 'high');

  // Chunking
  const items = Array.from({ length: 250 }, (_, i) => i);
  const chunks = chunkExpoMessages(items, 100);
  assert.deepEqual(chunks.map((c) => c.length), [100, 100, 50]);
  assert.equal(chunks.flat().length, 250);

  // Success ticket parsing
  let calls = 0;
  let lastBody: unknown = null;
  const fetchOk = (async (_url: unknown, init?: { body?: string }) => {
    calls += 1;
    lastBody = JSON.parse(String(init?.body || '[]'));
    const sent = JSON.parse(String(init?.body || '[]')) as { to: string }[];
    return new Response(JSON.stringify({ data: sent.map((m, i) => ({ status: 'ok', id: `ticket-${i}-${m.to.slice(-6)}` })) }), { status: 200 });
  }) as unknown as typeof fetch;

  const messages = Array.from({ length: 3 }, (_, i) => buildExpoPushMessage({ token: `ExponentPushToken[tok${i}]`, title: `t${i}`, body: 'b' }));
  const okTickets = await sendExpoPushMessages(messages, fetchOk);
  assert.equal(calls, 1);
  assert.equal((lastBody as unknown[]).length, 3);
  assert.ok(okTickets.every((t) => t.ok && t.id));
  assert.ok(okTickets[0].id?.startsWith('ticket-0-'));

  // Chunking over 100 messages → two requests
  const many = Array.from({ length: 120 }, (_, i) => buildExpoPushMessage({ token: `ExponentPushToken[m${i}]`, title: 't', body: 'b' }));
  let manyCalls = 0;
  const fetchMany = (async (_url: unknown, init?: { body?: string }) => {
    manyCalls += 1;
    const sent = JSON.parse(String(init?.body || '[]')) as unknown[];
    return new Response(JSON.stringify({ data: sent.map(() => ({ status: 'ok', id: 't' })) }), { status: 200 });
  }) as unknown as typeof fetch;
  const manyTickets = await sendExpoPushMessages(many, fetchMany);
  assert.equal(manyCalls, 2);
  assert.equal(manyTickets.filter((t) => t.ok).length, 120);

  // Error ticket + DeviceNotRegistered
  const fetchTickets = (async (_url: unknown, init?: { body?: string }) => {
    const sent = JSON.parse(String(init?.body || '[]')) as unknown[];
    return new Response(
      JSON.stringify({
        data: sent.map((_, i) =>
          i === 0
            ? { status: 'error', message: 'Device is not registered', details: { error: 'DeviceNotRegistered' } }
            : i === 1
              ? { status: 'error', message: 'Invalid credentials', details: { error: 'InvalidCredentials' } }
              : { status: 'ok', id: 'ok-3' },
        ),
      }),
      { status: 200 },
    );
  }) as unknown as typeof fetch;
  const tickets = await sendExpoPushMessages(messages, fetchTickets);
  assert.equal(tickets[0].ok, false);
  assert.equal(tickets[0].deviceNotRegistered, true);
  assert.equal(tickets[1].ok, false);
  assert.equal(tickets[1].deviceNotRegistered, false);
  assert.equal(tickets[2].ok, true);

  // HTTP failure → all tickets failed, no throw
  const fetchDown = (async () => new Response('nope', { status: 500 })) as unknown as typeof fetch;
  const failed = await sendExpoPushMessages(messages, fetchDown);
  assert.ok(failed.every((t) => !t.ok && t.error));

  // Network throw → all tickets failed, no throw
  const fetchThrow = (async () => {
    throw new Error('offline');
  }) as unknown as typeof fetch;
  const thrown = await sendExpoPushMessages(messages, fetchThrow);
  assert.ok(thrown.every((t) => !t.ok && /offline/.test(t.error || '')));

  console.log('expo-push.test.ts: all assertions passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
