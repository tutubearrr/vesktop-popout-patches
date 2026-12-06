#!/usr/bin/env python3
"""Verify a rebuilt Vesktop app.asar without shelling out to @electron/asar.

Parses the asar header pickle directly, compares the entry set against the
original archive, and greps the packed bytes for the popout patch markers.

Usage:
    python verify_asar.py <original_asar> <rebuilt_asar>

Exit 0 = entry set identical + all markers present. Exit 1 otherwise.
"""
import json
import struct
import sys

MARKERS = [
    'o.startsWith("/channels")',
    'preload:require("path").join(__dirname,"preload.js")',
    "did-navigate-in-page",
    'backgroundThrottling:!1',
]


def asar_entries(path):
    with open(path, "rb") as f:
        _v0, _v1, hdr_len, _v3 = struct.unpack("<IIII", f.read(16))
        hdr = f.read(hdr_len).decode("utf8", "ignore").lstrip("\x00")
        tree = json.loads(hdr[hdr.index("{"): hdr.rindex("}") + 1])
    names = []

    def walk(node, path):
        for k, v in node.get("files", {}).items():
            if "files" in v:
                walk(v, path + "/" + k)
            else:
                names.append(path + "/" + k)

    walk(tree, "")
    return set(names)


def main():
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    orig, rebuilt = sys.argv[1], sys.argv[2]

    o, n = asar_entries(orig), asar_entries(rebuilt)
    missing, extra = sorted(o - n), sorted(n - o)
    ok = not missing and not extra
    print(f"orig {len(o)} entries, rebuilt {len(n)} entries")
    if missing:
        print("MISSING:", missing)
    if extra:
        print("EXTRA:", extra)
    if ok:
        print("entry set: identical")

    text = open(rebuilt, "rb").read().decode("utf8", "ignore")
    for m in MARKERS:
        hit = m in text
        print(("OK  " if hit else "MISS"), m)
        ok = ok and hit
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
