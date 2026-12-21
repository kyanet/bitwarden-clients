#!/usr/bin/env python3
"""Apply the kyanet patches to a checkout of bitwarden/clients.

Usage: python3 apply.py <path to bitwarden/clients checkout>

New source files are copied from ./files. Upstream files are edited by anchoring on the code they
contain rather than by line-based diffs, so the patches keep applying while upstream changes the
code around them. Every edit checks that its anchor was found; when upstream changes the code an
edit depends on, the script stops with an error naming the edit, and the workflow reports it.
"""

import re
import shutil
import sys
from pathlib import Path

PATCH_DIR = Path(__file__).resolve().parent


class PatchError(Exception):
    pass


def read(root: Path, rel: str) -> str:
    path = root / rel
    if not path.exists():
        raise PatchError(f"{rel}: file not found")
    return path.read_text(encoding="utf-8")


def write(root: Path, rel: str, text: str) -> None:
    (root / rel).write_text(text, encoding="utf-8", newline="\n")


def insert_import(ts: str, statement: str) -> str:
    """Adds an import statement after the last import at the top of a TypeScript file."""
    imports = list(re.finditer(r'^import (?:[^;]*? from )?"[^"]+";\n', ts, re.MULTILINE))
    if not imports:
        raise PatchError(f"no import statements found to add {statement!r} after")
    last = imports[-1]
    # Sibling imports ("./...") form their own import group, separated by an empty line.
    separator = "" if 'from "./' in last.group(0) else "\n"
    return ts[: last.end()] + separator + statement + "\n" + ts[last.end() :]


def copy_new_files(root: Path) -> None:
    files_dir = PATCH_DIR / "files"
    for src in sorted(files_dir.rglob("*")):
        if src.is_file():
            rel = src.relative_to(files_dir)
            dest = root / rel
            if not dest.parent.exists():
                raise PatchError(f"{rel}: target folder {rel.parent} not found")
            shutil.copyfile(src, dest)
            print(f"  added {rel}")


def patch_autofill_options_view(root: Path) -> None:
    """Full URI and mobile app labels in the view-mode autofill options."""
    folder = "libs/vault/src/cipher-view/autofill-options"
    html_rel = f"{folder}/autofill-options-view.component.html"
    ts_rel = f"{folder}/autofill-options-view.component.ts"
    spec_rel = f"{folder}/autofill-options-view.component.spec.ts"

    html = read(root, html_rel)
    match = re.search(r'\[value\]="([\w.]+)\.hostOrUri"', html)
    if match is None:
        raise PatchError(f'{html_rel}: website input bound to "<login>.hostOrUri" not found')
    login = match.group(1)

    website_label = '{{ "website" | i18n }}'
    if html.count(website_label) != 1:
        raise PatchError(f"{html_rel}: expected exactly one {website_label} label")
    html = html.replace(website_label, "{{ " + login + " | kyanetUriLabel }}")
    html = html.replace(f'[value]="{login}.hostOrUri"', f'[value]="{login} | kyanetDisplayUri"')
    html = html.replace(f"{login}.hostOrUri", f"({login} | kyanetDisplayUri)")
    write(root, html_rel, html)

    ts = read(root, ts_rel)
    if "\n@Component({" not in ts or "  imports: [\n" not in ts:
        raise PatchError(f"{ts_rel}: @Component with an imports array not found")
    ts = insert_import(
        ts, 'import { KyanetDisplayUriPipe, KyanetUriLabelPipe } from "./kyanet-uri-display.pipe";'
    )
    ts = ts.replace(
        "  imports: [\n", "  imports: [\n    KyanetDisplayUriPipe,\n    KyanetUriLabelPipe,\n", 1
    )
    write(root, ts_rel, ts)

    # The upstream test expects the host-only display that this patch replaces.
    spec_path = root / spec_rel
    if spec_path.exists():
        spec = spec_path.read_text(encoding="utf-8")
        spec = spec.replace(
            'expect(getByTestId("login-website").value).toBe("example.com");',
            'expect(getByTestId("login-website").value).toBe("https://example.com");',
        )
        write(root, spec_rel, spec)


def patch_cipher_icon(root: Path) -> None:
    """A custom field named "icon" sets a login's icon."""
    rel = "libs/common/src/vault/icon/build-cipher-icon.ts"
    ts = read(root, rel)

    anchor = re.search(r"\n    case CipherType\.Login:(?: \{)?\n      icon = [^\n]*;\n", ts)
    if anchor is None:
        raise PatchError(f"{rel}: start of the Login case not found")
    if "\n  let image" not in ts or "\n  let fallbackImage" not in ts:
        raise PatchError(f"{rel}: image or fallbackImage variable not found")

    insertion = (
        "\n"
        '      // [kyanet patch] The "icon" custom field, or the website guessed from an app\'s ID.\n'
        "      image = showFavicon ? getKyanetIconImage(cipher, iconsServerUrl) : null;\n"
        "      if (image != null) {\n"
        '        fallbackImage = "images/bwi-globe.png";\n'
        "        break;\n"
        "      }\n"
    )
    ts = ts[: anchor.end()] + insertion + ts[anchor.end() :]

    ts = insert_import(ts, 'import { getKyanetIconImage } from "./kyanet-custom-icon";')
    write(root, rel, ts)


def patch_icon_component(root: Path) -> None:
    """Favicon fallbacks next to the login page when the icons server has no icon."""
    folder = "libs/angular/src/vault/components"
    html_rel = f"{folder}/icon.component.html"
    ts_rel = f"{folder}/icon.component.ts"

    html = read(root, html_rel)
    handler = '(error)="onImageError()"'
    if html.count(handler) != 1:
        raise PatchError(f"{html_rel}: expected exactly one {handler}")
    html = html.replace(
        handler, '(error)="kyanetRetryFavicon($event, cipher()) || onImageError()"'
    )
    write(root, html_rel, html)

    ts = read(root, ts_rel)
    anchor = re.search(r"\n  readonly cipher = input(?:\.required)?<[^\n]*\n", ts)
    if anchor is None:
        raise PatchError(f"{ts_rel}: cipher input not found")
    ts = (
        ts[: anchor.end()]
        + "\n  /** [kyanet patch] Tries favicons next to the login page when the icon fails. */\n"
        + "  protected readonly kyanetRetryFavicon = retryWithFaviconFallback;\n"
        + ts[anchor.end() :]
    )
    ts = insert_import(ts, 'import { retryWithFaviconFallback } from "./kyanet-favicon-fallback";')
    write(root, ts_rel, ts)


def patch_desktop_icon_fetcher(root: Path) -> None:
    """Desktop: fetch icons in the main process, past sites' cross-origin image policies."""
    main_rel = "apps/desktop/src/main.ts"
    main = read(root, main_rel)
    write(root, main_rel, insert_import(main, 'import "./main/kyanet-icons.main";'))

    preload_rel = "apps/desktop/src/preload.ts"
    preload = read(root, preload_rel)
    if 'contextBridge.exposeInMainWorld("ipc"' not in preload:
        raise PatchError(f"{preload_rel}: the ipc bridge was not found")
    write(root, preload_rel, insert_import(preload, 'import "./kyanet-icons.preload";'))


PATCHES = [
    ("copy new files", copy_new_files),
    ("autofill options: full URI and app labels", patch_autofill_options_view),
    ("cipher icon: icon custom field and app websites", patch_cipher_icon),
    ("icon component: favicon fallbacks", patch_icon_component),
    ("desktop: icon fetcher in the main process", patch_desktop_icon_fetcher),
]


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    root = Path(sys.argv[1]).resolve()
    failed = False
    for name, patch in PATCHES:
        try:
            patch(root)
            print(f"[ok]     {name}")
        except PatchError as error:
            print(f"[FAILED] {name}: {error}")
            failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
