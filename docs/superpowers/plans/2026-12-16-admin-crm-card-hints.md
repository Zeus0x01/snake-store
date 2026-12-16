# Storefront Card Hints + Comprehensive Admin CRM Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add product-card colour hints, remove the hero Arabic note, and ship a comprehensive admin dashboard with product CRUD, orders CRM, customers, newsletter, delete actions and CSV exports.

**Architecture:** Reuse existing Next.js App Router server components and admin cookie auth. Extend admin data types, add delete/create admin API handlers, and split the admin UI into focused client components fed by a single server page query.

**Tech Stack:** Next.js 15, React 19, TypeScript, Prisma/PostgreSQL, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-16-admin-crm-card-hints-design.md`

## Global Constraints

- Active storefront catalog remains four products, prices and stock unchanged.
- Admin edits remain immediate (no redeploy).
- Keep UI light monochrome and responsive at 390px.

## Review Focus

- Deleting an order must restore stock for every item, including legacy product IDs.
- Deleting a product with historical order items must hide, not fail or break orders.
- CSV exports must preserve Arabic text and escape commas/quotes/newlines.
- Filters/search in orders and customers must compose correctly and not crash on empty results.
- Admin still must not overflow horizontally on mobile.

---

### Task 1: Storefront colour hints and hero note removal

**Files:**
- Modify: `src/components/Home.tsx`, `src/components/ShopList.tsx`, `src/app/home.css`, `src/app/shop.css`
- Test: `tools/home-test.ts`

- [ ] Add `.home-piece-color-hint` / `.shop-piece-color-hint` links to each product card with the agreed Arabic copy and product URL.
- [ ] Remove the `.home-hero-note` markup from the home hero.
- [ ] Add Playwright assertions for hints on home/shop and hero note removal.
- [ ] Verify via `home-test.ts`.

### Task 2: Admin data model and APIs

**Files:**
- Modify: `src/lib/admin-types.ts`, `src/app/admin/page.tsx`, `src/app/api/admin/products/route.ts`, `src/app/api/admin/orders/route.ts`
- Create: `src/lib/admin-labels.ts`, `src/lib/csv.ts`

- [ ] Extend `AdminProduct` with `images: string[]`; add `AdminOrder`, `AdminOrderItem`, `AdminSubscriber` types.
- [ ] Add POST create and DELETE (hard delete or archive when order items exist) to admin products API; support `images` array in PATCH.
- [ ] Add DELETE order API that restores stock for all items in a transaction.
- [ ] Query all products/orders/subscribers in admin page with full order fields.

### Task 3: Admin UI components

**Files:**
- Create: `src/components/AdminOverview.tsx`, `src/components/AdminOrders.tsx`, `src/components/AdminProducts.tsx`, `src/components/AdminProductCreate.tsx`, `src/components/AdminCustomers.tsx`, `src/components/AdminNewsletter.tsx`, `src/components/ConfirmDialog.tsx`
- Modify: `src/components/AdminPanel.tsx`, `src/components/AdminProductCard.tsx`

- [ ] Build overview KPIs, recent orders, top sellers and low-stock panels.
- [ ] Build orders CRM with search, status/payment filters, sort, detail modal, status/payment controls, delete confirmation and CSV export.
- [ ] Build products tab with active/hidden/all filters, add-product modal, edit-card delete button, multi-image gallery editing and CSV export.
- [ ] Build customers tab (grouped by phone) and newsletter tab with search/export.
- [ ] Add admin CSS for new layouts, modals, toolbar and mobile responsiveness.

### Task 4: Tests, build and release verification

**Files:**
- Modify: `tools/admin-test.ts`, `tools/e2e.ts`

- [ ] Update e2e admin checks to open products tab and assert responsive dashboard.
- [ ] Extend admin tests for dashboard/tabs/CRM/export/delete; mutation test product creation/deletion and order delete stock restore.
- [ ] Run `npx tsc --noEmit`, `npm run build`, full local suite and inspect screenshots.
- [ ] Verify production DB unchanged, commit, push and deploy to Vercel.
