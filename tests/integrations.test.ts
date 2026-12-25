import assert from 'node:assert/strict';
import { getIntegrationsOverview, performIntegrationAction } from '../src/server/integrations';
import { prisma } from '../src/lib/db';

async function main() {
  const overview = await getIntegrationsOverview();
  const ids = overview.providers.map((p) => p.id);
  for (const id of ['meta-ads', 'meta-pixel', 'meta-capi', 'shipping', 'email', 'whatsapp', 'analytics']) {
    assert.ok(ids.includes(id), `integration provider ${id} must be present`);
  }
  const byId = new Map(overview.providers.map((p) => [p.id, p]));

  // Configuration-only providers must never report CONNECTED.
  for (const id of ['shipping', 'email', 'whatsapp', 'analytics']) {
    const p = byId.get(id)!;
    assert.notEqual(p.status, 'CONNECTED', `${id} must not be reported as CONNECTED`);
    assert.equal(p.connected, false, `${id} connected flag must be false`);
  }
  // Meta Pixel reported CONFIGURED only when a valid pixel id exists.
  const pixel = byId.get('meta-pixel')!;
  if (pixel.status === 'CONFIGURED') assert.equal(typeof pixel.details.pixelId, 'string');
  // No secret-looking values leak in the overview payload.
  const json = JSON.stringify(overview);
  assert.ok(!/accessTokenEnc|apiKeyEnc|apiSecretEnc|capiTokenEnc/.test(json), 'overview must not expose encrypted secret fields');
  assert.ok(typeof overview.checkedAt === 'string');

  // Unknown actions are rejected.
  const bad = await performIntegrationAction('test-admin', { providerId: 'shipping', action: 'shipping:sync' });
  assert.equal(bad.ok, false);
  const bad2 = await performIntegrationAction('test-admin', { providerId: 'meta-ads', action: 'meta:sync' });
  assert.equal(bad2.ok, false);

  await prisma.$disconnect();
  console.log('integrations.test.ts: all assertions passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
