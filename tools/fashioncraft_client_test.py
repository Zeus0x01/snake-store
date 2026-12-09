"""Smoke test for tools/fashioncraft_client.py (Task 1 of the chocolate-zip-set plan).

Run: python tools/fashioncraft_client_test.py
Attaches to the open FashionCraft window via `fashioncraft-cli mcp`
(the exact MCP config the user supplied) and calls scene_summary.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from fashioncraft_client import FashionCraftClient  # noqa: E402


def main() -> int:
    with FashionCraftClient(headless=False) as client:
        data = client.call_json("scene_summary", {"full": True})
    assert isinstance(data, dict), f"expected dict, got {type(data)}"
    assert "avatar" in data, "scene_summary result has no avatar"
    assert "pieces" in data, "scene_summary result has no pieces"
    assert data["avatar"]["present"] is True, "avatar missing in FashionCraft window"
    print(
        "PASS scene_summary via GUI MCP: "
        f"avatar={data['avatar'].get('file')} height_cm={data['avatar'].get('height_cm')} "
        f"pieces={len(data.get('pieces') or [])} garment={data.get('garment_name')!r}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
