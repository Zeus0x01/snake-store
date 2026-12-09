"""Stdlib GLB verifier (chocolate-zip-set plan Task 5 + Blender QA).

Usage: python tools/verify_glb.py <file.glb> [--json-report out.json]
       [--max-bytes N] [--max-tris N]
Prints meshes/materials/textures/triangles/bounds; exits 1 on failure:
external buffer/image URIs, over-budget size/tris, avatar-like mesh
names, or implausible bounds (expects metres, Y-up, ~1.5-1.9 m tall).
"""

import json
import struct
import sys


def parse_glb(path):
    data = open(path, "rb").read()
    if data[:4] != b"glTF":
        raise ValueError("not a GLB (bad magic)")
    version, length = struct.unpack_from("<II", data, 4)
    off = 12
    gltf = None
    while off < len(data):
        chunk_len, chunk_type = struct.unpack_from("<I4s", data, off)
        body = data[off + 8 : off + 8 + chunk_len]
        if chunk_type == b"JSON":
            gltf = json.loads(body.decode("utf-8"))
        off += 8 + chunk_len
    if gltf is None:
        raise ValueError("no JSON chunk")
    return data, gltf


def main():
    args = sys.argv[1:]
    if not args:
        print("usage: verify_glb.py <file.glb> [--json-report out.json] [--max-bytes N] [--max-tris N]")
        return 2
    path = args[0]
    max_bytes = 8_000_000
    max_tris = 250_000
    report_path = None
    i = 1
    while i < len(args):
        if args[i] == "--json-report":
            report_path = args[i + 1]
            i += 2
        elif args[i] == "--max-bytes":
            max_bytes = int(args[i + 1])
            i += 2
        elif args[i] == "--max-tris":
            max_tris = int(args[i + 1])
            i += 2
        else:
            i += 1

    data, gltf = parse_glb(path)
    errors = []

    meshes = []
    total_tris = 0
    for mesh in gltf.get("meshes", []):
        tris = 0
        for prim in mesh.get("primitives", []):
            idx = prim.get("indices")
            if idx is not None:
                tris += gltf["accessors"][idx]["count"] // 3
        total_tris += tris
        meshes.append({"name": mesh.get("name", ""), "triangles": tris})

    materials = []
    for mat in gltf.get("materials", []):
        pbr = mat.get("pbrMetallicRoughness", {})
        materials.append(
            {
                "name": mat.get("name", ""),
                "baseColorFactor": pbr.get("baseColorFactor"),
                "metallicFactor": pbr.get("metallicFactor"),
                "roughnessFactor": pbr.get("roughnessFactor"),
                "hasBaseColorTexture": "baseColorTexture" in pbr,
            }
        )

    # Bounds from POSITION accessor min/max (local; GLB roots are usually at origin).
    mins = [float("inf")] * 3
    maxs = [float("-inf")] * 3
    for mesh in gltf.get("meshes", []):
        for prim in mesh.get("primitives", []):
            acc = gltf["accessors"][prim["attributes"]["POSITION"]]
            for a in range(3):
                mins[a] = min(mins[a], acc["min"][a])
                maxs[a] = max(maxs[a], acc["max"][a])
    dims = [round(maxs[a] - mins[a], 3) for a in range(3)]

    for buf in gltf.get("buffers", []):
        if "uri" in buf:
            errors.append(f"external buffer uri: {buf['uri']}")
    for img in gltf.get("images", []):
        if "uri" in img:
            errors.append(f"external image uri: {img['uri']}")
    for m in meshes:
        low = m["name"].lower()
        if any(k in low for k in ("avatar", "mannequin", "body", "head", "hand")):
            errors.append(f"avatar-like mesh name: {m['name']!r}")
    if len(data) > max_bytes:
        errors.append(f"size {len(data)} > budget {max_bytes}")
    if total_tris > max_tris:
        errors.append(f"triangles {total_tris} > budget {max_tris}")
    # Height is Y in glTF (Y-up). Expect a full outfit ~1.5-1.9 m.
    if mins[1] == float("inf") or not (1.2 <= dims[1] <= 2.2):
        errors.append(f"implausible Y height {dims[1]} m (bounds {dims})")

    report = {
        "file": path,
        "bytes": len(data),
        "megabytes": round(len(data) / 1_000_000, 3),
        "triangles": total_tris,
        "meshes": meshes,
        "mesh_count": len(meshes),
        "materials": materials,
        "material_count": len(materials),
        "textures": len(gltf.get("textures", [])),
        "images": len(gltf.get("images", [])),
        "extensionsUsed": gltf.get("extensionsUsed", []),
        "bounds_m": {"min": [round(v, 3) for v in mins], "max": [round(v, 3) for v in maxs], "dims": dims},
        "errors": errors,
    }
    print(json.dumps(report, indent=1)[:6000])
    if report_path:
        with open(report_path, "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=1)
        print("report written:", report_path)
    if errors:
        print("FAIL:", "; ".join(errors))
        return 1
    print("PASS")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
