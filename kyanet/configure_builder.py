#!/usr/bin/env python3
"""Configure apps/desktop/electron-builder.json for the kyanet Windows build.

Usage: python3 configure_builder.py <path to electron-builder.json> <owner> <repo>

- Updates come from the GitHub Releases of the fork, not from Bitwarden's servers, so the
  patched app updates itself to the next patched build and is never replaced by an official one.
- Builds a full NSIS installer (the official build uses a web installer that downloads the app
  from Bitwarden's servers), with the same install options as the official installer.
- Drops the code-signing settings: the fork's builds are unsigned, and the updater would
  otherwise reject an update that isn't signed by Bitwarden Inc.
"""

import json
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 4:
        print(__doc__)
        return 2
    path, owner, repo = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    config = json.loads(path.read_text(encoding="utf-8"))

    config["publish"] = {"provider": "github", "owner": owner, "repo": repo, "releaseType": "release"}

    nsis = dict(config.get("nsisWeb") or {})
    nsis["artifactName"] = "${productName}-Setup-${version}.${ext}"
    config["nsis"] = nsis
    config.pop("nsisWeb", None)

    win = config.setdefault("win", {})
    win["target"] = ["nsis"]
    win.pop("signtoolOptions", None)
    win.pop("signExts", None)
    win.pop("azureSignOptions", None)

    path.write_text(json.dumps(config, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Configured {path}: updates from github.com/{owner}/{repo}, unsigned NSIS installer")
    return 0


if __name__ == "__main__":
    sys.exit(main())
