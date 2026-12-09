# VIPER 3D Lab — Design

Date: 2026-12-09
Status: draft for approval
Scope: phase 1 only (comparison lab). Home integration is phase 2, after the user approves the comparison.

## Intent and why

The store's home currently presents products as editorial photos and a frame-based spin. We want to test whether a real, full-screen 3D garment raises perceived quality without hurting speed or usability.

Phase 1 is a private `/lab` page that puts a real-time 3D hoodie sample next to the current VIPER photo. The user compares them and decides whether the 3D direction is good enough to carry into the full-screen home feed. The current home, shop, PDP, cart, and checkout stay untouched.

The client supplied `GLTF.zip` (346 MB) at the project root: a CLO3D export of a hoodie (rib 200GSM + fleece 260GSM + drawcord), with two copies of a ~700 MB glTF, two 8192² embedded textures, 430k triangles, a trim hierarchy, and a skeleton whose meshes are not skinned. There is no avatar/body mesh, only the garment, which suits a ghost-mannequin presentation.

The supplied base-color atlas is a **blue sample fabric** (average RGB ≈ 30,46,63, with gold drawcord tips), not VIPER's black. Phase 1 therefore compares 3D presentation quality, not final product identity: the lab labels it as a CLO sample and offers an optional "VIPER black" material tint. Exact VIPER color/graphics require a VIPER-specific model or texture work, which is out of phase 1.

## Goals

- Ship `/lab` with a real GLB (not a sprite or fake 3D) and the current VIPER photo side by side.
- Label the supplied blue CLO hoodie as a sample, not as the final VIPER design; offer a black tint for a fairer mood comparison.
- Keep the brand language: black / bone / vermilion `#FF2E12`, editorial type, no purple, no glassmorphism.
- Make the asset shippable: optimized GLB target 3–8 MB, 2K textures, ≤ 150k triangles if the silhouette survives.
- Keep the page usable on a 390 px phone: no horizontal overflow, ≥ 30 fps target, no long blank state.
- Build a foundation that can be reused by the home feed later: one canvas, one model at a time, photo fallback, load progress.
- Do not touch the existing home or commerce flows in this phase.

## Non-goals

- Replacing the home feed now.
- 3D for the other five products.
- AR, a product configurator, cloth simulation, skeletal animation, or morph targets.
- Adding cart/checkout actions to `/lab`.
- New brand sections, new navigation, or a redesign of the shop.

## Anti-goals

- Shipping a 700 MB or 100 MB page.
- A plastic-looking model, broken trims, or a model facing away.
- An unexplained blue-vs-black mismatch; the sample label and tint toggle must make it explicit.
- A WebGL-only page that fails silently on unsupported devices.
- Changing the home before the user approves the comparison.
- Reusing the raw CLO skeleton/lights/cameras as-is.

## Constraints

- Stack: Next.js 15.5.29, React 19.2.9, TypeScript, Prisma/SQLite. No git repo.
- Raw source: `GLTF.zip` in the project root. Two copies (`Single Object` / `Multiple Objects`) of `DG100024.gltf`.
- VIPER photo: `/img/viper-hero.webp`.
- Model meshes: `Cloth` + `Trim` nodes; materials use embedded baseColor + normal textures. Confirm at build time that primitives have no `JOINTS_0`/`WEIGHTS_0` before removing the skeleton.
- Source base-color is a blue fabric atlas with gold drawcord tips, not VIPER black. The lab must not present the sample as the final VIPER colorway.
- Brand palette and type come from the existing prototype; the lab must look like the same store.
- Mobile breakpoint baseline: 390 × 844.

## Approaches considered

A. **React Three Fiber + drei** — persistent canvas, declarative scene, easy Suspense/fallback, camera and controls via drei. Extra dependencies, but the best fit for a bespoke motion-heavy feed later.
B. **`<model-viewer>`** — fastest to ship, built-in drag/AR/loading/poster. Too limited for the custom crossfade, persistent UI, and scroll-coupled motion the feed needs.
C. **Vanilla Three.js controller** — maximum control and no React layer, like the current `prototype.ts`. More manual lifecycle/resize/disposal work and a weaker bridge to React state.

**Picked: A.** It gives the control of C with much less glue, and it can be reused directly when the feed replaces the home. B remains a quick fallback only if the R3F scene fails to hit the performance budget.

## Asset pipeline

1. Extract only `GLTF/GLTF Single Object/DG100024.gltf` to a scratch folder (`assets/source/viper/` or the temp dir). Never copy the 700 MB source or the zip into `public/`.
2. Inspect with glTF tooling. Verify: one scene, 5 materials, 2 textures, no external URIs, no skinning attributes, and all garment parts (`Cloth`, all `Trim` nodes) are present.
3. Remove non-render nodes that are not needed: lights, cameras, skeleton/bones if unskinned. Keep the mesh hierarchy that carries transforms.
4. Resize textures to 2048 px, convert baseColor to WebP (quality ~80), keep the normal map linear, and drop unused texture slots. Keep baseColor in sRGB and normal in linear.
5. Center and normalize the garment: compute the world bounding box, move it to the origin, scale it to a fixed height (~2.6 scene units), and orient the front toward the camera. Determine the front visually; CLO exports often need a Y rotation.
6. Simplify to roughly 100k–150k triangles if seams and trims survive; otherwise keep up to 250k. Compress with meshopt (`EXT_meshopt_compression`) and verify three.js decodes it.
7. Output `public/models/viper.glb`, then write a small report: bytes, triangle count, texture dimensions, material count, mesh names.
8. Keep the pipeline repeatable: add `tools/prepare-model.mjs` (or documented CLI commands) that takes the source path and writes the GLB + report. Raw source stays out of `public/` and out of the Next build.
9. Target budget: GLB ≤ 8 MB, ideally 3–6 MB. If meshopt causes decoder friction, fall back to quantized attributes (`KHR_mesh_quantization`) without Draco external files.

The exact glTF Transform flags and simplification ratio are builder calls, checked against the visual result and the size/triangle budget.

## Lab page

Route: `/lab` (server component). The 3D client is loaded with `next/dynamic` and `ssr: false` so WebGL never runs on the server.

### Layout

- Desktop (≥ 900 px): split view, 50/50. Left: 3D panel. Right: current VIPER photo (`/img/viper-hero.webp`) with the same product labels used on the home slide. A thin vertical divider with "3D / الصورة".
- Mobile (< 900 px): a two-option segmented control, "3D" and "الصورة". One panel visible at a time; default 3D. The control sticks above the panel.
- Header: a small breadcrumb/back link to `/`, the title VIPER, and a "مقارنة داخلية" tag.
- Footer/meta strip: product name, price, "روح لصفحة VIPER" link. Collapsible "تفاصيل" reveals model bytes, triangles, texture size, FPS, and load time. No add-to-cart on this page.
- Use existing display/body fonts and colors. No new visual system.

### Controls and behavior

- Drag to rotate; wheel/pinch to zoom; reset button.
- Auto-rotate is on by default (slow), pauses while dragging and resumes after ~2 s. A toggle stops it. `prefers-reduced-motion` disables auto-rotate and float.
- Subtle idle float and tilt. No scroll hijacking on `/lab`.
- Loading: a progress indicator driven by `useProgress`, then the canvas. A static poster/photo is visible underneath while loading so the panel is never blank.
- Fallback: if WebGL is unavailable, the GLB fails, or the error boundary trips, show the VIPER photo plus a short Arabic note. The photo panel remains fully usable.

### Scene

- Camera: perspective, ~35° fov, fitted from the model bounds (not a hardcoded z), so portrait and landscape both frame the whole garment.
- Lighting: neutral studio with a key, a soft fill, and a restrained vermilion rim. No external HDR downloads. Background matches the bone tone of the photo panel so the comparison is fair.
- Shadow: a soft contact shadow or a simple shadow plane; keep it subtle and cheap.
- Materials: preserve the CLO fabric baseColor/normal by default. Add a visible toggle "لون المصدر / أسود VIPER" that multiplies the material color toward near-black; do not rewrite the texture atlas in phase 1. The toggle is a mood comparison, not a claim that the sample is the final VIPER colorway.
- Renderer: `dpr={[1, 1.75]}`, `powerPreference: 'high-performance'`, antialias on desktop. On mobile, prefer stable frame time over maximum sharpness.
- Dispose geometry/textures on unmount; the lab is not a long-lived canvas yet.

## Comparison criteria

The lab is successful when, on a phone and on desktop:

- the hoodie silhouette, hood, drawcord, rib, and seams read clearly;
- the fabric does not look like flat plastic;
- the garment is centered, facing the camera, and not clipped;
- first meaningful render is acceptable on a normal connection (target ≤ 3 s after the page shell, with the GLB ≤ 8 MB);
- interaction is smooth enough to judge (≥ 30 fps on the test phone, 60 fps desktop target);
- the photo fallback is always one tap away.

The user approves or rejects the direction from this page. Phase 2 (feed integration) is a separate step after that approval.

## Files and dependencies

New:

- `src/app/lab/page.tsx`
- `src/app/lab/lab.css`
- `src/components/lab/ViperLab.tsx` (client shell, toggle, meta, fallback)
- `src/components/lab/ViperScene.tsx` (R3F canvas/scene)
- `public/models/viper.glb`
- `public/models/viper-report.json` (or console output)
- `tools/prepare-model.mjs` (source → optimized GLB)
- `tools/lab-test.ts` or Playwright check for `/lab`

Dependencies to add: `three`, `@react-three/fiber`, `@react-three/drei`, and `@types/three` if needed. glTF Transform can run via `npx` and need not be a runtime dependency; if the repeatable script imports it, add it as a dev dependency.

Untouched in this phase: `src/app/page.tsx`, `src/scripts/prototype.ts`, `src/components/Prototype.tsx`, shop/PDP/cart/checkout, Prisma schema, seed.

## Testing

- `npx tsc --noEmit`.
- `npm run build` must not include the raw source and must not fail on the client-only canvas.
- Playwright at 390 × 844 and 1440 × 900:
  - `/lab` returns 200, GLB returns 200, no console errors, no horizontal overflow;
  - canvas is visible and the photo panel/toggle works;
  - model-ready flag appears within the budget;
  - screenshots for the comparison.
- Fallback test: abort `/models/viper.glb`; the page still shows the photo and the fallback note, no unhandled error.
- Existing `tools/e2e.ts` still passes, proving home/shop were not disturbed.

## Builder calls (not user decisions)

- Exact front-axis rotation, framing, and camera fit.
- Whether the skeleton can be dropped (verify no skinning; if skinned, keep it).
- Simplification ratio and meshopt vs quantization.
- Whether to hide the meta strip behind details by default on mobile.
- Whether to keep `/lab` after phase 2 (recommended: keep as an internal route).

## Open questions for the user

None blocking phase 1. Phase 2 scope is intentionally deferred until the comparison is seen.

## Out of scope, parked

- Full-screen feed replacement (phase 2): outgoing/incoming slide motion, persistent buy bar, icon rail, progress dashes, gestures, end card, haptics/sound.
- Models for the other products.
- Replacing the NIGHT SHIFT frame spin with 3D.
