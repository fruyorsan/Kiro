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
- winget manifest for 1.20.41 generated and validated
  (`packaging/winget/manifests/f/fruyorsan/Kiro/1.20.41`), submitted as
  <https://github.com/microsoft/winget-pkgs/pull/517982>.
  The first attempt (1.10.7) was closed because the manifest pointed at
  `Kiro_<v>_x64-setup.exe`, which is not an asset: Tauri names the bundle
  `kiro_<v>_x64-setup.exe` (lowercase). `scripts/winget-manifest.mjs` is fixed.

## Waiting on review

- winget PR #517982 — CLA comment posted by `fruyorsan`; needs the CLA bot to
  clear `Needs-CLA`, then the validation pipeline install in a VM, then a
  moderator merge. After merge, update PRESS.md "Package managers" from
  pending to `winget install fruyorsan.Kiro`.

## Next (needs the owner, cannot be done from a commit)

1. Cut a 15-second vertical clip from the 28-second promo: taskbar → notch,
   game going fullscreen and the notch stepping aside, one theme change.
2. Post the clip on the Kiro accounts (TikTok / Reels / Shorts) — the account's
   own reach beats cold DMs (see outreach-log.md, rounds 1–2: 0 replies).
3. Soft launch: Tauri Discord `#showcase`, r/coolgithubprojects, r/SideProject.
   Collect feedback before the big day.
4. Big day, same day, same clip: Show HN, Product Hunt, r/desktopmods and
   r/software (Linux: r/unixporn). Read each community's self-promotion rule
   first.
5. Listings: `awesome-tauri`, AlternativeTo, Softpedia, MajorGeeks.
6. Signing: SmartScreen still warns on the unsigned installer. See
   [SIGNING.md](SIGNING.md).
