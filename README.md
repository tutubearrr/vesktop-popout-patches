# Vesktop Popout Patches

Channel popout windows for [Vesktop](https://github.com/Vencord/Vesktop) that actually behave like a chat window: no server rail, no channel sidebar, no member list, working voice, and the right channel every time.

Two pieces:

| Piece | Layer | What it does |
| --- | --- | --- |
| `plugins/miniChat` | Vencord renderer plugin | Toolbar button + right-click "Pop Out Channel", per-channel window name, channel resolved from `ChannelStore` at click time |
| `scripts/patch_asar.py` | Vesktop main process (`app.asar`) | Allows `/channels/...` popout URLs, gives popouts real `webPreferences` (preload), injects chat-only CSS |

Tested on Vesktop 1.6.9 (Electron, Windows x64 portable) with Vencord 1.15.17.

## Why this exists

Vesktop creates popout windows from `DEFAULT_POPOUT_OPTIONS` in `src/main/utils/popout.ts`, and that object has **no `preload`**:

```ts
webPreferences: {
    nodeIntegration: false,
    contextIsolation: true
}
```

Consequences:

1. **No Vencord in popouts.** The Vencord preload never runs there, so renderer-side plugins (MiniChat, FocusMode, anything CSS-based) do nothing inside a popout.
2. **Voice crashes.** Discord's voice runtime expects the IPC bridge and media-device patches that the preload normally installs. Joining voice from a popout throws on `undefined` and the renderer dies.
3. **`/channels/...` popouts are denied.** The window-open handler only allows pathname `/popout`, so a plugin that opens a full channel URL gets a blank window.

The fix lives in the main process, where `webContents.insertCSS()` works in *any* window regardless of preload.

## The three asar patches

`scripts/patch_asar.py` applies these to the extracted `dist/js/main.js`, asserts each pattern is unique, and is idempotent:

1. **Allow `/channels` popouts**
   `o==="/popout"` → `(o==="/popout"||o.startsWith("/channels"))`
2. **Popout `webPreferences`**
   `webPreferences:{nodeIntegration:!1,contextIsolation:!0}` →
   `webPreferences:{nodeIntegration:!1,contextIsolation:!0,sandbox:!0,devTools:!0,spellcheck:!0,backgroundThrottling:!1,preload:require("path").join(__dirname,"preload.js")}`
3. **Chat-only CSS injection** in the popout setup function (`jE` in 1.6.9, minified name changes per release):
   hooks `did-finish-load` and `did-navigate-in-page` (Discord lazy-mounts the layout, one `insertCSS()` at creation is not enough) and hides `guilds_`, `sidebarList_`/`sidebarListRounded_`/`panels_`, `members_`/`memberList_`/`membersWrap_`.

Applying the script to a stock 1.6.9 `main.js` reproduces the reference build byte-for-byte.

## Usage

### 1. Build the Vencord plugin

Put `plugins/miniChat` into a Vencord checkout at `src/plugins/miniChat`, then `pnpm build`. Vencord injects into Vesktop from the user data directory, not from `resources/`:

- Portable: `Data/sessionData/vencordFiles/` (with a `package.json` containing `{}`)
- Installed: the equivalent `sessionData/vencordFiles/` under the Vesktop data dir

If you put the build in `resources/vencordFiles/` instead, Vesktop silently downloads stock Vencord on first run and your plugin disappears.

### 2. Patch `app.asar`

```bash
npx @electron/asar extract resources/app.asar /tmp/asar_work
python3 scripts/patch_asar.py /tmp/asar_work
npx @electron/asar pack /tmp/asar_work resources/app.asar
python3 scripts/verify_asar.py <original app.asar> resources/app.asar
```

`verify_asar.py` parses the asar header directly (no `npx` needed) and checks the entry set plus the patch markers.

### 3. Ship

Main-bundle-only changes do not need the full 150 MB portable zip. A patch zip with just `app.asar` at the root plus the `vencordFiles/` build is ~5 MB: close Vesktop, replace the files, relaunch. Login state and `Data/` stay intact.

## Caveats

- **Disable Vesktop auto-update.** Any update overwrites `app.asar`.
- **Minified names shift between releases.** The script matches on function *bodies*, not names, and aborts loudly instead of half-patching.
- **Vencord never runs in popouts** unless patch 2 is applied, because the popout gets its own `webPreferences`.
- Re-run `patch_asar.py` after every Vesktop update.

## License

MIT. Not affiliated with Vencord or Vesktop.
