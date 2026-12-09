# Detail Lens Home — Design (short)

**Intent:** Replace the GLB home feed with a photo-first feed that shows real product detail cheaply. The real product is not ready yet, so the featured VIPER hoodie uses a real stock mockup set (Pexels, free license) until real product photos exist.

**Approach (chosen):** Direction 1 — Detail Lens.
- Home feed returns to per-product photos (full-screen slides, existing scroll/bar/progress/end-card behavior preserved).
- Each slide media has a FRONT/BACK/DETAIL view switcher (product images) and three lens hotspots (collar, fabric, cuff/hem). Tapping a hotspot opens a zoom sheet (background-size 230% focused at the hotspot) with a caption tied to real seed data (sub/care).
- Slow Ken Burns drift on the main photo; disabled under reduced motion.
- `/lab` keeps the GLB for comparison; the home no longer loads it.

**Palette «طين ونيل»:** void `#14100B`, bone `#EFE6D0`, accent clay `#C75B27`, steel `#9A8F7A` (CSS variables `--void/--bone/--verm/--steel` keep their names, values change).

**Assets:** `public/img/mock/front.jpg` (Pexels 10877546), `back.jpg` (8217415), `detail.jpg` (7301629). VIPER seed images point to these; swapping in real product photos later is a seed-only change.

**Non-goals:** no new photoshoots, no AI try-on, no per-product 3D. Other products keep their current images with the same lens treatment.
