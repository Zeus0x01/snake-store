# Chocolate Zip Set Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a web-ready GLB of the reference photo's two-piece outfit — fitted cropped zip top with stand collar plus extremely wide-leg palazzo trousers, both deep dark chocolate brown stretch-knit jersey — built and simulated in FashionCraft, with a reopenable FashionCraft project saved beside it.

**Architecture:** Drive the installed FashionCraft 0.2.7 headless MCP server (`fashioncraft-cli.exe mcp --headless`) from a small Python stdio client kept in `tools/`. Draft the top with `garment_spec` (jacket), simulate/check/screenshot it, draft the trousers over it with a second `garment_spec` call, add pleats/drawstring/zipper details, widen the trouser legs if the draft is not palazzo enough, unify colour/fabric, then `save_project` + `export_garment glb` and verify the binary with a GLB parser. The user's open GUI window is never touched.

**Tech Stack:** FashionCraft 0.2.7 (`fashioncraft-cli.exe`, MCP over stdio), Python 3 stdlib (MCP client + GLB verifier), existing `tools/check-model.mjs` conventions.

**Spec:** `docs/superpowers/specs/2026-12-09-chocolate-zip-set-design.md`, plus the user's detailed garment specification of 2026-12-09 (quoted in Global Constraints).

## Global Constraints

- Garments only in the final GLB: "Do not include a human body, mannequin, head, hands, legs, shoes, or any accessories in the final GLB export."
- Colour: deep dark chocolate brown, starting RGB (62, 38, 33); both garments identical colour and material — premium soft stretch-knit jersey, matte, soft dense surface, subtle texture, soft highlights not gloss.
- Top: slim/fitted body-hugging silhouette; cropped waist length ending just around the natural waistline; full-length front zipper centred, from bottom hem to top of the collar, clearly visible and integrated; structured stand-up collar, slightly raised; long slim set-in sleeves with clean shoulder seams; plain sleeve cuffs without ribbing; straight clean bottom hem without a separate waistband; subtle waist/bust shaping; no logos/graphics.
- Trousers: extremely wide-leg palazzo (must not come out straight-leg or merely relaxed); high-rise fitted waist; wide elasticated waistband; functional-looking front drawstring with two hanging ends; two subtle front pleats on each leg originating from the waistband; full length to the floor with a slight natural break; generous volume, natural vertical drape; clean hems without cuffs or elastic; no cargo pockets or decorative details.
- Construction/quality: accurate proportions, natural cloth simulation under gravity, clean topology with no intersecting garment surfaces, realistic thickness, clearly defined seams/collar/zipper/waistband/pleats, front and back both properly constructed, no exaggerated wrinkles or floating fabric; preserve the fitted-top/loose-trousers contrast.
- Export: GLB (.glb); top and trousers as separate garment meshes; shared material where appropriate; no avatar geometry; optimized for real-time web rendering; correct scale and orientation; suitable for interactive 360° product viewing.
- Reference priority: (1) exact dark chocolate colour, (2) fitted cropped zip silhouette, (3) extremely wide palazzo, (4) top-length/trouser-waist relationship, (5) natural drape and proportions. Do not redesign or add decorative elements.
- No git repository in this workspace: omit commit steps; each task ends with a verification checkpoint (same convention as the VIPER plans).

## Review Focus

- **Avatar leaks into the GLB:** `export_garment` might include the mannequin; the verifier must fail if any mesh name/bounds indicate a body and the garment-only screenshot/bounds check must catch it (Task 5).
- **Trousers draft too narrow:** the `trousers` base may be straight-legged; the palazzo requirement fails silently if nobody measures leg width — compare hem width against the reference screenshot and widen before export (Task 3).
- **Colour/fabric drift between garments:** adding the trousers with `mode: add` or later trims can create a second fabric; both pieces must end on one jersey fabric at RGB (62, 38, 33) — verified by forcing `set_color`/`set_fabric` on all pieces and checking material count (Task 4).
- **Open seams / strain / cloth inside body after edits:** widening legs and adding pleats (especially `mode: add` over the draped top) can open seams; `check_garment` after every simulate is the gate, `ok: true` required before export (Tasks 2–4).
- **Web budget and scale:** an unchecked export can be multi-MB, high-triangle, externally-referenced, or in centimetres instead of metres; Task 5 enforces size/triangle/URI/bounds limits before the file is copied into `public/models/`.

---

### Task 1: Headless MCP client harness

**Files:**
- Create: `tools/fashioncraft_client.py`
- Test: run the client against `scene_summary` on an empty headless project

**Interfaces:**
- Consumes: `C:\Users\user\AppData\Local\Programs\FashionCraft\fashioncraft-cli.exe mcp --headless --documents <dir>`
- Produces: `FashionCraftClient` with `call(name: str, arguments: dict) -> str` (returns the tool's text content, raises on `isError`), `close()`; documents dir defaults to `Documents/FashionCraft`.

- [ ] **Step 1: Write the client**

Pure-stdlib subprocess client: spawn `fashioncraft-cli.exe mcp --headless --documents <dir>`, send newline-delimited JSON-RPC `initialize` (protocolVersion `2024-11-05`), `notifications/initialized`, then `tools/call` per request matching on `id`; buffer stdout lines until the matching id arrives (notifications may interleave). No FashionCraft GUI process is started or attached.

- [ ] **Step 2: Smoke test**

Run: `python -c` snippet importing the client, calling `scene_summary {full: true}`.
Expected: JSON text with `"pieces": []`, `"garment_name": "Untitled"`, `"headless": true`, no stderr. (This exact handshake was verified manually on 2026-12-09 before the plan was written.)

- [ ] **Step 3: Checkpoint**

Client import + smoke call passes; GUI FashionCraft process (if running) untouched.

---

### Task 2: Avatar and fitted zip top

**Files:**
- Create (scratch, not shipped): session state in the harness; screenshot PNG under `Documents/FashionCraft/`
- Produces: draped top pieces in the live headless project (consumed by Task 3)

**Interfaces:**
- Consumes: `set_avatar`, `set_pose`, `garment_spec`, `simulate`, `check_garment`, `screenshot`, `scene_summary`/`piece_detail`, `add_detail`, `add_trim` from Task 1's harness.
- Produces: top pieces drafted, sewn, simulated to rest, `check_garment ok: true`; their piece ids/names as reported by `scene_summary` (frontend/back/sleeves).

- [ ] **Step 1: Set avatar and pose**

Call `set_avatar {preset: "woman-tall"}` then `set_pose {pose: "Rest"}` — neutral product stance per the design's builder calls.
Expected: avatar height reported in the summary (~175 cm class), no drape yet.

- [ ] **Step 2: Draft the top**

Call `garment_spec` with exactly: `kind: "jacket"`, `mode: "replace"` (project is empty), `silhouette: "fitted"`, `length: "waist"`, `straps: "long_sleeves"`, `sleeve_style: "set_in"`, `collar: "stand"`, `front_opening: "zip"`, `cuffs: "none"`, `hem_band: "none"`, `bodice: "darts"`, `fabric: "jersey"`, `color_rgb: [62, 38, 33]`.
Expected: front/back/sleeve pieces created, sewn, simulated by the tool until settled, with its built-in check reported in the reply.

- [ ] **Step 3: Verify against the reference**

`check_garment {}` → `ok: true` (no open seams). `camera {view: "front", frame: true}` then `screenshot {}`; read the PNG.
Expected in the image: stand collar at the jaw; zip visible centre-front hem-to-collar; long slim sleeves ending plain at the wrist; straight hem with no band at the waist; fitted torso. Fix at most 2–3 discrepancies, then re-simulate: missing collar → `add_detail {kind: "band_collar", segments: <neckline segments from scene_summary>, height_cm: 3}`; missing zip → `add_trim {kind: "zipper", piece: <front>, segment/path along centre front}`; wrong length → `move_points` on every body piece's hem end points by the same dy, per the tool instructions.

- [ ] **Step 4: Checkpoint**

Front screenshot shows the photo's top; `check_garment ok: true`; piece ids recorded for Task 4's fabric/colour forcing.

---

### Task 3: Wide-leg trousers, pleats and drawstring

**Files:**
- Create (scratch): `Documents/FashionCraft/` screenshots (front/back/three-quarter)
- Consumes: Task 2's draped top and piece ids
- Produces: draped trouser pieces in the same project, `check_garment ok: true`

**Interfaces:**
- Consumes: `garment_spec`, `guide {topic: "pleats_and_folds"}`, `scene_summary`, `piece_detail`, `move_points`/`style_line`, `add_pleats`, `add_trim`, `simulate`, `check_garment`, `screenshot`.
- Produces: trouser front/back leg pieces (ids from `scene_summary`) widened to palazzo, pleated, drawn-string waistband; same fabric/colour objects as the top where the tools allow.

- [ ] **Step 1: Read the pleats guide**

Call `guide {topic: "pleats_and_folds"}` (and `workflow` if the trouser draft behaves unexpectedly) and note the exact `add_pleats` semantics (segment choice, depth, tack) before touching pieces.

- [ ] **Step 2: Draft the trousers**

`simulate {}` first if the top is not at rest (mode `add` requires a draped garment underneath). Then `garment_spec {kind: "trousers", mode: "add", length: "floor", hem_band: "waistband", pockets: "none", fabric: "jersey", color_rgb: [62, 38, 33]}`.
Expected: four leg panels + waistband placed and simulated; `check_garment ok: true` in the reply/simulate output.

- [ ] **Step 3: Judge the leg width, widen if needed**

Front screenshot (`camera front, frame: true` + `screenshot`). Palazzo test against the reference: each leg's hem width is far wider than a straight trouser leg and the legs nearly meet at the hem with vertical fall. If too narrow, widen from the pattern: `piece_detail` on each leg piece, then symmetric outward `move_points` on hem and lower-outseam points (equal steps left/right, sewn segment lengths preserved — shorten/lengthen inseam/outseam pairs together or use `style_line` across the seam), or the `SlashSpread` edit op from `edit_ops {query: "spread"}` if it exists. Re-simulate and re-check after widening.

- [ ] **Step 4: Add pleats and drawstring**

Pleats: `add_pleats` on the waist segment of front-left and front-right, 2 pleats per leg, subtle depth (start 2.5 cm, knife, tacked at the waist edge), so the folds originate at the waistband and fall down the front thigh like the photo.
Drawstring: `add_trim {kind: "piping", ...}` along a short centre-front path on the waistband, plus two short hanging piping paths down the trouser front from that centre point (~12 cm, slight outward splay) to read as the two tied ends resting on the garment.
Then `simulate {}` + `check_garment {}`, front and back screenshots.
Expected: `ok: true`; pleats visible from the waist on both fronts; drawstring ends hang at centre front; no cargo/decorative pockets; waistband reads wide/elasticated (if it renders as a plain band, note it — do not invent a gathered-elastic rebuild).

- [ ] **Step 5: Checkpoint**

Front screenshot reads as the photo outfit (top + palazzo + pleats + drawstring); back screenshot shows finished front/back construction with no holes or floating cloth; `check_garment ok: true`.

---

### Task 4: Unify material/colour and final fit check

**Files:**
- Modify (in-session): project fabric/colour via `set_fabric`/`set_color`
- Produces: single jersey fabric, RGB (62, 38, 33), on every garment piece; final front screenshot

**Interfaces:**
- Consumes: all piece ids from Tasks 2–3 (`scene_summary {full: true}` is the source of truth).
- Produces: one shared fabric across top and trousers; final `check_garment ok: true`.

- [ ] **Step 1: Force one fabric and colour**

`set_fabric {preset: "jersey"}` with no `pieces` (whole garment) if that covers every piece, otherwise pass all piece ids; then `set_color {rgb: [62, 38, 33]}` the same way. Re-read `scene_summary` and confirm one fabric entry lists all pieces and no second fabric at a different colour remains.

- [ ] **Step 2: Final comparison**

`simulate {}` to rest, `check_garment {details: true}` → no open seams, no cloth-inside-body, no strain warnings. Front screenshot framed on the whole set.
Expected vs reference priorities: colour matches between garments and reads as deep chocolate; cropped fitted top meets the high waist with the small gap; trousers extremely wide to the floor; fitted-to-loose contrast preserved. One colour nudge only (e.g. ±6 per channel) if the screenshot is visibly off, then re-screenshot; do not iterate beyond that.

- [ ] **Step 3: Checkpoint**

`save_project {name: "chocolate-zip-set"}` succeeds and reports its path; final screenshot saved for the report.

---

### Task 5: Export GLB and verify it for the web

**Files:**
- Create: `Documents/FashionCraft/chocolate-zip-set.glb` (via `export_garment`)
- Create: `public/models/chocolate-zip-set.glb` (copy), `public/models/chocolate-zip-set-report.json`
- Modify: `tools/MODELS.md` (one entry: source, size, triangles, meshes, materials)

**Interfaces:**
- Consumes: Task 4's saved project state in the same headless session.
- Produces: verified GLB at `public/models/chocolate-zip-set.glb` + report JSON `{bytes, triangles, materials, meshes, textures, bounds_m}` mirroring `viper-report.json`'s shape.

- [ ] **Step 1: Export**

`export_garment {format: "glb", name: "chocolate-zip-set"}`.
Expected: success reply reporting the path under `Documents/FashionCraft`.

- [ ] **Step 2: Write and run the GLB verifier (failing test first)**

Extend the approach of `tools/check-model.mjs` (or a short Python equivalent beside it) to accept a file path argument and assert: GLB magic/version sane; JSON chunk parses; no `buffers[].uri` or `images[].uri` (no external references); file ≤ 8 MB; triangles ≤ 250,000 (aim 100–150k like `viper.glb`); accessor min/max bounds give height ≈ 1.5–1.9 m (metres, not centimetres) centred near origin; mesh names contain no avatar/mannequin/body reference; base colour factor (or texture presence) compatible with the chocolate jersey. Print all values; exit non-zero on any failure.
Run it against the export **before** copying — expected on first run either PASS (proceed) or a named failure that sends the work back to the owning task (avatar leaked → Task 4/5; oversized → re-export settings; merged single mesh despite separate top/trousers pieces → record actual mesh names in the report and flag the deviation to the user rather than silently splitting geometry).

- [ ] **Step 3: Copy, report, document**

Copy the verified GLB to `public/models/chocolate-zip-set.glb`, write `public/models/chocolate-zip-set-report.json` from the verifier's numbers, add the `tools/MODELS.md` entry. Close the headless session; confirm the user's GUI FashionCraft (if still open) still shows its own untouched empty project.

- [ ] **Step 4: Final checkpoint**

Verifier exits 0 on `public/models/chocolate-zip-set.glb`; report shows separate top/trouser meshes (or the flagged deviation), shared chocolate material, sane metres-scale bounds, and no avatar geometry; deliverables listed for the user: GLB (both locations), reopenable `chocolate-zip-set.json`, final screenshot.
