#!/usr/bin/env python3
"""Empaqueta la extensión de forma reproducible y sin rastros.

- Solo incluye lo distribuible.
- Ordena las rutas y fija fecha, permisos y compresión.
- Publica el SHA-256 junto al zip.

Uso: python3 tools/pack-anon.py
"""
import hashlib
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INCLUDE = ["manifest.json", "src", "icons", "assets", "README.md"]
DATE = (2026, 1, 1, 0, 0, 0)

with open(os.path.join(ROOT, "package.json"), encoding="utf-8") as fh:
    version = json.load(fh)["version"]

name = f"desbloqueo-prensa-{version}.zip"
out = os.path.join(ROOT, "dist", name)
os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)

paths = []
for item in INCLUDE:
    full = os.path.join(ROOT, item)
    if os.path.isfile(full):
        paths.append(item)
        continue
    for base, dirs, files in os.walk(full):
        dirs.sort()
        for entry in sorted(files):
            if entry == ".DS_Store":
                continue
            paths.append(os.path.relpath(os.path.join(base, entry), ROOT))

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for rel in sorted(paths):
        info = zipfile.ZipInfo(rel.replace(os.sep, "/"), DATE)
        info.compress_type = zipfile.ZIP_DEFLATED
        info.external_attr = 0o644 << 16
        with open(os.path.join(ROOT, rel), "rb") as src:
            zf.writestr(info, src.read())

with open(out, "rb") as fh:
    digest = hashlib.sha256(fh.read()).hexdigest()
with open(out + ".sha256", "w", encoding="utf-8") as fh:
    fh.write(f"{digest}  {name}\n")
print(f"{digest}  {name}")
