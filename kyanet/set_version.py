#!/usr/bin/env python3
"""Set the desktop app's version for a kyanet build.

Usage: python3 set_version.py <path to apps/desktop> <version>

Writes the version to apps/desktop/package.json and apps/desktop/src/package.json (the app's own
package.json, which sets the version the app reports and the updater compares).
"""

import json
import re
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    desktop, version = Path(sys.argv[1]), sys.argv[2]
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        print(f"Not a version: {version!r}")
        return 1
    for rel in ("package.json", "src/package.json"):
        path = desktop / rel
        data = json.loads(path.read_text(encoding="utf-8"))
        print(f"{path}: {data.get('version')} -> {version}")
        data["version"] = version
        path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    sys.exit(main())
