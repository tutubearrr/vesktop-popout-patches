#!/usr/bin/env python3
"""Apply the Vesktop popout patches to an extracted app.asar tree.

Tested against Vesktop 1.6.9 (Electron) on Windows x64. Idempotent: running it
twice is a no-op. Any pattern that does not match aborts the run, so a Vesktop
update can never leave you with a half-patched bundle.

Usage:
    python patch_asar.py <path-to-extracted-asar-dir>
    python patch_asar.py <path-to-main.js>
"""
import re
import sys
from pathlib import Path

POPOUT_CSS = (
    '[class*="guilds_"]{width:0!important;min-width:0!important;flex-basis:0!important;'
    'overflow:hidden!important;opacity:0!important;pointer-events:none!important}'
    '[class*="sidebarList_"],[class*="sidebarListRounded_"],[class*="panels_"]{display:none!important}'
    '[class*="members_"],[class*="memberList_"],[class*="membersWrap_"]{display:none!important}'
)

# 1. Allow popout windows whose URL is /channels/... (not only /popout).
#    Parentheses matter: without them `&&` binds tighter than `||` and the
#    host check only applies to the /popout branch.
P1_OLD = 'o==="/popout"'
P1_NEW = '(o==="/popout"||o.startsWith("/channels"))'

# 2. Give popout windows the same webPreferences as the main window.
#    preload => Vencord runs in popouts and voice no longer crashes on join.
P2_OLD = 'webPreferences:{nodeIntegration:!1,contextIsolation:!0}'
P2_NEW = (
    'webPreferences:{nodeIntegration:!1,contextIsolation:!0,sandbox:!0,devTools:!0,'
    'spellcheck:!0,backgroundThrottling:!1,preload:require("path").join(__dirname,"preload.js")}'
)

# 3. Inject chat-only CSS from the main process (popouts have no Vencord preload
#    of their own to do it renderer-side). Function name is minified, so match
#    the body and reuse whatever name it currently has.
P3_RE = re.compile(
    r'function (\w+)\(e,t\)\{e\.setMenuBarVisibility\(!1\),Di\.set\(t,e\),'
    r'e\.webContents\.setWindowOpenHandler\(\(\{url:r\}\)=>Pi\(r\)\),'
    r'e\.once\("closed",\(\)=>\{e\.removeAllListeners\(\),Di\.delete\(t\)\}\)\}'
)


def inject_css(name: str) -> str:
    css = POPOUT_CSS
    return (
        f'function {name}(e,t){{e.setMenuBarVisibility(!1),Di.set(t,e),'
        f'e.webContents.setWindowOpenHandler(({{url:r}})=>Pi(r)),'
        f'e.webContents.on("did-finish-load",()=>{{e.webContents.insertCSS(`{css}`).catch(()=>{{}})}}),'
        f'e.webContents.on("did-navigate-in-page",()=>{{e.webContents.insertCSS(`{css}`).catch(()=>{{}})}}),'
        f'e.once("closed",()=>{{e.removeAllListeners(),Di.delete(t)}})}}'
    )


def find_main_js(arg: str) -> Path:
    p = Path(arg)
    if p.is_file():
        return p
    for rel in ("dist/js/main.js", "dist/main/main.js"):
        cand = p / rel
        if cand.is_file():
            return cand
    sys.exit(f"main.js not found under {p} (looked in dist/js and dist/main)")


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    path = find_main_js(sys.argv[1])
    js = path.read_text(encoding="utf-8")
    changed = []

    if P1_NEW in js:
        print("patch 1 (allow /channels popouts): already applied")
    else:
        assert js.count(P1_OLD) == 1, f'pattern "{P1_OLD}" not unique/found - Vesktop version changed?'
        js = js.replace(P1_OLD, P1_NEW)
        changed.append("1")
        print("patch 1 (allow /channels popouts): applied")

    if "preload:require(\"path\").join(__dirname,\"preload.js\")" in js:
        print("patch 2 (popout webPreferences): already applied")
    else:
        assert js.count(P2_OLD) == 1, f'pattern "{P2_OLD}" not unique/found - Vesktop version changed?'
        js = js.replace(P2_OLD, P2_NEW)
        changed.append("2")
        print("patch 2 (popout webPreferences): applied")

    if 'did-navigate-in-page' in js:
        print("patch 3 (popout CSS injection): already applied")
    else:
        m = P3_RE.search(js)
        assert m, "popout setup function not found - Vesktop version changed?"
        js = js[: m.start()] + inject_css(m.group(1)) + js[m.end():]
        changed.append("3")
        print(f"patch 3 (popout CSS injection): applied to function {m.group(1)}")

    if changed:
        path.write_text(js, encoding="utf-8")
        print(f"wrote {path} (patches: {', '.join(changed)})")
    else:
        print(f"nothing to do: {path} already patched")
    return 0


if __name__ == "__main__":
    sys.exit(main())
