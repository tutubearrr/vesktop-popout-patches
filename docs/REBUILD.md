# Rebuild notes

Full pipeline used to produce the reference build (Vesktop 1.6.9 portable + Vencord 1.15.17).

## Inputs

- Vesktop release zip (`vesktop-win.zip`), Electron app with `resources/app.asar`
- Vencord source checkout matching the shipped Vencord version

## Steps

1. Unpack the Vesktop zip, `npx @electron/asar extract resources/app.asar asar_work`.
2. Copy `plugins/miniChat` into `Vencord/src/plugins/miniChat`, `pnpm build`.
3. Copy the Vencord build output into `Data/sessionData/vencordFiles/` (portable layout) plus a `package.json` with `{}`.
4. `python3 scripts/patch_asar.py asar_work`
5. `npx @electron/asar pack asar_work resources/app.asar`
6. `python3 scripts/verify_asar.py <original app.asar> resources/app.asar`
7. Repack the portable zip, skipping `.map` files:

```python
import os, zipfile
src = "extracted"
with zipfile.ZipFile("vesktop-portable.zip", "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for f in files:
            if f.endswith(".map"):
                continue
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, src))
```

## Patch-only zip

When only `app.asar` and the Vencord bundle changed, ship:

```
app.asar
vencordFiles/...
```

User flow: close Vesktop, replace both, relaunch.

## Verification checklist

- `python3 scripts/patch_asar.py` on a fresh extract reproduces the same `main.js` as the reference build (byte compare).
- `verify_asar.py` reports identical entry set and all markers OK.
- Popout opens the channel you clicked, hides rail/sidebar/members, and voice joins without crashing.
- Right-click a *message*: no "Pop Out Channel" entry (menu detection is locale-independent: it rejects menus containing `Copy Text`, `Add Reaction`, `Save Media`, `Copy Message Link`, `Reply`).
- Open two popouts for two channels: each window shows its own channel (per-channel `frameName`).

## Pitfalls

- Stale `Data/` directory wins over a freshly extracted `resources/`. Delete the old extracted folder before re-extracting.
- Popout CSS injected once at window creation does not stick; Discord mounts the layout later. Hook `did-finish-load` and `did-navigate-in-page`.
- `webContents.insertCSS()` is a main-process API and works in windows without a preload. Renderer-side CSS from a plugin can never reach a popout that has no Vencord preload.
- Do not hardcode the minified function name; match the body.
