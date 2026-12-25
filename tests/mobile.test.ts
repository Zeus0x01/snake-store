import assert from 'node:assert/strict';
import {
  isAllowedPushEndpoint,
  sanitizeAdminPushUrl,
  validatePushSubscription,
} from '../src/lib/push-validation';
import {
  NOTIFICATION_EVENT_OPTIONS,
  NOTIFICATION_CATEGORY_LABELS,
  PUSH_PREFERENCE_KEYS,
  PUSH_SOUND_PREF_KEY,
  isConfigurablePreferenceKey,
  notificationTypeLabel,
} from '../src/lib/notification-catalog';
import {
  detectImageMime,
  isAllowedImageMime,
  isSafeExternalImageUrl,
  sanitizeUploadFilename,
  sanitizeUploadFolder,
  validateImageBuffer,
  validateImageDataUrl,
} from '../src/lib/image-validation';
import {
  MAX_ANNOUNCEMENT_LENGTH,
  isSafeCmsHref,
  isSafeCmsImageReference,
  sanitizeAnnouncementText,
  sanitizeHeroContent,
  sanitizeSectionContent,
} from '../src/lib/content-validation';

function png(width: number, height: number) {
  const buffer = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buffer, 0);
  buffer.writeUInt32BE(13, 8);
  buffer.write('IHDR', 12, 'ascii');
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  return buffer;
}

function gif(width: number, height: number) {
  const buffer = Buffer.alloc(16);
  buffer.write('GIF89a', 0, 'ascii');
  buffer.writeUInt16LE(width, 6);
  buffer.writeUInt16LE(height, 8);
  return buffer;
}

function jpeg(width: number, height: number) {
  const buffer = Buffer.alloc(20);
  buffer[0] = 0xff;
  buffer[1] = 0xd8;
  buffer[2] = 0xff;
  buffer[3] = 0xc0;
  buffer.writeUInt16BE(17, 4);
  buffer[6] = 8;
  buffer.writeUInt16BE(height, 7);
  buffer.writeUInt16BE(width, 9);
  return buffer;
}

function webp(width: number, height: number) {
  const buffer = Buffer.alloc(32);
  buffer.write('RIFF', 0, 'ascii');
  buffer.write('WEBP', 8, 'ascii');
  buffer.write('VP8X', 12, 'ascii');
  buffer.writeUIntLE(width - 1, 24, 3);
  buffer.writeUIntLE(height - 1, 27, 3);
  return buffer;
}

function main() {
  // ---------- Notification catalog ----------
  const expectedEvents = [
    'NEW_ORDER',
    'PAYMENT_SUBMITTED',
    'PAYMENT_VERIFICATION_REQUIRED',
    'PAYMENT_VERIFIED',
    'ORDER_CANCELLED',
    'LOW_STOCK',
    'OUT_OF_STOCK',
    'ORDER_REQUIRES_ATTENTION',
    'DROP_LAUNCHED',
    'SYSTEM_ALERT',
    'AUTOMATION',
    'TEST_NOTIFICATION',
  ];
  assert.deepEqual(NOTIFICATION_EVENT_OPTIONS.map((e) => e.type), expectedEvents);
  assert.equal(new Set(PUSH_PREFERENCE_KEYS).size, PUSH_PREFERENCE_KEYS.length);
  assert.ok(PUSH_PREFERENCE_KEYS.includes(PUSH_SOUND_PREF_KEY));
  for (const type of expectedEvents) {
    assert.ok(isConfigurablePreferenceKey(type));
    assert.equal(notificationTypeLabel(type), NOTIFICATION_EVENT_OPTIONS.find((e) => e.type === type)?.label);
  }
  assert.equal(isConfigurablePreferenceKey('UNKNOWN_EVENT'), false);
  assert.equal(NOTIFICATION_CATEGORY_LABELS.orders, 'الطلبات');

  // ---------- Push subscription validation ----------
  const p256dh = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 7)]).toString('base64url');
  const auth = Buffer.alloc(16, 3).toString('base64url');
  const endpoint = 'https://fcm.googleapis.com/fcm/send/abc1234567890';
  assert.equal(isAllowedPushEndpoint(endpoint), true);
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/abc1234567890'), true);
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/abc1234567890'), true);
  assert.equal(isAllowedPushEndpoint('https://wns2-abc.notify.windows.com/w/?token=abc1234567890'), true);
  assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/fcm/send/abc1234567890'), false);
  assert.equal(isAllowedPushEndpoint('https://evil.example/fcm/send/abc1234567890'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/'), false);
  assert.equal(isAllowedPushEndpoint('https://user:pass@fcm.googleapis.com/fcm/send/abc123'), false);
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com:8443/fcm/send/abc123'), false);

  const valid = validatePushSubscription({ endpoint, keys: { p256dh, auth } });
  assert.equal(valid.ok, true);
  assert.equal(validatePushSubscription({ endpoint, keys: { p256dh, auth: 'short' } }).ok, false);
  assert.equal(
    validatePushSubscription({ endpoint, keys: { p256dh: Buffer.alloc(65, 5).toString('base64url'), auth } }).ok,
    false,
  );
  assert.equal(
    validatePushSubscription({
      endpoint: 'https://evil.example/fcm/send/abc1234567890',
      keys: { p256dh, auth },
    }).ok,
    false,
  );
  assert.equal(validatePushSubscription(null).ok, false);

  // ---------- Push URL sanitization ----------
  assert.equal(sanitizeAdminPushUrl('/admin/orders/order123?tab=timeline#top'), '/admin/orders/order123?tab=timeline#top');
  assert.equal(sanitizeAdminPushUrl('https://evil.example/admin/orders', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl('//evil.example/admin', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl('/admin\\evil', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl('javascript:alert(1)', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl('/administrator', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl('/admin/orders/a\u0000b', 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl(null, 'order123'), '/admin/orders/order123');
  assert.equal(sanitizeAdminPushUrl(null, null), '/admin/notifications');
  assert.equal(sanitizeAdminPushUrl('/not-admin'), '/admin/notifications');

  // ---------- Image magic bytes / dimensions ----------
  assert.equal(detectImageMime(png(10, 20)), 'image/png');
  assert.equal(detectImageMime(gif(10, 20)), 'image/gif');
  assert.equal(detectImageMime(jpeg(10, 20)), 'image/jpeg');
  assert.equal(detectImageMime(webp(10, 20)), 'image/webp');
  assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(detectImageMime(Buffer.from('not an image')), null);
  assert.equal(isAllowedImageMime('image/png'), true);
  assert.equal(isAllowedImageMime('image/svg+xml'), false);

  const okPng = validateImageBuffer(png(10, 20), 'image/png');
  assert.equal(okPng.ok, true);
  if (okPng.ok) {
    assert.equal(okPng.width, 10);
    assert.equal(okPng.height, 20);
  }
  const gifResult = validateImageBuffer(gif(12, 34), 'image/gif');
  assert.equal(gifResult.ok, true);
  const jpegResult = validateImageBuffer(jpeg(64, 48), 'image/jpeg');
  assert.equal(jpegResult.ok, true);
  if (jpegResult.ok) {
    assert.equal(jpegResult.width, 64);
    assert.equal(jpegResult.height, 48);
  }
  const webpResult = validateImageBuffer(webp(300, 400), 'image/webp');
  assert.equal(webpResult.ok, true);
  if (webpResult.ok) {
    assert.equal(webpResult.width, 300);
    assert.equal(webpResult.height, 400);
  }
  assert.equal(validateImageBuffer(png(10, 20), 'image/jpeg').ok, false);
  assert.equal(validateImageBuffer(Buffer.from('RIFFxxxxWEBP'), 'image/webp').ok, false);
  assert.equal(validateImageBuffer(png(10, 20), 'image/png', { maxBytes: 4 }).ok, false);
  assert.equal(validateImageBuffer(png(10, 20), 'image/png', { maxDimension: 5 }).ok, false);
  assert.equal(validateImageBuffer(png(10, 20), 'image/png', { maxPixels: 100 }).ok, false);
  assert.equal(validateImageBuffer(Buffer.alloc(0), 'image/png').ok, false);

  const pngDataUrl = `data:image/png;base64,${png(8, 8).toString('base64')}`;
  assert.equal(validateImageDataUrl(pngDataUrl).ok, true);
  assert.equal(validateImageDataUrl('data:image/svg+xml;base64,PHN2Zz4=').ok, false);
  assert.equal(validateImageDataUrl('https://example.com/a.png').ok, false);
  assert.equal(validateImageDataUrl('data:image/png;base64,***').ok, false);

  assert.equal(sanitizeUploadFilename('../../evil<>:"|?*name.png'), 'evilname.png');
  assert.equal(sanitizeUploadFilename('   ', 'fallback'), 'fallback');
  assert.equal(sanitizeUploadFolder('../../My Folder!!'), 'myfolder');
  assert.equal(sanitizeUploadFolder('', 'uploads'), 'uploads');
  assert.equal(isSafeExternalImageUrl('https://cdn.example.com/a.webp'), true);
  assert.equal(isSafeExternalImageUrl('http://cdn.example.com/a.webp'), true);
  assert.equal(isSafeExternalImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeExternalImageUrl('https://user:pass@cdn.example.com/a.webp'), false);
  assert.equal(isSafeExternalImageUrl('//cdn.example.com/a.webp'), false);

  // ---------- CMS content validation ----------
  assert.equal(isSafeCmsHref('/shop'), true);
  assert.equal(isSafeCmsHref('/product/a?x=1#y'), true);
  assert.equal(isSafeCmsHref('https://example.com/shop'), true);
  assert.equal(isSafeCmsHref('mailto:hello@example.com'), true);
  assert.equal(isSafeCmsHref('tel:+201234567890'), true);
  assert.equal(isSafeCmsHref('javascript:alert(1)'), false);
  assert.equal(isSafeCmsHref('data:text/html,hi'), false);
  assert.equal(isSafeCmsHref('//evil.example/x'), false);
  assert.equal(isSafeCmsHref('/a b'), false);
  assert.equal(isSafeCmsHref('https://user:pass@example.com/'), false);
  assert.equal(isSafeCmsImageReference(''), true);
  assert.equal(isSafeCmsImageReference('/img/shed/burgundy.webp'), true);
  assert.equal(isSafeCmsImageReference('/img/../secret'), false);
  assert.equal(isSafeCmsImageReference('javascript:alert(1)'), false);
  assert.equal(isSafeCmsImageReference('data:image/png;base64,AAAA'), false);
  assert.equal(isSafeCmsImageReference(pngDataUrl), true);

  const hero = sanitizeHeroContent({
    titleLines: ['SNAKE', 'FORM AND', 'FUNCTION.'],
    description: '  وصف\u0000 جديد\r\nسطر ثاني  ',
    ctaHref: '/shop',
    heroImage: '/img/shed/burgundy.webp',
    mobileHeroImage: pngDataUrl,
  });
  assert.equal(hero.ok, true);
  if (hero.ok) {
    assert.equal(hero.value.description, 'وصف جديد\nسطر ثاني');
    assert.equal(hero.value.mobileHeroImage, pngDataUrl);
    assert.equal(hero.value.ctaHref, '/shop');
  }
  assert.equal(sanitizeHeroContent({ titleLines: [], ctaHref: '/shop' }).ok, false);
  assert.equal(sanitizeHeroContent({ titleLines: ['X'], ctaHref: 'javascript:alert(1)' }).ok, false);
  assert.equal(sanitizeHeroContent({ titleLines: ['X'], heroImage: 'https://user:pass@x.test/a.png' }).ok, false);
  assert.equal(
    sanitizeSectionContent('products', { label: ' A ', productIds: ['p1', '', 5], showColorHint: false }).ok,
    true,
  );
  const cta = sanitizeSectionContent('cta', {
    titleLines: ['THE DROP'],
    ctaHref: '/shop',
    image: '/img/shed/burgundy.webp',
  });
  assert.equal(cta.ok, true);
  assert.equal(sanitizeSectionContent('cta', { titleLines: ['X'], ctaHref: 'javascript:x' }).ok, false);

  assert.equal(sanitizeAnnouncementText('  New\r\n drop   today  '), 'New drop today');
  assert.equal(sanitizeAnnouncementText('x'.repeat(400)).length, MAX_ANNOUNCEMENT_LENGTH);

  console.log('Mobile libraries tests passed');
}

main();
