# Microsoft Store Submission Guide (Free Code Signing)

Publishing Kiro as an **MSIX** package in the Microsoft Store gives you **free automatic Authenticode code signing** from Microsoft — no OV/EV certificate purchase and no "Unknown Publisher" SmartScreen warning for Store installs.

## Cost
- **Individual developer registration:** **$0** (waived by Microsoft at <https://storedeveloper.microsoft.com>)
- **MSIX code signing:** **$0** (Microsoft re-signs the package automatically after certification)

## Step 1 — Register & Reserve App Name
1. Go to <https://storedeveloper.microsoft.com> and register an **Individual** developer account (personal Microsoft account + photo ID + mobile selfie verification).
2. In **Partner Center → Apps and games → New product → MSIX or PWA app**, reserve the app name (e.g. `Kiro` or `Kiro Desktop`).
3. Open **Product management → Product identity** and copy these three exact values:
   - `Package/Identity/Name`
   - `Package/Identity/Publisher` (starts with `CN=...`)
   - `Package/Properties/PublisherDisplayName`

## Step 2 — Build the Store-Compliant MSIX
The `ms-store` Cargo feature **disables the in-app self-updater** and Windows uninstall registry healing so the binary complies with Microsoft Store update policies:

```powershell
.\scripts\build-msix.ps1 `
  -IdentityName "<Package/Identity/Name>" `
  -Publisher "<Package/Identity/Publisher>" `
  -PublisherDisplayName "<PublisherDisplayName>"
```

This builds `src-tauri/target/release/kiro.exe` with `--features ms-store`, generates the required Store logo assets from `src-tauri/icons/icon.png`, and packs `packaging/msix/dist/Kiro_<version>.0_x64.msix` using the installed Windows SDK `makeappx.exe`.

*(Do **not** sign it yourself with a self-signed cert for Store upload — Microsoft Store re-signs it automatically during certification.)*

## Step 3 — Certification Tips (Important for `runFullTrust`)
- Position Kiro as a **customizable desktop companion** (dynamic notch, dock, music widget, live themes, notes, focus tools) — **avoid** wording like "replaces/patches Windows shell or explorer.exe".
- In the **Notes for certification** field, state clearly:
  - Kiro is open source (GPLv3, `https://github.com/fruyorsan/Kiro`).
  - `runFullTrust` is used because it is a Tauri/Rust desktop companion displaying an overlay notch, dock, media controls, and optional system info widgets.
  - All app updates for the Store build are delivered solely through the Microsoft Store (the GitHub self-updater is compiled out via `--features ms-store`).
  - Hiding the Windows taskbar is strictly optional and user-initiated; closing Kiro restores it.
- Keep **Privacy policy URL** set to `https://github.com/fruyorsan/Kiro/blob/main/PRIVACY.md`.

## Note on GitHub Releases vs. Store
- **Microsoft Store build** (`--features ms-store`): signed for free by Microsoft, updated by Microsoft Store.
- **GitHub Releases `.exe`** (default build): keeps the built-in Tauri updater; stays unsigned until SignPath Foundation accepts Kiro (reapply after hitting ~100–150+ stars & winget merge) or a certificate is purchased.
