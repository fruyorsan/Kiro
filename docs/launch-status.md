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
- Global launch kit written (2 Jan 2027): [global-launch-kit.md](global-launch-kit.md)
  — Product Hunt, Show HN, Reddit, X, LinkedIn, Mastodon/Bluesky, itch.io, a full
  Dev.to/Medium article, directory blurbs, press pitches, a soft-launch week, D-day
  timeline (Tue 12 Jan 2027), and the SignPath reapply trigger. Stale "twelve themes"
  and missing paid-add-on disclosures fixed in [launch-copy.md](launch-copy.md).
- English vertical reels ready in `reels-global-en/` (also copied to `Downloads\`):
  `Kiro-2027-Global-Reels-EN.mp4` (~20 s, VO + music) and
  `Kiro-7sn-Theme-Loop-EN.mp4` (~8.4 s, no VO), with covers and captions in
  `reels-global-en/PAYLASIM-PAKETI-EN.md`.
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
2. Capture English UI screenshots (the current gallery is mostly Turkish) for the
   Product Hunt gallery and Reddit image posts; set the GitHub Social Preview to
   `docs/social-preview.png`. List is in [global-launch-kit.md](global-launch-kit.md)
   section 2.
3. Post the English reels on the Kiro accounts (TikTok / Reels / Shorts) in the
   18:00–21:00 TRT window — the account's own reach beats cold DMs (see
   outreach-log.md, rounds 1–2: 0 replies).
4. Soft launch (week of 4 Jan): Tauri Discord `#showcase`, r/coolgithubprojects,
   r/SideProject, Dev.to article. Collect feedback before the big day.
5. D-day, Tuesday 12 January 2027: Product Hunt + Show HN + X thread +
   r/desktopmods, then r/software, r/opensource, itch.io, press pitches. Copy and
   time slots are in [global-launch-kit.md](global-launch-kit.md). Read each
   community's self-promotion rule first; X, Reddit, Product Hunt and Hacker News
   logins were not present in the browser on 2 January, so a logged-in session is
   needed (or paste the copy manually).
6. Signing: SmartScreen still warns on the unsigned installer. See
   [SIGNING.md](SIGNING.md). Before any SignPath reapply, fix the outdated
   "no paid tier" wording in [signpath-application.md](signpath-application.md).

## Baseline for the launch (2 January 2027)

52 stars · 6 forks · 4 watchers · 8 contributors · 32 releases · 6,818 total
release-asset downloads · v1.20.51 published 1 Jan 2027 (313 downloads on day 1) ·
winget PR #517982 pending · 1 awesome-list PR merged, 6 open · 0 independent
articles/videos tracked.
