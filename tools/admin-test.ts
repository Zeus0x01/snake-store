import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';

const BASE = process.env.E2E_BASE || 'http://localhost:3000';
const MUTATE = process.env.ADMIN_TEST_MUTATE === '1';
const TARGET_ID = 'single-zip-hoodie';
const prisma = new PrismaClient();
const results: string[] = [];
let failed = 0;

function ok(cond: boolean, label: string, extra = '') {
  if (cond) results.push(`PASS  ${label}`);
  else {
    failed++;
    results.push(`FAIL  ${label}${extra ? ' - ' + extra : ''}`);
  }
}

function envValue(key: string): string {
  if (!fs.existsSync('.env')) return '';
  const raw = fs.readFileSync('.env', 'utf8');
  const m = raw.match(new RegExp(`^${key}=(?:"([^"]*)"|'([^']*)'|([^\\r\\n]*))`, 'm'));
  return (m?.[1] ?? m?.[2] ?? m?.[3] ?? '').trim();
}

function money(n: number) {
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(n))} EGP`;
}

async function openAdmin(page: import('playwright').Page, adminPassword: string, tab?: RegExp) {
  await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
  if (await page.locator('#admin-pw').count()) {
    await page.fill('#admin-pw', adminPassword);
    await page.click('button[type=submit]');
    await page.waitForSelector('.st-admin', { timeout: 30000 });
  }
  if (tab) {
    await page.getByRole('tab', { name: tab }).click();
  }
}

async function main() {
  const adminPassword = envValue('ADMIN_PASSWORD');
  if (!adminPassword) throw new Error('ADMIN_PASSWORD missing in .env');
  const target = await prisma.product.findUnique({
    where: { id: TARGET_ID },
    include: { sizes: true },
  });
  if (!target) throw new Error(`${TARGET_ID} missing`);
  const originalPrice = target.price;
  const originalSizes = target.sizes.map((s) => `${s.size}:${s.stock}`).sort().join(',');
  const originalSnapshot = {
    name: target.name,
    nameAr: target.nameAr,
    type: target.type,
    code: target.code,
    sizeLabel: target.sizeLabel,
    sub: target.sub,
    blurb: target.blurb,
    price: target.price,
    color: target.color,
    accent: target.accent,
    badge: target.badge,
    hot: target.hot,
    active: target.active,
    care: target.care,
    images: target.images,
    frames: target.frames,
    variants: target.variants,
  };
  const originalVariants = JSON.parse(target.variants) as string[];
  const originalImages = JSON.parse(target.images) as string[];

  const stamp = Date.now().toString(36);
  const tempProductSlug = `admin-test-${stamp}`;
  let tempProductId: string | null = null;
  let tempOrderId: string | null = null;
  let tempOrderStock: { productId: string; size: string; qty: number } | null = null;

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      acceptDownloads: true,
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(`http ${res.status()} ${res.url()}`);
    });

    await openAdmin(page, adminPassword);

    /* ---------------- overview ---------------- */
    ok((await page.locator('.ap-overview').count()) === 1, 'admin landing tab shows the overview dashboard');
    ok((await page.locator('.ap-kpi').count()) === 4, 'overview shows four KPI cards');
    const overviewText = (await page.locator('.ap-overview').innerText()) || '';
    ok(
      overviewText.includes('إجمالي الطلبات') &&
        overviewText.includes('إجمالي المبيعات') &&
        overviewText.includes('بانتظار تأكيد الدفع'),
      'overview shows orders, sales and pending-payment metrics',
    );
    ok(
      overviewText.includes('أحدث الطلبات') &&
        overviewText.includes('الأكثر مبيعًا') &&
        overviewText.includes('تنبيهات المخزون'),
      'overview shows recent orders, best sellers and stock alerts',
    );
    ok((await page.locator('.ap-tabs [role="tab"]').count()) === 5, 'admin exposes five dashboard tabs');
    for (const name of ['نظرة عامة', 'الطلبات', 'المنتجات', 'العملاء', 'النشرة البريدية']) {
      ok(
        (await page.getByRole('tab', { name: new RegExp(name) }).count()) === 1,
        `admin has tab ${name}`,
      );
    }
    await page.screenshot({ path: 'tools/shots/admin-overview.png', fullPage: false });

    /* ---------------- orders CRM ---------------- */
    await page.getByRole('tab', { name: /الطلبات/ }).click();
    await page.waitForSelector('.ap-orders');
    const orderRowCount = await page.locator('.ap-order-row').count();
    ok(orderRowCount > 0, 'orders tab shows existing orders', String(orderRowCount));
    ok((await page.locator('#ap-order-search').count()) === 1, 'orders search input exists');
    ok((await page.locator('#ap-order-status').count()) === 1, 'orders status filter exists');
    ok((await page.locator('#ap-order-payment').count()) === 1, 'orders payment filter exists');
    ok((await page.locator('#ap-order-sort').count()) === 1, 'orders sort control exists');
    ok((await page.locator('.ap-order-delete-row').count()) === orderRowCount, 'every order row has a delete button');
    ok((await page.locator('.ap-orders-table select').count()) === orderRowCount, 'every order row has a status select');

    const firstNumber = (await page.locator('.ap-order-open').first().innerText()).trim();
    const firstStatus = await page.locator('.ap-order-row select').first().inputValue();
    await page.fill('#ap-order-search', firstNumber);
    await page.waitForTimeout(150);
    ok(
      (await page.locator('.ap-order-row').count()) === 1,
      'orders search narrows to the matching order number',
      firstNumber,
    );
    await page.click('.ap-orders-reset');
    await page.selectOption('#ap-order-status', firstStatus);
    await page.waitForTimeout(120);
    const filteredStatuses = await page.locator('.ap-order-row select').evaluateAll((els) =>
      els.map((el) => (el as HTMLSelectElement).value),
    );
    ok(
      filteredStatuses.length > 0 && filteredStatuses.every((s) => s === firstStatus),
      'orders status filter returns only matching statuses',
      firstStatus,
    );
    await page.click('.ap-orders-reset');
    await page.waitForTimeout(100);

    await page.locator('.ap-order-open').first().click();
    await page.waitForSelector('.ap-order-modal');
    const modalText = (await page.locator('.ap-order-modal').innerText()) || '';
    ok(
      modalText.includes('بيانات العميل') &&
        modalText.includes('بيانات الطلب') &&
        modalText.includes('المنتجات') &&
        modalText.includes('الإجمالي'),
      'order detail modal shows customer, order and item details',
    );
    ok((await page.locator('.ap-order-delete').count()) === 1, 'order detail modal exposes delete action');
    await page.locator('.ap-order-modal .ap-close').click();
    await page.waitForSelector('.ap-order-modal', { state: 'detached' });

    const [ordersDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.ap-export-orders'),
    ]);
    const ordersCsvPath = await ordersDownload.path();
    const ordersCsv = ordersCsvPath ? fs.readFileSync(ordersCsvPath, 'utf8') : '';
    ok(
      ordersDownload.suggestedFilename().startsWith('snake-orders-') &&
        ordersCsv.includes('Order Number') &&
        ordersCsv.includes(firstNumber),
      'orders CSV export downloads filtered order data',
      ordersDownload.suggestedFilename(),
    );
    await page.screenshot({ path: 'tools/shots/admin-orders.png', fullPage: false });

    /* ---------------- customers ---------------- */
    await page.getByRole('tab', { name: /العملاء/ }).click();
    await page.waitForSelector('.ap-customers');
    const customerRows = await page.locator('.ap-customer-row').count();
    ok(customerRows > 0, 'customers tab derives customers from orders', String(customerRows));
    ok((await page.locator('#ap-customer-search').count()) === 1, 'customers search input exists');
    const [customersDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.ap-export-customers'),
    ]);
    const customersCsvPath = await customersDownload.path();
    const customersCsv = customersCsvPath ? fs.readFileSync(customersCsvPath, 'utf8') : '';
    ok(
      customersDownload.suggestedFilename().startsWith('snake-customers-') &&
        customersCsv.includes('Customer') &&
        customersCsv.includes('Total Spent'),
      'customers CSV export downloads customer data',
    );
    const customerPhone = (await page.locator('.ap-customer-row').first().getAttribute('data-phone')) || '';
    await page.locator('.ap-show-customer-orders').first().click();
    await page.waitForSelector('.ap-orders');
    await page.waitForFunction(
      (phone) => (document.querySelector('#ap-order-search') as HTMLInputElement | null)?.value === phone,
      customerPhone,
    );
    ok(
      (await page.locator('.ap-order-row').count()) > 0,
      'customer drill-down switches to orders filtered by phone',
      customerPhone,
    );

    /* ---------------- newsletter ---------------- */
    await page.getByRole('tab', { name: /النشرة البريدية/ }).click();
    await page.waitForSelector('.ap-newsletter');
    ok((await page.locator('.ap-export-newsletter').count()) === 1, 'newsletter tab exposes CSV export');
    const [newsletterDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.ap-export-newsletter'),
    ]);
    const newsletterCsvPath = await newsletterDownload.path();
    const newsletterCsv = newsletterCsvPath ? fs.readFileSync(newsletterCsvPath, 'utf8') : '';
    ok(
      newsletterDownload.suggestedFilename().startsWith('snake-newsletter-') && newsletterCsv.includes('Email'),
      'newsletter CSV export downloads subscriber data',
    );

    /* ---------------- products ---------------- */
    await page.getByRole('tab', { name: /المنتجات/ }).click();
    await page.waitForSelector('.ap-products');
    ok((await page.locator('.ap-card').count()) === 4, 'admin dashboard lists four active catalog products');
    ok((await page.locator('.ap-add-product').count()) === 1, 'products tab exposes add product action');
    ok((await page.locator('.ap-export-products').count()) === 1, 'products tab exposes CSV export');
    ok(
      (await page.locator('.ap-product-filter').count()) === 3,
      'products tab has active / hidden / all filters',
    );
    const card = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
    ok((await card.count()) === 1, `product editor card exists for ${TARGET_ID}`);
    ok((await card.locator(`input[id="price-${TARGET_ID}"]`).count()) === 1, 'quick price input exists');
    ok((await card.locator('.ap-delete-product').count()) === 1, 'product card exposes delete button');

    await card.locator('details.ap-details summary').click();
    const variantsInput = card.locator(`input[id="variants-${TARGET_ID}"]`);
    ok((await variantsInput.count()) === 1, 'multi-colour variants input exists in admin editor');
    if ((await variantsInput.count()) === 1) {
      const rawVariants = await variantsInput.inputValue();
      const listed = rawVariants
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean);
      ok(
        listed.join('|') === originalVariants.map((v) => v.toLowerCase()).join('|'),
        'admin editor lists all single-zip colour hexes',
        rawVariants,
      );
    }
    const imagesInput = card.locator(`textarea[id="images-${TARGET_ID}"]`);
    ok((await imagesInput.count()) === 1, 'full image gallery editor exists');
    if ((await imagesInput.count()) === 1) {
      const listedImages = (await imagesInput.inputValue())
        .split('\n')
        .map((v) => v.trim())
        .filter(Boolean);
      ok(
        listedImages.join('|') === originalImages.join('|'),
        'admin editor lists all product gallery photos',
        listedImages.join('|'),
      );
    }

    const [productsDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.click('.ap-export-products'),
    ]);
    const productsCsvPath = await productsDownload.path();
    const productsCsv = productsCsvPath ? fs.readFileSync(productsCsvPath, 'utf8') : '';
    ok(
      productsDownload.suggestedFilename().startsWith('snake-products-') &&
        productsCsv.includes('Name') &&
        productsCsv.includes('Single-Zip Hoodie'),
      'products CSV export downloads product catalog',
    );
    await page.screenshot({ path: 'tools/shots/admin-desktop.png', fullPage: false });

    if (MUTATE) {
      /* ---------------- quick price edit + restore ---------------- */
      const testPrice = originalPrice === 1234 ? 1235 : 1234;
      const priceInput = card.locator(`input[id="price-${TARGET_ID}"]`);
      await priceInput.fill(String(testPrice));
      const responsePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card.getByRole('button', { name: 'حفظ السعر' }).click();
      const response = await responsePromise;
      ok(response.ok(), 'quick price PATCH succeeds');
      await page.waitForTimeout(250);

      await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
      const shopText = (await page.locator('body').innerText()) || '';
      ok(shopText.includes(money(testPrice)), 'new price appears on shop immediately', money(testPrice));
      await page.goto(`${BASE}/product/${target.slug}`, { waitUntil: 'networkidle' });
      const pdpText = (await page.locator('.pdp-price').innerText()) || '';
      ok(pdpText.includes(money(testPrice)), 'new price appears on PDP immediately', pdpText);

      await openAdmin(page, adminPassword, /المنتجات/);
      const card2 = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
      await card2.locator(`input[id="price-${TARGET_ID}"]`).fill(String(originalPrice));
      const restorePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card2.getByRole('button', { name: 'حفظ السعر' }).click();
      const restoreRes = await restorePromise;
      ok(restoreRes.ok(), 'restoring original price succeeds');
      await page.waitForTimeout(250);

      await page.goto(`${BASE}/shop`, { waitUntil: 'networkidle' });
      const restoredShop = (await page.locator('body').innerText()) || '';
      ok(
        originalPrice > 0
          ? restoredShop.includes(money(originalPrice))
          : restoredShop.includes('السعر قريبًا'),
        'restored price state appears on shop immediately',
      );

      /* ---------------- full editor preserves variants + gallery ---------------- */
      await openAdmin(page, adminPassword, /المنتجات/);
      const card3 = page.locator(`.ap-card[data-product-id="${TARGET_ID}"]`);
      await card3.locator('details.ap-details summary').click();
      const fullSavePromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'PATCH',
      );
      await card3.getByRole('button', { name: 'حفظ كل التعديلات' }).click();
      const fullSaveRes = await fullSavePromise;
      const fullSaveBody = await fullSaveRes.json().catch(() => ({}));
      ok(
        fullSaveRes.ok() &&
          Array.isArray(fullSaveBody.product?.variants) &&
          fullSaveBody.product.variants.length === 3,
        'saving full editor preserves three colour variants',
        JSON.stringify(fullSaveBody.product?.variants),
      );
      const afterSave = await prisma.product.findUnique({ where: { id: TARGET_ID } });
      const afterImages = afterSave ? (JSON.parse(afterSave.images) as string[]) : [];
      const afterVariants = afterSave ? (JSON.parse(afterSave.variants) as string[]) : [];
      ok(
        afterImages.length === 3 && afterImages.join('|') === originalImages.join('|'),
        'saving full editor preserves all three colour photos',
        afterImages.join('|'),
      );
      ok(
        afterVariants.length === 3 &&
          afterVariants.map((v) => v.toLowerCase()).join('|') ===
            originalVariants.map((v) => v.toLowerCase()).join('|'),
        'saving full editor preserves the colour list',
        afterVariants.join('|'),
      );

      /* ---------------- create + delete product through UI ---------------- */
      await page.click('.ap-add-product');
      await page.waitForSelector('.ap-product-create');
      await page.fill('#new-name', `Admin Test Piece ${stamp}`);
      await page.fill('#new-slug', tempProductSlug);
      await page.fill('#new-nameAr', 'قطعة اختبار');
      await page.fill('#new-images', '/img/shed/black.webp');
      await page.fill('#new-price', '0');
      const createPromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'POST',
      );
      await page.click('.ap-create-submit');
      const createRes = await createPromise;
      const createBody = await createRes.json().catch(() => ({}));
      tempProductId = createBody.product?.id || tempProductSlug;
      ok(
        createRes.ok() && createBody.ok && createBody.product?.slug === tempProductSlug,
        'product create POST succeeds and returns the new product',
        JSON.stringify(createBody).slice(0, 160),
      );
      await page.waitForSelector('.ap-product-create', { state: 'detached' });
      await page.waitForSelector(`.ap-card[data-product-id="${tempProductSlug}"]`);
      ok(
        (await page.locator('.ap-card').count()) === 5,
        'new product appears immediately in the admin product list',
      );
      ok(
        (await prisma.product.findUnique({ where: { id: tempProductSlug } })) !== null,
        'new product is saved in the database',
      );
      const tempCard = page.locator(`.ap-card[data-product-id="${tempProductSlug}"]`);
      await tempCard.locator('.ap-delete-product').click();
      await page.waitForSelector('.ap-confirm');
      const deleteProductPromise = page.waitForResponse(
        (r) => r.url().includes('/api/admin/products') && r.request().method() === 'DELETE',
      );
      await page.click('.ap-confirm-danger');
      const deleteProductRes = await deleteProductPromise;
      ok(deleteProductRes.ok(), 'product delete DELETE succeeds');
      await page.waitForSelector(`.ap-card[data-product-id="${tempProductSlug}"]`, { state: 'detached' });
      ok(
        (await page.locator('.ap-card').count()) === 4,
        'deleted product disappears from the active list',
      );
      tempProductId = null;
      ok(
        (await prisma.product.findUnique({ where: { id: tempProductSlug } })) === null,
        'unreferenced product is removed from the database',
      );

      /* ---------------- order CRM payment + delete restores stock ---------------- */
      const orderProduct = await prisma.product.findUnique({
        where: { id: 'shed-zip' },
        include: { sizes: true },
      });
      const orderSize = orderProduct?.sizes
        .slice()
        .sort((a, b) => b.stock - a.stock)
        .find((s) => s.stock > 0);
      if (!orderProduct || orderProduct.price <= 0 || !orderSize) {
        ok(false, 'could not prepare CRM test order: shed-zip needs price and stock');
      } else {
        const phone = `010${String(Date.now()).slice(-8)}`;
        const created = await context.request.post(`${BASE}/api/orders`, {
          data: {
            customerName: `عميل اختبار ${stamp}`,
            phone,
            city: 'القاهرة',
            address: '١٢ شارع الاختبار، الدقي، الدور الثالث',
            paymentMethod: 'INSTAPAY',
            items: [{ productId: 'shed-zip', size: orderSize.size, color: '#5C1A24', qty: 1 }],
          },
        });
        const createdBody = await created.json().catch(() => ({}));
        tempOrderId = createdBody.orderId || null;
        tempOrderStock = { productId: 'shed-zip', size: orderSize.size, qty: 1 };
        ok(
          created.ok() && createdBody.ok && !!createdBody.orderId,
          'temporary CRM order created through the real checkout API',
          JSON.stringify(createdBody).slice(0, 140),
        );
        const stockAfterOrder = await prisma.sizeStock.findUnique({
          where: { productId_size: { productId: 'shed-zip', size: orderSize.size } },
        });
        ok(
          stockAfterOrder?.stock === orderSize.stock - 1,
          'creating the test order decrements stock',
          `${orderSize.stock} -> ${stockAfterOrder?.stock}`,
        );

        await openAdmin(page, adminPassword, /الطلبات/);
        await page.waitForSelector('.ap-orders');
        await page.fill('#ap-order-search', String(createdBody.number || ''));
        await page.waitForTimeout(150);
        ok(
          (await page.locator('.ap-order-row').count()) === 1,
          'created CRM order is searchable in the orders tab',
          String(createdBody.number || ''),
        );
        await page.locator('.ap-order-open').first().click();
        await page.waitForSelector('.ap-order-modal');
        const crmModal = (await page.locator('.ap-order-modal').innerText()) || '';
        ok(
          crmModal.includes(String(createdBody.number || '')) &&
            crmModal.includes(`عميل اختبار ${stamp}`),
          'order detail modal shows the created customer and order number',
        );
        const payPromise = page.waitForResponse(
          (r) => r.url().includes('/api/admin/orders') && r.request().method() === 'PATCH',
        );
        await page.click('.ap-order-payment-btn');
        const payRes = await payPromise;
        ok(payRes.ok(), 'confirming InstaPay payment in the CRM succeeds');
        await page.waitForTimeout(200);
        const confirmedModal = (await page.locator('.ap-order-modal').innerText()) || '';
        ok(confirmedModal.includes('مدفوع'), 'order modal reflects confirmed payment status');

        await page.click('.ap-order-delete');
        await page.waitForSelector('.ap-confirm');
        const deleteOrderPromise = page.waitForResponse(
          (r) => r.url().includes('/api/admin/orders') && r.request().method() === 'DELETE',
        );
        await page.click('.ap-confirm-danger');
        const deleteOrderRes = await deleteOrderPromise;
        ok(deleteOrderRes.ok(), 'order delete DELETE succeeds from the CRM modal');
        await page.waitForSelector('.ap-order-modal', { state: 'detached' });
        await page.waitForTimeout(200);
        ok(
          (await prisma.order.findUnique({ where: { id: tempOrderId! } })) === null,
          'deleted order is removed from the database',
        );
        const stockRestored = await prisma.sizeStock.findUnique({
          where: { productId_size: { productId: 'shed-zip', size: orderSize.size } },
        });
        ok(
          stockRestored?.stock === orderSize.stock,
          'deleting the order restores the product stock',
          `${stockAfterOrder?.stock} -> ${stockRestored?.stock}`,
        );
        tempOrderId = null;
        tempOrderStock = null;
      }
    }

    ok(errors.length === 0, 'no console/page errors in admin flow', errors.slice(0, 4).join(' | '));
  } finally {
    if (MUTATE) {
      if (tempOrderId) {
        const order = await prisma.order.findUnique({ where: { id: tempOrderId }, include: { items: true } });
        if (order) {
          await prisma.$transaction(async (tx) => {
            for (const item of order.items) {
              await tx.sizeStock.updateMany({
                where: { productId: item.productId, size: item.size },
                data: { stock: { increment: item.qty } },
              });
            }
            await tx.order.delete({ where: { id: order.id } });
          });
        }
      } else if (tempOrderStock) {
        const order = await prisma.order.findFirst({
          where: {
            items: { some: { productId: tempOrderStock.productId, size: tempOrderStock.size } },
            customerName: { contains: stamp },
          },
          include: { items: true },
        });
        if (order) {
          await prisma.$transaction(async (tx) => {
            for (const item of order.items) {
              await tx.sizeStock.updateMany({
                where: { productId: item.productId, size: item.size },
                data: { stock: { increment: item.qty } },
              });
            }
            await tx.order.delete({ where: { id: order.id } });
          });
        }
      }
      if (tempProductId) {
        await prisma.product.deleteMany({ where: { id: tempProductId, items: { none: {} } } }).catch(() => undefined);
      }
      const current = await prisma.product.findUnique({
        where: { id: TARGET_ID },
        include: { sizes: true },
      });
      if (current) {
        const restore: Record<string, string | number | boolean | null> = {};
        for (const [key, value] of Object.entries(originalSnapshot)) {
          if (current[key as keyof typeof current] !== value) {
            restore[key] = value;
          }
        }
        if (Object.keys(restore).length > 0) {
          await prisma.product.update({ where: { id: TARGET_ID }, data: restore });
        }
        const nowSizes = current.sizes.map((s) => `${s.size}:${s.stock}`).sort().join(',');
        if (nowSizes !== originalSizes) {
          console.error('WARNING: sizes changed during admin test:', originalSizes, '->', nowSizes);
        }
      }
    }
    await browser?.close();
    await prisma.$disconnect();
  }

  console.log(results.join('\n'));
  console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (e) => {
  console.error(results.join('\n'));
  console.error(e);
  await prisma.$disconnect().catch(() => undefined);
  process.exit(1);
});
