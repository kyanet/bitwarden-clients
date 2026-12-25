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
        "      // [kyanet patch] A phone for an app; the \"icon\" custom field, or the website\n"
        "      // guessed from an app's ID.\n"
        "      icon = getKyanetLoginIcon(cipher) ?? icon;\n"
        "      image = showFavicon ? getKyanetIconImage(cipher, iconsServerUrl) : null;\n"
        "      if (image != null) {\n"
        '        fallbackImage = "images/bwi-globe.png";\n'
        "        break;\n"
        "      }\n"
    )
    ts = ts[: anchor.end()] + insertion + ts[anchor.end() :]

    ts = insert_import(
        ts, 'import { getKyanetIconImage, getKyanetLoginIcon } from "./kyanet-custom-icon";'
    )
    write(root, rel, ts)


def patch_icon_component(root: Path) -> None:
    """Favicon fallbacks when the icons server has no icon, and registering what they find."""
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
    load_handler = '(load)="onImageLoad()"'
    if html.count(load_handler) != 1:
        raise PatchError(f"{html_rel}: expected exactly one {load_handler}")
    html = html.replace(
        load_handler, '(load)="onImageLoad(); kyanetRegisterIcon($event, cipher())"'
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
        + "  /** [kyanet patch] Registers an icon the icons server lacks, when it accepts them. */\n"
        + "  protected readonly kyanetRegisterIcon = createIconRegistration();\n"
        + ts[anchor.end() :]
    )
    ts = insert_import(ts, 'import { retryWithFaviconFallback } from "./kyanet-favicon-fallback";')
    ts = insert_import(ts, 'import { createIconRegistration } from "./kyanet-icon-register";')
    write(root, ts_rel, ts)


def patch_desktop_icon_fetcher(root: Path) -> None:
    """Desktop: fetch icons in the main process, past sites' cross-origin image policies."""
    main_rel = "apps/desktop/src/main.ts"
    main = read(root, main_rel)
    main = insert_import(main, 'import "./main/kyanet-icons.main";')
    main = insert_import(main, 'import "./main/kyanet-icon-register.main";')
    main = insert_import(main, 'import "./main/kyanet-fork.main";')
    write(root, main_rel, main)

    preload_rel = "apps/desktop/src/preload.ts"
    preload = read(root, preload_rel)
    if 'contextBridge.exposeInMainWorld("ipc"' not in preload:
        raise PatchError(f"{preload_rel}: the ipc bridge was not found")
    write(root, preload_rel, insert_import(preload, 'import "./kyanet-icons.preload";'))


KYANET_TABLE_COLUMNS_HTML = """  <!-- [kyanet patch] Website -->
  <bit-column
    removable
    [label]="kyanet.labels.website"
    sortable
    [sortFn]="kyanet.sortByWebsite"
    width="minmax(200px, 2fr)"
  >
    <bit-header-cell>{{ kyanet.labels.website }}</bit-header-cell>
    <bit-cell
      *bitCellDef="table.columns.kyanetWebsite; let row"
      [class.tw-cursor-pointer]="itemAction() != null"
      (click)="onCellActivate(row, $event)"
    >
      @let website = kyanet.website(row);
      @if (website) {
        <span class="tw-block tw-truncate tw-text-muted" [title]="website">{{ website }}</span>
      } @else {
        <span class="tw-text-muted" aria-hidden="true">&mdash;</span>
      }
    </bit-cell>
  </bit-column>

  <!-- [kyanet patch] Updated -->
  <bit-column
    removable
    [label]="kyanet.labels.updated"
    sortable
    [sortFn]="kyanet.sortByUpdated"
    width="minmax(130px, 160px)"
  >
    <bit-header-cell>{{ kyanet.labels.updated }}</bit-header-cell>
    <bit-cell
      *bitCellDef="table.columns.kyanetUpdated; let row"
      [class.tw-cursor-pointer]="itemAction() != null"
      (click)="onCellActivate(row, $event)"
    >
      <span class="tw-whitespace-nowrap tw-text-muted">{{ kyanet.updated(row) }}</span>
    </bit-cell>
  </bit-column>

  <!-- [kyanet patch] Created -->
  <bit-column
    removable
    [label]="kyanet.labels.created"
    sortable
    [sortFn]="kyanet.sortByCreated"
    width="minmax(130px, 160px)"
  >
    <bit-header-cell>{{ kyanet.labels.created }}</bit-header-cell>
    <bit-cell
      *bitCellDef="table.columns.kyanetCreated; let row"
      [class.tw-cursor-pointer]="itemAction() != null"
      (click)="onCellActivate(row, $event)"
    >
      <span class="tw-whitespace-nowrap tw-text-muted">{{ kyanet.created(row) }}</span>
    </bit-cell>
  </bit-column>

  <!-- [kyanet patch] Deleted: shown only in the trash -->
  <bit-column
    removable
    [label]="kyanet.labels.deleted"
    sortable
    [sortFn]="kyanet.sortByDeleted"
    width="minmax(130px, 160px)"
  >
    <bit-header-cell>{{ kyanet.labels.deleted }}</bit-header-cell>
    <bit-cell
      *bitCellDef="table.columns.kyanetDeleted; let row"
      [class.tw-cursor-pointer]="itemAction() != null"
      (click)="onCellActivate(row, $event)"
    >
      <span class="tw-whitespace-nowrap tw-text-muted">{{ kyanet.deleted(row) }}</span>
    </bit-cell>
  </bit-column>

"""


def patch_vault_items_table(root: Path) -> None:
    """Vault items table: Website, Updated, Created and (in the trash) Deleted columns."""
    folder = "libs/vault/src/components/vault-items-table"
    ts_rel = f"{folder}/vault-items-table.component.ts"
    html_rel = f"{folder}/vault-items-table.component.html"

    ts = read(root, ts_rel)
    columns = re.search(r'export const VAULT_COLUMNS = Object\.freeze\(\[[^\]]*?\n  "actions",', ts)
    if columns is None:
        raise PatchError(f'{ts_rel}: VAULT_COLUMNS ending with "actions" not found')
    before_actions = columns.end() - len('\n  "actions",')
    ts = (
        ts[:before_actions]
        + '\n  "kyanetWebsite",\n  "kyanetUpdated",\n  "kyanetCreated",\n  "kyanetDeleted",'
        + ts[before_actions:]
    )

    component = re.search(r"\nexport class VaultItemsTableComponent[^{\n]*\{\n", ts)
    if component is None:
        raise PatchError(f"{ts_rel}: VaultItemsTableComponent class not found")
    if "inject(I18nService)" not in ts:
        raise PatchError(f"{ts_rel}: the component no longer injects I18nService")
    ts = (
        ts[: component.end()]
        + "  /** [kyanet patch] The Website, Updated, Created and Deleted columns. */\n"
        + "  protected readonly kyanet = kyanetVaultColumns(inject(I18nService));\n\n"
        + ts[component.end() :]
    )
    visible_return = "\n    return this.displayedColumns().filter((column) => !hidden.has(column));"
    if ts.count(visible_return) != 1:
        raise PatchError(f"{ts_rel}: the end of visibleColumns was not found")
    ts = ts.replace(
        visible_return,
        "\n    // [kyanet patch] The Deleted column shows only in the trash."
        "\n    if (!this.kyanet.anyDeleted(this.ciphers())) {"
        '\n      hidden.add("kyanetDeleted");'
        "\n    }" + visible_return,
    )
    ts = insert_import(ts, 'import { kyanetVaultColumns } from "./kyanet-vault-columns";')
    write(root, ts_rel, ts)

    # Upstream tests expect every configured column to show for rows outside the trash.
    spec_path = root / f"{folder}/vault-items-table.component.spec.ts"
    if spec_path.exists():
        spec = spec_path.read_text(encoding="utf-8")
        spec = spec.replace(
            'expect(component["visibleColumns"]()).toEqual(component["displayedColumns"]());',
            'expect(component["visibleColumns"]()).toEqual(\n'
            '          component["displayedColumns"]().filter((c) => c !== "kyanetDeleted"),\n'
            "        );",
        )
        spec = spec.replace(
            '.filter((c) => c !== "vault" && c !== "sharedFolders")',
            '.filter((c) => c !== "vault" && c !== "sharedFolders" && c !== "kyanetDeleted")',
        )
        spec_path.write_text(spec, encoding="utf-8", newline="\n")

    html = read(root, html_rel)
    for anchor in ("  <!-- Host-provided column -->\n", "  <!-- Options -->\n"):
        if html.count(anchor) == 1:
            html = html.replace(anchor, KYANET_TABLE_COLUMNS_HTML + anchor)
            break
    else:
        raise PatchError(f"{html_rel}: the place before the host-provided or Options column not found")
    write(root, html_rel, html)


def patch_desktop_fork_marks(root: Path) -> None:
    """Desktop: name the fork in "About Bitwarden" (the title bar is done by kyanet-fork.main)."""
    rel = "apps/desktop/src/main/menu/menu.about.ts"
    ts = read(root, rel)
    about = re.search(r"const aboutInformation =[^;]*", ts)
    if about is None:
        raise PatchError(f"{rel}: the About information was not found")
    ts = ts[: about.end()] + " +\n          KYANET_FORK_NOTE" + ts[about.end() :]
    version = 'this.localize("version", this._version)'
    if ts.count(version) != 1:
        raise PatchError(f"{rel}: the version line of the About information was not found")
    ts = ts.replace(version, 'this.localize("version", kyanetVersionLabel(this._version))')
    ts = insert_import(
        ts, 'import { KYANET_FORK_NOTE, kyanetVersionLabel } from "../kyanet-fork.main";'
    )
    write(root, rel, ts)


def patch_desktop_keep_scroll(root: Path) -> None:
    """Desktop: keep the list's rows (and scroll position) while the vault refreshes."""
    rel = "apps/desktop/src/vault/app/vault-v3/vault.component.html"
    html = read(root, rel)
    binding = '[loading]="refreshing || performingInitialLoad"'
    if html.count(binding) != 1:
        raise PatchError(f"{rel}: the list's loading binding was not found")
    # After an item is deleted or saved, the vault refreshes. Upstream then swaps the rows for
    # loading placeholders, which collapses the list and jumps back to the top. Showing the
    # placeholders only on the first load keeps the current rows until the new ones arrive.
    html = html.replace(binding, '[loading]="performingInitialLoad"')
    write(root, rel, html)


KYANET_HIGHLIGHT_SPEC = """    it("[kyanet patch] highlights the row of the open item", () => {
      renderRows();
      const open = signal<{ id: string } | null>({ id: "b" });
      TestBed.runInInjectionContext(() => kyanetTrackActiveCipher(open));
      fixture.detectChanges();

      const marked = fixture.nativeElement.querySelectorAll("bit-row [data-kyanet-active]");
      expect(marked).toHaveLength(1);
      expect(marked[0].closest("bit-row").textContent).toContain("Bank");

      open.set({ id: "a" });
      fixture.detectChanges();
      const moved = fixture.nativeElement.querySelectorAll("bit-row [data-kyanet-active]");
      expect(moved).toHaveLength(1);
      expect(moved[0].closest("bit-row").textContent).toContain("Amazon");

      kyanetShowNoActiveCipher();
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelectorAll("bit-row [data-kyanet-active]")).toHaveLength(0);
      open.set(null);
    });

"""


def patch_highlight_open_item(root: Path) -> None:
    """Vault items table: highlight the row of the item open in the side panel."""
    # The name cell (a column that cannot be hidden) carries a marker that the row styles off,
    # like the row's selection checkbox does upstream.
    html_rel = "libs/vault/src/components/vault-items-table/vault-items-table.component.html"
    html = read(root, html_rel)
    name_cell = '      *bitCellDef="table.columns.name; let row"\n'
    if html.count(name_cell) != 1:
        raise PatchError(f"{html_rel}: the name cell was not found")
    html = html.replace(
        name_cell,
        name_cell + '      [attr.data-kyanet-active]="kyanet.isActive(row) ? \'\' : null"\n',
    )
    write(root, html_rel, html)

    # A rendering test next to upstream's row tests, when they are still laid out as expected.
    spec_path = root / "libs/vault/src/components/vault-items-table/vault-items-table.component.spec.ts"
    anchor = '    it("runs itemAction from any data cell, not just the name button", () => {\n'
    if spec_path.exists():
        spec = spec_path.read_text(encoding="utf-8")
        if spec.count(anchor) == 1 and "function renderRows(" in spec:
            spec = spec.replace(anchor, KYANET_HIGHLIGHT_SPEC + anchor)
            spec = insert_import(
                spec,
                'import { kyanetShowNoActiveCipher, kyanetTrackActiveCipher } from "./kyanet-active-cipher";',
            )
            spec_path.write_text(spec, encoding="utf-8", newline="\n")

    row_rel = "libs/components/src/table/v2/bit-row.component.ts"
    row = read(root, row_rel)
    checked = '            "has-[[data-selection-input]:checked]:tw-bg-bg-brand-soft",\n'
    if row.count(checked) != 1:
        raise PatchError(f"{row_rel}: the selected-row style was not found")
    row = row.replace(
        checked,
        checked
        + "            // [kyanet patch] The row of the item open in the side panel. Tailwind puts\n"
        + "            // has-* rules after hover ones, so it stays while the pointer is over it.\n"
        + '            "has-[[data-kyanet-active]]:tw-bg-bg-brand-soft",\n',
    )
    write(root, row_rel, row)

    index_rel = "libs/vault/src/components/vault-items-table/index.ts"
    index = read(root, index_rel)
    index += (
        "// [kyanet patch]\n"
        "export { kyanetShowNoActiveCipher, kyanetTrackActiveCipher } from "
        '"./kyanet-active-cipher";\n'
    )
    write(root, index_rel, index)

    vault_rel = "apps/desktop/src/vault/app/vault-v3/vault.component.ts"
    vault = read(root, vault_rel)
    field = "  protected readonly cipher = signal<CipherView | null>(null);\n"
    if vault.count(field) != 1:
        raise PatchError(f"{vault_rel}: the open item's signal was not found")
    vault = vault.replace(
        field,
        field
        + "  // [kyanet patch] Highlights the open item's row in the list.\n"
        + "  protected readonly kyanetActiveCipher = kyanetTrackActiveCipher(this.cipher);\n",
    )
    drawer = "    this.activeDrawerRef = drawerRef;\n"
    if vault.count(drawer) != 1 or "formConfig: CipherFormConfig," not in vault:
        raise PatchError(f"{vault_rel}: the place where the side panel opens was not found")
    vault = vault.replace(
        drawer,
        drawer
        + '    // [kyanet patch] A new or cloned item has no row yet, so no row is highlighted.\n'
        + '    if (formConfig.mode === "add" || formConfig.mode === "clone") {\n'
        + "      kyanetShowNoActiveCipher();\n"
        + "    }\n",
    )
    vault_import = '} from "@bitwarden/vault";\n'
    if vault.count(vault_import) != 1:
        raise PatchError(f"{vault_rel}: the import from @bitwarden/vault was not found")
    vault = vault.replace(
        vault_import,
        vault_import
        + 'import { kyanetShowNoActiveCipher, kyanetTrackActiveCipher } from "@bitwarden/vault";\n',
    )
    write(root, vault_rel, vault)


def patch_clear_selection_label(root: Path) -> None:
    """Bulk actions bar: say in Japanese that the button clears the selection."""
    html_rel = "libs/components/src/bulk-actions-bar/bulk-actions-bar.component.html"
    html = read(root, html_rel)
    label = '{{ "clear" | i18n }}'
    if html.count(label) != 1:
        raise PatchError(f"{html_rel}: the clear button's label was not found")
    write(root, html_rel, html.replace(label, "{{ kyanetClearLabel }}"))

    ts_rel = "libs/components/src/bulk-actions-bar/bulk-actions-bar.component.ts"
    ts = read(root, ts_rel)
    field = "  private readonly i18nService = inject(I18nService);\n"
    if ts.count(field) != 1:
        raise PatchError(f"{ts_rel}: the i18n service was not found")
    ts = ts.replace(
        field,
        field
        + "  // [kyanet patch]\n"
        + "  protected readonly kyanetClearLabel = kyanetClearSelectionLabel(this.i18nService);\n",
    )
    ts = insert_import(
        ts, 'import { kyanetClearSelectionLabel } from "./kyanet-clear-selection-label";'
    )
    write(root, ts_rel, ts)


PATCHES = [
    ("copy new files", copy_new_files),
    ("autofill options: full URI and app labels", patch_autofill_options_view),
    ("cipher icon: icon custom field and app websites", patch_cipher_icon),
    ("icon component: favicon fallbacks", patch_icon_component),
    ("desktop: icon fetcher in the main process", patch_desktop_icon_fetcher),
    ("vault items table: Website, Updated, Created and Deleted columns", patch_vault_items_table),
    ("desktop: fork name in the title bar and About", patch_desktop_fork_marks),
    ("desktop: keep the scroll position when the vault refreshes", patch_desktop_keep_scroll),
    ("vault items table: highlight the open item", patch_highlight_open_item),
    ("bulk actions bar: clearer clear-selection label", patch_clear_selection_label),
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
