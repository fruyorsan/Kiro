# Launch status

Where the global launch stands, what is already done and what is waiting on a
human. Copy lives in [launch-copy.md](launch-copy.md); who was contacted and
what came back lives in [outreach-log.md](outreach-log.md).

## Done

- Download site live at <https://fruyorsan.github.io/Kiro/>.
- Press kit in [PRESS.md](../PRESS.md); launch copy for HN, Reddit, Product
  Hunt, X and DMs in [launch-copy.md](launch-copy.md).
- README in English, 20 GitHub topics, promo video embedded at the top.
- GitHub Discussions enabled, with a welcome thread:
  <https://github.com/fruyorsan/Kiro/discussions/12>
- SEO & AI-search discoverability files live on GitHub Pages (`robots.txt`,
  `sitemap.xml`, `llms.txt`, JSON-LD `softwareVersion`).
- Repository description refreshed for global discovery (v1.20.49).
- winget manifest for 1.20.41 generated and validated
  (`packaging/winget/manifests/f/fruyorsan/Kiro/1.20.41`), submitted as
  <https://github.com/microsoft/winget-pkgs/pull/517982>.
  The first attempt (1.10.7) was closed because the manifest pointed at
  `Kiro_<v>_x64-setup.exe`, which is not an asset: Tauri names the bundle
  `kiro_<v>_x64-setup.exe` (lowercase). `scripts/winget-manifest.mjs` is fixed.

## Waiting on review

- winget PR #517982 — updated 2027-01-02 with `PrivacyUrl` (`PRIVACY.md`) and
  redundant `DisplayVersion` removed per moderator feedback; waiting on re-validation
  and approval/merge. After merge, update PRESS.md "Package managers" from pending
  to `winget install fruyorsan.Kiro`.
- Awesome-list PRs (Kiro at **52 stars** as of 2027-01-02):
  - **MERGED:** `jaywcjlove/awesome-rust-apps`: <https://github.com/jaywcjlove/awesome-rust-apps/pull/139> (merged 2026-12-31)
  - Open: `rust-unofficial/awesome-rust` (62k+ stars, System tools): <https://github.com/rust-unofficial/awesome-rust/pull/3372>
  - Open: `0PandaDEV/awesome-windows` (3.3k+ stars, Customization): <https://github.com/0PandaDEV/awesome-windows/pull/431>
  - Open: `fosslife/awesome-ricing`: <https://github.com/fosslife/awesome-ricing/pull/109> (4.6k+ stars, Bars/Panels/Widgets)
  - Open: `chrysler-stone/awesome-tauri-apps`: <https://github.com/chrysler-stone/awesome-tauri-apps/pull/183>
  - Open: `shrink-glitch/Awesome-Rust-Apps-for-Windows`: <https://github.com/shrink-glitch/Awesome-Rust-Apps-for-Windows/pull/45>
  - Open: `TaKO8Ki/awesome-alternatives-in-rust`: <https://github.com/TaKO8Ki/awesome-alternatives-in-rust/pull/207> (4.2k+ stars, Utilities → Windows Taskbar)
- Not eligible / closed:
  - `tauri-apps/awesome-tauri` no longer accepts application submissions.
  - `luong-komorebi/Awesome-Linux-Software` and `inputsh/awesome-linux` are archived.

## Next (needs the owner, cannot be done from a commit)

1. Sign in to directories that block anonymous/automated submissions:
   - OpenAlternative (`https://openalternative.co/submit` — login required)
   - Softpedia (`https://www.softpedia.com/user/submit.php` — Cloudflare check)
   - AlternativeTo (`https://alternativeto.net/` — login required)
   - MajorGeeks (`submit_a_file.html` returned empty; check current contact route)
2. Cut a 15-second vertical clip from the 28-second promo: taskbar → notch,
   game going fullscreen and the notch stepping aside, one theme change.
3. Post the clip on the Kiro accounts (TikTok / Reels / Shorts) — the account's
   own reach beats cold DMs (see outreach-log.md, rounds 1–2: 0 replies).
4. Soft launch: Tauri Discord `#showcase`, r/coolgithubprojects, r/SideProject.
   Collect feedback before the big day.
5. Big day, same day, same clip: Show HN, Product Hunt, r/desktopmods and
   r/software (Linux: r/unixporn). Read each community's self-promotion rule
   first.
6. Signing: SmartScreen still warns on the unsigned installer. See
   [SIGNING.md](SIGNING.md).
