# Chocolate Zip Set — Design (short)

**Intent:** Make a GLB of the two-piece outfit in the reference photo the user supplied on 2026-12-09: a fitted dark-chocolate zip top with a stand collar and long sleeves, worn with floor-length wide-leg trousers. There is no existing draft on the device — FashionCraft (`recent_projects: []`, no saved project found) is the tool, used instead of 3ds Max. The GLB is a garment/product asset (no body), in the same spirit as the existing `public/models/viper.glb` ghost-garment export.

## Approach chosen: A — FashionCraft headless MCP

- Use the installed FashionCraft 0.2.7 CLI as an MCP server (`fashioncraft-cli mcp --headless --documents <dir>`). Verified 2026-12-09: `initialize` + `tools/call scene_summary` return an empty project on the 175 cm mannequin. The GUI window the user has open is left untouched; all work happens headless.
- Build the set as two `garment_spec` calls in `mode: add` (top first, simulate so it drapes, then trousers over it), then add the photo's details, re-simulate, compare a front screenshot against the reference, and correct at most 2–3 things per garment before exporting — per the tool's own instructions.
- Save with `save_project` and export with `export_garment format: glb` (both write to `Documents/FashionCraft`, the app's default). Acceptance needs a screenshot that reads as the photo outfit plus a GLB that parses and contains only garment meshes.

Rejected: **B** procedural Python mesh GLB (deterministic silhouette, but no real pattern/simulation and a fake CG look); **C** driving the GUI window (slower, GUI `agents_allowed` is currently false, no advantage over headless).

## The outfit, from the photo

- **Top:** fitted, cropped to the waist; stand collar (mock neck) reaching the jaw; full-length centre-front zip, sewn shut; long set-in sleeves ending plain at the wrist; darted bodice; plain hem just meeting the trouser waistband with a small gap. No hood — this is not the VIPER hoodie.
- **Trousers:** same fabric/colour; high waist with a waistband; drawstring tie hanging at centre front; two knife pleats per front leg falling from the waist; very wide palazzo legs to the floor, pooling slightly; no visible pockets in the photo.
- **Colour/fabric:** dark chocolate brown (start near RGB 62, 38, 33 and tune against the screenshot), jersey/stretch knit.

## Builder's calls (included so they can be corrected on review)

- Avatar `woman-tall`, pose `Rest` (neutral product pose, not the photo's hand-to-head pose).
- Top spec: `kind: jacket, silhouette: fitted, length: waist, straps: long_sleeves, sleeve_style: set_in, collar: stand, front_opening: zip, cuffs: none, hem_band: none, bodice: darts`.
- Trousers spec: `kind: trousers, length: floor, hem_band: waistband, pockets: none`, same colour/fabric; widen the legs afterwards with `move_points`/`style_line` if the draft comes out straight-legged.
- Pleats via `add_pleats` on each trouser front at the waist; zipper verified in the screenshot and added with `add_trim kind: zipper` only if `front_opening: zip` did not draw it; drawstring via a short `add_trim kind: piping` run at the waistband front plus hanging ends, technique settled once the trouser pieces exist.
- Deliverables: `Documents/FashionCraft/chocolate-zip-set.glb` and `chocolate-zip-set.json` (reopenable project), a verification screenshot, and a copy of the GLB at `public/models/chocolate-zip-set.glb` in this repo. GLB verified by parsing its JSON chunk and reporting meshes/materials/triangle count/size, confirming no avatar mesh is exported.

## Non-goals

No woman/body, hair, sunglasses or shoes in the GLB; no white undershirt peeking under the zip; no size grading; no wiring into the Snake site/product pages; no photoreal render required (the 3D-view screenshot is the comparison evidence).
