"""Minimal FashionCraft MCP stdio client (chocolate-zip-set plan, Task 1).

Default mode attaches to the user's open FashionCraft window with the
exact MCP server config they supplied:

    {"mcpServers": {"FashionCraft": {
        "command": "C:\\\\Users\\\\user\\\\AppData\\\\Local\\\\Programs\\\\FashionCraft\\\\fashioncraft-cli.exe",
        "args": ["mcp"]}}}

Pass headless=True for an isolated CPU project (`mcp --headless`).

CLI:  python tools/fashioncraft_client.py <tool> '<json-args>' [--headless]
Prints the tool's text result. Exit code 1 on a tool error.
"""

from __future__ import annotations

import json
import queue
import subprocess
import sys
import threading

DEFAULT_EXE = r"C:\Users\user\AppData\Local\Programs\FashionCraft\fashioncraft-cli.exe"
DEFAULT_TIMEOUT_S = 180.0


class FashionCraftError(RuntimeError):
    pass


class FashionCraftClient:
    def __init__(
        self,
        exe: str = DEFAULT_EXE,
        *,
        headless: bool = False,
        documents: str | None = None,
        project: str | None = None,
        timeout_s: float = DEFAULT_TIMEOUT_S,
    ) -> None:
        args = [exe, "mcp"]
        if headless:
            args.append("--headless")
            if documents:
                args += ["--documents", documents]
            if project:
                args += ["--project", project]
        self._timeout_s = timeout_s
        self._next_id = 0
        self._lines: queue.Queue[str] = queue.Queue()
        self._proc = subprocess.Popen(
            args,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            bufsize=1,
        )
        threading.Thread(target=self._pump, daemon=True).start()
        resp = self._request(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "opencode-snake", "version": "1"},
            },
        )
        if "result" not in resp:
            self.close()
            raise FashionCraftError(f"initialize failed: {resp}")
        self._notify("notifications/initialized")

    def _pump(self) -> None:
        assert self._proc.stdout is not None
        for line in self._proc.stdout:
            self._lines.put(line)

    def _send(self, obj: dict) -> None:
        assert self._proc.stdin is not None
        self._proc.stdin.write(json.dumps(obj) + "\n")
        self._proc.stdin.flush()

    def _notify(self, method: str) -> None:
        self._send({"jsonrpc": "2.0", "method": method})

    def _request(self, method: str, params: dict, timeout_s: float | None = None) -> dict:
        self._next_id += 1
        req_id = self._next_id
        self._send({"jsonrpc": "2.0", "id": req_id, "method": method, "params": params})
        deadline_lines = []
        try:
            while True:
                line = self._lines.get(timeout=timeout_s or self._timeout_s)
                deadline_lines.append(line)
                try:
                    msg = json.loads(line)
                except json.JSONDecodeError:
                    continue
                if msg.get("id") == req_id:
                    return msg
        except queue.Empty:
            raise FashionCraftError(f"timeout waiting for {method} (id={req_id})")

    def call_raw(self, name: str, arguments: dict | None = None) -> dict:
        resp = self._request(
            "tools/call", {"name": name, "arguments": arguments or {}}
        )
        if "error" in resp:
            raise FashionCraftError(f"{name} RPC error: {resp['error']}")
        result = resp.get("result") or {}
        if result.get("isError"):
            text = "\n".join(
                c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"
            )
            raise FashionCraftError(f"{name} failed: {text}")
        return result

    def call(self, name: str, arguments: dict | None = None) -> str:
        result = self.call_raw(name, arguments)
        return "\n".join(
            c.get("text", "") for c in result.get("content", []) if c.get("type") == "text"
        )

    def call_json(self, name: str, arguments: dict | None = None):
        text = self.call(name, arguments)
        return json.loads(text)

    def close(self) -> None:
        proc = getattr(self, "_proc", None)
        if proc is None:
            return
        try:
            proc.terminate()
            proc.wait(timeout=5)
        except Exception:
            try:
                proc.kill()
            except Exception:
                pass

    def __enter__(self) -> "FashionCraftClient":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("usage: fashioncraft_client.py <tool> '<json-args>' [--headless]", file=sys.stderr)
        return 2
    tool = argv[1]
    args = json.loads(argv[2]) if len(argv) > 2 and not argv[2].startswith("--") else {}
    headless = "--headless" in argv
    try:
        with FashionCraftClient(headless=headless) as client:
            print(client.call(tool, args))
    except FashionCraftError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
