# Storefront Card Hints + Comprehensive Admin CRM — Design

## Intent

- Add a clickable colour hint under every product card on the home page and shop page, opening the product page to see available colours. Multi-colour products read «فيه ألوان تانية — دوس هنا»; single-colour products read «شوف التفاصيل والألوان — دوس هنا».
- Remove the temporary Arabic marketing note from the home hero; the owner will write their own copy later.
- Replace the limited product-editing admin with a comprehensive dashboard: overview KPIs, full product management (create, edit, delete/hide), orders CRM (search, filters, details, status, payment, delete with stock restore, CSV export), customers derived from orders, and newsletter list/export.

## Constraints

- Keep existing prices, stock, orders, newsletter data and the four active storefront products intact.
- All admin APIs remain cookie-authenticated; all edits save directly to the shared Neon database and appear live without redeploy.
- Admin remains light monochrome, responsive, and free of horizontal overflow on mobile.
- Deleting a product referenced by historical orders archives/hides it instead of breaking order history.

## Main Decisions

- Admin tabs: Overview, Orders, Products, Customers, Newsletter. Overview is the landing tab.
- Client-side CSV export for current filtered data, UTF-8 BOM for Excel Arabic.
- Orders and customers are derived from existing Order/OrderItem rows; no destructive schema change.
- Product creation generates a unique slug/id; editing supports full image galleries and multiple colour variants.
