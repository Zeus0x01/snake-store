# 3D Model Pipeline

The raw client export is `GLTF.zip` in the project root. It contains two 700 MB
versions of the same CLO3D hoodie. Never copy the raw zip or the extracted
`.gltf` into `public/`.

## 1. Extract one source object

Use .NET `ZipFile` so only the single-object version is written:

```powershell
$dest = 'assets\source\viper'
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead((Resolve-Path 'GLTF.zip'))
$entry = $zip.GetEntry('GLTF/GLTF Single Object/DG100024.gltf')
[System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $dest 'DG100024.gltf'), $true)
$zip.Dispose()
```

## 2. Split embedded data URIs

The source stores one 12 MB buffer and two 8192² PNGs as data URIs inside a
700 MB JSON file. `gltf-transform` cannot read a string that large, so the
data must be externalized first:

```powershell
node tools/split-gltf.mjs assets/source/viper/DG100024.gltf assets/source/viper/split
```

This writes `DG100024.gltf`, `buffer.bin`, `image-0.png`, and `image-1.png`.
The small glTF points at the external files.

## 3. Inspect and optimize

```powershell
npx gltf-transform inspect assets/source/viper/split/DG100024.gltf

npx gltf-transform optimize `
  assets/source/viper/split/DG100024.gltf `
  public/models/viper.glb `
  --texture-size 2048 `
  --texture-compress webp `
  --compress meshopt `
  --simplify true `
  --simplify-ratio 0.3 `
  --simplify-error 0.001 `
  --simplify-lock-border true `
  --palette false
```

Result for the supplied sample: 550 MB source → 1.13 MB GLB, 129,154 triangles,
two 2048×2048 WebP textures, two materials. The meshopt + WebP quantization
warnings are expected.

If the silhouette loses the hood, drawcord, rib, or seams, raise
`--simplify-ratio` (0.4–0.6) and re-run. The hard budget is checked below.

## 4. Verify

```powershell
node tools/check-model.mjs
```

The check fails if the GLB is over 8 MB, over 250k triangles, has external
URIs, or is missing. It writes `public/models/viper-report.json` on success.

## 5. Clean up

After the GLB and report pass, delete `assets/source/viper/DG100024.gltf`
(700 MB). The `split/` folder is still useful for re-tuning; delete it when the
final GLB is approved. Keep `GLTF.zip` as the client's source.

## Notes

- The supplied sample is blue with gold drawcord tips; it is not VIPER black.
  The lab applies a runtime material tint instead of editing the texture atlas.
- The meshes have no `JOINTS_0`/`WEIGHTS_0`; the CLO skeleton is not needed.
- Future products: use the same split → optimize → check flow, output
  `public/models/<slug>.glb`, and add a matching report.

## Chocolate Zip Set (FashionCraft → Blender, 2026-12-10)

Two-piece women's set (fitted zip top + palazzo trousers, dark chocolate
jersey) drafted and simulated in FashionCraft 0.2.7 via its MCP tools
(`tools/fashioncraft_client.py`; spec:
`docs/superpowers/specs/2026-12-09-chocolate-zip-set-design.md`, plan:
`docs/superpowers/plans/2026-12-09-chocolate-zip-set.md`). FashionCraft's
GLB export merges all pieces into one `garment` mesh and includes the
avatar — the Blender pass removes the avatar, splits loose parts, joins
`top` / `trousers`, unifies one cloth material + zipper metal, adds
pleat/shirring/hem-flare displacements and a drawstring, ground-aligns,
and exports. Reproduce the finish from the FashionCraft export:

```powershell
# 1. FashionCraft export (already saved): Documents/FashionCraft/chocolate-zip-set.glb
#    (+ chocolate-zip-set.json project, reopenable in FashionCraft)

# 2. Blender photo-match pass (Blender 5.3 headless)
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background `
  --python tools/blender_photo_match.py -- `
  "$env:USERPROFILE\Documents\FashionCraft\chocolate-zip-set.glb" `
  "$env:TEMP\chocolate-zip-set-blender.glb"

# 3. Blender realism pass (solidify, decimate, wrinkle displacement,
#    2048 rib / 1024 milton texture sets, lofted shoes, weighted normals)
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" --background `
  --python tools/blender_realism.py -- `
  public\models\chocolate-zip-set.glb `
  "$env:TEMP\chocolate-zip-set-realism.glb"

# 4. Web optimize (meshopt; keep top/trousers/shoes separate, no palette)
& "node_modules\.bin\gltf-transform.cmd" optimize `
  "$env:TEMP\chocolate-zip-set-realism.glb" `
  public\models\chocolate-zip-set.glb `
  --compress meshopt --join false --palette false --texture-compress webp `
  --simplify-ratio 0.7 --simplify-lock-border true

# 5. Verify (accessor bounds are int16-quantized under meshopt; true world
#    bounds come from a Blender re-import — see report note)
python tools/verify_glb.py public\models\chocolate-zip-set.glb `
  --json-report public\models\chocolate-zip-set-report.json

# View it live in Blender GUI:  tools/blender_open_live.py
```

Result: 829 KB GLB, 44,974 triangles, three meshes (`top` 17,472 incl.
zipper tube and white underlayer / `trousers` 27,218 incl. drawstring
cords and metal tips / `shoes` 284 lofted black under the hems), five
materials (`M_ChocolateJersey` with generated 2048 fine-rib
shade+normal+roughness textures, `M_MiltonTrousers` with generated
1024 milton textures, `M_ZipperMetal`, `M_WhiteUnderlayer`,
`M_BlackShoes`), six embedded WebP textures, no avatar geometry,
1.70 m tall on the floor. Asset QA: 0 non-manifold/boundary/loose
verts on garment meshes (shoes have 12 boundary edges at the sole). Mesh density comes from a Blender SIMPLE
subdivision of the 25 mm FashionCraft mesh (a 10 mm FashionCraft
re-sim was blocked by OGC initial-intersection checks on the remeshed
arrangement).
The Blender pass also bends the sleeves down from FashionCraft's Rest
pose (longer, over the wrist), lengthens and folds the collar top edge
open at the front, suppresses the waist with princess seam grooves and
a waist-seam groove, tucks the hem snug to the body, and pleats/shirrs
the trousers — see `tools/blender_photo_match.py`. Note: final optimize
uses `--texture-compress webp` (works on the file-backed byte PNGs the
script generates now); Blender 5.3 generated-image pitfalls (pack() and
pre-save colorspace tagging zero the pixels) are documented in
`apply_rib_texture`. Known deltas vs the reference photo: sleeves
keep FashionCraft's Rest-pose angle (pattern-level re-posing to
arms-down fails placement in FashionCraft); the bottom zipper opening
reads as teeth meeting at the hem (top opening is visible).
