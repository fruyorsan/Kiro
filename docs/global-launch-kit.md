# Global launch kit — Kiro Taskbar

_As of 2 January 2027 · v1.20.51 · English copy for every outside channel._

**Baseline (2 Jan 2027):** 52 stars · 6 forks · 8 contributors · 32 releases ·
6,818 total release-asset downloads · winget PR
[microsoft/winget-pkgs#517982](https://github.com/microsoft/winget-pkgs/pull/517982) pending ·
1 awesome-list PR merged, 6 open · SignPath Foundation application declined once for
lack of public visibility ([signpath-application.md](signpath-application.md)).

The goal of this launch is not vanity metrics. It is the list SignPath named:
**independent mentions and discussions, stars/forks, outside contributors, a merged
winget package, and downloads.** Everything below is written for that.

---

## 0. Non-negotiable rules

1. **Disclose the maker and the paid add-ons in every post.** The core is GPLv3 and
   free; 8 seasonal themes are free; 15 premium themes and the pet pack are optional
   one-time purchases; J.A.R.V.I.S. has 1 free hour/day, unlimited with Lifetime.
   Never say "nothing to buy", "no paid tier" or "100% free with no extras" again.
   Communities forgive a paid add-on; they do not forgive hiding it.
2. **No vote rings, no bought stars, no alt accounts, no star-for-star threads.**
   SignPath reads the repository; a spike of empty accounts is worse than 52 real ones.
3. **Never ask for upvotes on Hacker News.** "Please upvote" gets a post killed there.
   On Product Hunt, share the page link, not a vote plea.
4. **Post natively.** Upload the video/image to each platform; never post a link-only
   post in a subreddit that removes them. One link per post unless the rules ask for
   the link in the body.
5. **Read the rules of each subreddit on the day you post.** They change, and a removed
   post counts against the account. When unsure, message the moderators first.
6. **Be present for 24 hours.** A launch post with the maker replying to every comment
   is the whole difference between a thread that lives and one that dies.
7. **Always write "Kiro Taskbar", never just "Kiro".** Amazon's Kiro IDE dominates the
   name in search. Put this line in posts where the name is new:
   "Independent project, not affiliated with Amazon Kiro IDE."
8. **Do not claim code signing.** Kiro is unsigned until the first SignPath-signed
   installer actually ships.

**The one link:** `https://github.com/fruyorsan/Kiro` (downloads page:
`https://fruyorsan.github.io/Kiro/`).

---

## 1. Positioning

**One line**
> Your taskbar, replaced by a notch and a dock.

**Fifty words**
> Kiro Taskbar is a free, open-source Windows 10/11 and Linux shell. A spring-animated
> notch holds music with synced lyrics, controls, widgets and AI; a dock mirrors your
> pinned apps; and when a game goes fullscreen the whole thing steps aside at the OS
> level so the game keeps its frames.

**Three hooks — pick the one that matches the room**

| Hook | For | Line |
| --- | --- | --- |
| Visual | Instagram, TikTok, X, Product Hunt, r/desktopmods | "I deleted my Windows taskbar and replaced it with a notch and a dock." |
| Technical | Hacker News, r/rust, r/tauri, Dev.to | "When a game goes fullscreen, Kiro steps aside at the OS level: appbar unregistered, its windows hidden, game priority raised, everything reverted on exit. No DLL injection, no game memory access." |
| Value | r/software, AlternativeTo, itch.io, press | "A free, GPLv3, no-telemetry taskbar replacement with 23 themes, seven AI providers, a built-in audio mixer and a QR phone bridge. Optional premium themes and pets fund it." |

**Current facts to quote (v1.20.51, 1 Jan 2027)**
- Windows 10/11 and Linux; built with Rust, Tauri, React, TypeScript.
- Notch: music with synced lyrics and a free fullscreen animated lyrics mode, reorderable
  Control Center, clock, calendar, notes, file shelf, Pomodoro/breathing, widgets.
- Desktop widgets + **Audio Mixer** (per-app volume, mute-all, output switching; Lifetime
  adds Smart Audio Scenes).
- Dock: mirrors real pinned apps, live window previews, attention dots, search/pin.
- Appearance: 4 surface styles (solid, frosted, liquid glass, Material You), 23 seasonal
  themes (8 free, 15 optional premium), custom accent/opacity/mascot.
- AI: 7 providers — Claude, ChatGPT, Gemini, OpenRouter, Groq, DeepSeek, Mistral — plus
  **J.A.R.V.I.S. (Beta)** voice/text assistant in the notch (1 h/day free).
- **Kiro Drop**: QR code → phone sends files/text both ways over local Wi-Fi, free; Kiro
  Drop Cloud (AES-256 rooms + universal clipboard) with Lifetime.
- **FPS Boost**: for fullscreen games it raises priority, clears throttling, mutes toasts
  and hides its own windows at the OS level, then reverts. No injection, no game edits.
- 10 full UI languages. No telemetry, no account, no analytics.
- Pricing: free GPLv3 core; premium themes and Kiro Pets are one-time purchases; Kiro
  Themes Lifetime bundle (₺199 / ~$4.99 sale at time of writing) adds every premium
  theme, every pet, unlimited J.A.R.V.I.S., Kiro Boost+, Kiro Remote and Kiro Drop Cloud.

---

## 2. Assets

**Already ready**

| Asset | Path |
| --- | --- |
| Main global reel, ~20 s, 1080×1920, English VO + music | `reels-global-en/Kiro-2027-Global-Reels-EN.mp4` (copy in `Downloads\`) |
| Theme loop reel, ~8.4 s, English captions, no VO | `reels-global-en/Kiro-7sn-Theme-Loop-EN.mp4` (copy in `Downloads\`) |
| Reel covers, 1080×1920 | `reels-global-en/cover-reel1-2027-global-en.png`, `cover-reel2-7sn-loop-en.png` |
| Long promo, ~70 s, 1080p | `Kiro-Promo-v10-GitHub.mp4` (check current version in repo `marketing/youtube/`) |
| **English 1920×1080 stills, ready to post** (extracted from `Kiro-Promo-v10-GitHub.mp4`, English overlay text) | `marketing/global-launch/`: `01-control-center.png`, `02-focus-pomodoro.png`, `03-fullscreen-lyrics.png`, `04-kiro-drop-qr.png`, `05-ai-in-notch.png`, `06-notes-dock.png`, `07-fps-boost.png`, `08-themes.png`, `09-end-card.png` |
| Product Hunt 240×240 thumbnail | `marketing/global-launch/ph-thumb-240.png` |
| Screenshots (WebP, Turkish UI) | `docs/screenshots/` (use for the repo/README; not as the first global gallery images) |
| Logo / social card | `docs/logo.png`, `docs/social-preview.png` |
| Press kit | `PRESS.md` |

**Before launch day**

- The `marketing/global-launch/` stills are the English gallery for Product Hunt,
  Reddit image posts and press mail. Gallery order: `01` Control Center → `03`
  Fullscreen lyrics → `07` FPS Boost → `08` Themes → `04` Kiro Drop → `05` AI in the
  notch → `02` Focus → `06` Notes → `09` end card. `ph-thumb-240.png` is the square
  Product Hunt thumbnail.
- Optional polish: switch Kiro to English and capture native English UI screenshots
  (clean desktop hero, J.A.R.V.I.S. panel, Audio Mixer widget, dock window previews).
  The promo stills carry the launch until then.
- **Set the GitHub repo Social Preview** to `docs/social-preview.png`
  (Settings → General → Social preview).

---

## 3. D-day — Tuesday 12 January 2027

Why Tuesday: Product Hunt resets at midnight PT, HN is strongest Tuesday–Thursday
morning ET, and Reddit desktop traffic peaks mid-week. Soft-launch posts run the week
before (section 5). All times below are **TRT (UTC+3)** with ET/PT in brackets.

| Time (TRT) | What | Where | Who |
| --- | --- | --- | --- |
| 11:00 (00:01 PT) | Product Hunt listing goes live; post the maker comment immediately | Product Hunt | Owner (needs login) |
| 12:00–15:00 | Reply to every PH comment; share the PH link on X/LinkedIn (no vote-begging) | PH / X / LinkedIn | Owner |
| 16:00 (08:00 ET) | **Show HN** post; then stay in the thread | Hacker News | Owner (needs login) |
| 16:15 | X launch thread with the 20 s reel natively attached | X | Owner |
| 17:00 (09:00 ET) | r/desktopmods post — video upload, link in first comment if rules require | Reddit | Owner |
| 18:00–21:00 | Global peak window: post the reel on Instagram / TikTok / YouTube Shorts; reply everywhere | Social | Owner |
| 19:00 (11:00 ET) | r/coolgithubprojects + r/SideProject (text post) | Reddit | Owner |
| 21:00+ | r/opensource, then Dev.to article; continue replying | Reddit / Dev.to | Owner |
| Next morning | r/software (if rules allow), itch.io page, press emails in two batches | — | Owner |
| D+1 evening | Post a short "launch recap / thank you / what I learned" — no numbers bragging if they are small; share the feedback received | X, Reddit, GitHub Discussions | Owner |

Space subreddit posts by at least 6–12 hours. Do not drop the same link in six subs in one
hour; that pattern gets accounts flagged as spammers.

---

## 4. Channel copy

### 4.1 Product Hunt

- **Name:** Kiro Taskbar
- **Tagline (51/60):** `Replace the Windows taskbar with a notch and a dock`
- **Topics:** Windows, Open Source, Desktop Customization, Productivity, AI
- **Pricing:** Free · optional paid add-ons (be explicit in the description)
- **Description:**

  > Kiro Taskbar replaces the Windows taskbar with a spring-animated notch and a dock:
  > synced lyrics, 23 seasonal themes, desktop widgets, an audio mixer, seven AI
  > providers and a J.A.R.V.I.S.-style voice assistant. When a game goes fullscreen it
  > steps aside at the OS level and boosts the game. Free and open source (GPLv3) for
  > Windows 10/11 and Linux — no telemetry, no account. Optional premium themes and
  > pets are one-time purchases that fund the weekly releases.

- **Gallery order (first image is the thumbnail — use a clean 16:10 English hero):**
  1. Desktop hero, notch closed + dock, Snow & Ice theme.
  2. Control Center open.
  3. Fullscreen animated lyrics.
  4. J.A.R.V.I.S. panel.
  5. Audio Mixer + widgets.
  6. Kiro Drop QR panel.
  7. FPS Boost settings.
  8. Theme collage.
- **First (maker) comment — post it immediately:**

  > Hey Product Hunt 👋 I'm Furkan, the solo developer behind Kiro Taskbar.
  >
  > I built it because the stock Windows taskbar was costing frames in fullscreen games
  > and I wanted a desktop that felt like mine. It grew into a notch + dock shell:
  > music with synced lyrics, a reorderable Control Center, widgets and an audio mixer,
  > 23 seasonal themes, AI in the notch, and a QR bridge to your phone.
  >
  > The part I'm most proud of: when a game goes fullscreen, Kiro hides itself at the
  > OS level, raises the game's priority and reverts everything on exit — no DLL
  > injection, no game memory access.
  >
  > Kiro is GPLv3 and free. 8 themes, lyrics, the dock, AI with your own key and the
  > core shell cost nothing; optional premium themes/pets and cloud extras are one-time
  > purchases that fund development. No telemetry, no account, works on Windows 10/11
  > and Linux.
  >
  > Source and downloads: https://github.com/fruyorsan/Kiro
  > I'll be here all day — happy to answer anything about the Rust/Tauri internals,
  > the fullscreen path, the Linux version or the AI features.

- **FAQ comment to add once questions repeat:**

  > Quick answers:
  > • Price: free GPLv3 core; optional premium themes + pet pack are one-time buys.
  > • Privacy: no telemetry, no analytics, no account. AI calls go straight from your
  >   machine to the provider whose key you entered.
  > • Games: no injection, anti-cheat processes untouched; everything reverts on exit.
  > • Platforms: Windows 10/11 and Linux (AppImage, .deb). Built with Rust + Tauri.
  > • Not affiliated with Amazon Kiro IDE.

- **Checklist:** PH account logged in; listing scheduled or published for 00:01 PT;
  gallery images English; first comment ready in clipboard; maker replies within an hour
  to every comment; share the PH page URL on X/LinkedIn/status — never "upvote for upvote".

### 4.2 Hacker News — Show HN

Post 16:00–19:00 TRT (08:00–11:00 ET), Tuesday–Thursday. One post, ever, for this launch.

**Title (58 chars):** `Show HN: Kiro Taskbar – a Windows shell replacement in Rust`

**Body:**

> I wanted the Windows taskbar to stop costing frames in fullscreen games, so I replaced
> it. Kiro Taskbar is a Tauri app (Rust backend, React/TS frontend): a notch and a dock
> instead of the taskbar, 23 seasonal themes, desktop widgets, an audio mixer, and an AI
> panel that talks to Claude, ChatGPT, Gemini, OpenRouter, Groq, DeepSeek or Mistral with
> your own key. It also runs on Linux.
>
> The part I care about is the fullscreen path. When a game goes fullscreen, Kiro
> unregisters its appbar and hides its always-on-top windows at the OS level, raises the
> game's process and memory priority, clears EcoQoS throttling and mutes toast
> notifications — then reverts all of it on exit. It never injects a DLL and never opens
> the game's memory, so anti-cheat processes are left alone.
>
> The core is GPLv3 and free. Optional theme/pet packs and cloud extras are paid one-time
> add-ons; the store client is part of the same GPL source. No telemetry, no account.
>
> Source: https://github.com/fruyorsan/Kiro — installers: https://fruyorsan.github.io/Kiro/
>
> Independent project, not affiliated with Amazon Kiro IDE. I'll be around to answer
> questions about the Windows appbar/Shell integration, Tauri packaging, or anything
> else.

**Rules:** say "Show HN", link the repo, no signup wall, no vote plea, answer every
technical question with specifics. If it gets no traction, do not repost the same day.

### 4.3 Reddit

Use Reddit's native image/video upload for visual posts. Disclose you are the developer
in the first line and in the flair where the sub offers one.

**r/desktopmods** — video post with the 20 s reel or a screen capture, then:

> **Title:** I built a taskbar replacement that steps aside when a game goes fullscreen (open source, Rust)
>
> I'm the developer of Kiro Taskbar. It replaces the Windows taskbar with a
> spring-animated notch and a dock:
>
> - **Notch:** music with synced lyrics (+ a free fullscreen lyrics mode), reorderable
>   Control Center, calendar, notes, file shelf, Pomodoro, widgets and an audio mixer.
> - **Dock:** mirrors your real pinned apps and order, with live window previews.
> - **Themes:** 4 surface styles and 23 seasonal themes — 8 free, 15 optional premium.
> - **AI:** seven providers (Claude/ChatGPT/Gemini/OpenRouter/Groq/DeepSeek/Mistral) and
>   a J.A.R.V.I.S.-style voice assistant in the notch.
> - **Fullscreen:** raises the game's priority, clears throttling, mutes toasts, hides
>   Kiro at the OS level, reverts on exit. No injection, anti-cheat left alone.
> - **Phone:** Kiro Drop QR — send files and clipboard both ways over local Wi-Fi, free.
>
> GPLv3, no telemetry, no account. Windows 10/11 and Linux.
> Source + download: https://github.com/fruyorsan/Kiro
> Feedback welcome — especially from people running it on multi-monitor or Linux.

**r/software** —

> **Title:** Kiro Taskbar – open-source Windows shell replacement (notch + dock + 23 themes)
>
> Kiro Taskbar is a free, GPLv3 taskbar replacement for Windows 10/11 (and Linux). It
> swaps the taskbar for a dynamic-island-style notch and a dock: music with synced
> lyrics, Control Center, desktop widgets, an audio mixer, 23 seasonal themes, seven AI
> providers in the notch, a QR phone bridge, and an FPS boost that steps aside for
> fullscreen games. No telemetry, no account. The core is free; 8 themes ship free, with
> optional one-time premium theme/pet packs.
>
> Source and installers: https://github.com/fruyorsan/Kiro

**r/coolgithubprojects** —

> **Title:** Kiro Taskbar – a Rust/Tauri Windows shell replacement: notch, dock, 23 themes, AI in the notch (GPLv3)
>
> Repo: https://github.com/fruyorsan/Kiro
>
> Replaces the Windows taskbar with a notch and a dock. Rust + Tauri + React, GPLv3,
> Windows 10/11 + Linux. Music with synced lyrics and fullscreen lyrics, reorderable
> Control Center, widgets, audio mixer, 23 seasonal themes, 7 AI providers + J.A.R.V.I.S.
> voice assistant, QR phone file drop, and a fullscreen game mode that unregisters the
> appbar and hides its windows at the OS level before reverting on exit.
>
> No telemetry, no account. Free core; optional paid theme/pet packs and cloud extras.
> 32 releases so far, built by GitHub Actions. Would love feedback on the code and the
> Linux build.

**r/SideProject** —

> **Title:** I built a free, open-source Windows shell: a notch and a dock instead of the taskbar
>
> I got tired of the stock taskbar eating frames in fullscreen games, so I built Kiro
> Taskbar in Rust + Tauri. It is now a full desktop shell: notch + dock, 23 seasonal
> themes, synced lyrics, widgets, audio mixer, AI in the notch, QR phone transfer, and a
> fullscreen game mode that gets out of the way automatically.
>
> About two months in: 32 releases, GPLv3, no telemetry. The core is free; optional
> premium themes/pets and cloud features are one-time purchases that fund development.
> The thing I'm stuck on is distribution — the Windows installer is unsigned, so
> SmartScreen warns on first run. Would love feedback on the product and on how you'd
> get past that.
>
> https://github.com/fruyorsan/Kiro

**r/opensource** —

> **Title:** Kiro Taskbar — GPLv3 Windows/Linux shell replacement (notch + dock), looking for feedback and PRs
>
> https://github.com/fruyorsan/Kiro
>
> Free GPLv3 taskbar replacement written in Rust/Tauri. Notch + dock, 23 seasonal themes,
> 7 AI providers + local voice assistant, QR phone drop, audio mixer, FPS boost for
> fullscreen games. Windows 10/11 + Linux, GitHub Actions release pipeline, 32 releases,
> 8 full UI languages.
>
> Honest disclosure: the core is free; premium theme/pet packs and cloud extras are paid
> one-time add-ons that fund development. The store client and app source are GPLv3.
> Issues, Linux testing and theme contributions are welcome.

**r/rust** — only if the current rules allow project posts (they are strict):

> **Title:** Kiro Taskbar: a Tauri/Rust Windows shell replacement that unregisters its appbar when a game goes fullscreen
>
> Body: focus on the internals — Rust backend, Tauri webview for the notch/dock UI, Win32
> appbar registration/unregistration, process priority and EcoQoS handling, why the
> windows are hidden at the OS level instead of injected. Include the repo link and the
> GPLv3 + optional paid add-ons disclosure. Ask for feedback on the Rust architecture.

**r/unixporn** — Linux only, image post, strict title and details-comment rules:

> **Title:** `[Kiro] A notch and a dock instead of a taskbar`
>
> Details comment template: distro, WM/compositor, Kiro version, theme, icon pack, font,
> wallpaper source. Note that Kiro's Linux build is a real app (not just dotfiles), GPLv3,
> and link the repo inside the details comment only if the rules allow it. Fill in your
> real environment — do not guess.

**Subreddits to skip or handle with care:** r/Windows11, r/Windows10 and r/linux remove
most project/self-promo posts; use their weekly showcase/self-promo threads if one exists
that week. r/desksetup and r/battlestations are visual-only — post only a genuine setup
photo without promotion, and never a link.

### 4.4 X / Twitter

Attach the 20 s reel (`Kiro-2027-Global-Reels-EN.mp4`) natively to tweet 1.

> **1/** I deleted my Windows taskbar and replaced it with a notch and a dock.
>
> It's called Kiro Taskbar — free, open source (GPLv3), Windows 10/11 + Linux. Built with Rust + Tauri.
>
> 20-second demo 👇
> github.com/fruyorsan/Kiro
>
> **2/** The notch holds music + synced lyrics, a reorderable Control Center, calendar,
> notes, a file shelf, widgets and an audio mixer. The dock mirrors your real pinned apps
> with live window previews.
>
> **3/** When a game goes fullscreen, Kiro steps aside at the OS level: appbar
> unregistered, its windows hidden, game priority raised, everything reverted on exit.
> No DLL injection, no game memory access.
>
> **4/** 23 seasonal themes (8 free, 15 optional premium), seven AI providers — Claude,
> ChatGPT, Gemini, OpenRouter, Groq, DeepSeek, Mistral — and a J.A.R.V.I.S.-style voice
> assistant in the notch.
>
> **5/** The core is GPLv3 and free forever. No telemetry, no account. Optional premium
> themes/pets are one-time purchases that fund the weekly releases.
>
> Try it: fruyorsan.github.io/Kiro
> Source: github.com/fruyorsan/Kiro
> Independent project, not affiliated with Amazon Kiro IDE.

**Single post variant** (attach the 8.4 s theme loop):

> your taskbar, replaced by a notch and a dock.
>
> Kiro Taskbar — free & open source (GPLv3), Windows 10/11 + Linux, Rust + Tauri. 23
> seasonal themes, synced lyrics, AI in the notch, auto fullscreen game mode.
>
> github.com/fruyorsan/Kiro

### 4.5 LinkedIn

Link in the first comment; do not put the URL in the post body.

> I deleted my Windows taskbar.
>
> For the past two months I've been building Kiro Taskbar: a free, open-source desktop
> shell for Windows 10/11 and Linux. Instead of a taskbar it gives you a
> dynamic-island-style notch and a dock — music with synced lyrics, system controls,
> widgets, an audio mixer, 23 seasonal themes, AI in the notch and a QR bridge to your
> phone.
>
> The engineering problem I'm proudest of is small but real: when a game goes fullscreen,
> Kiro hides its own windows at the OS level, raises the game's priority and reverts
> everything on exit — without injecting a DLL or touching game memory.
>
> It is built with Rust, Tauri and React, released 32 times through GitHub Actions, and
> the source is GPLv3. The core is free; optional premium themes and pets are one-time
> purchases that fund development. No telemetry, no account.
>
> I'm looking for feedback, Linux testers and people who want to break it.
> Source + download in the comments.
>
> #OpenSource #Rust #Tauri #Windows #Linux #Desktop

### 4.6 Mastodon / Bluesky

> Your taskbar → a notch and a dock. ✨
>
> Kiro Taskbar is a free, open-source (GPLv3) shell for Windows 10/11 + Linux: synced
> lyrics, 23 seasonal themes, widgets, audio mixer, 7 AI providers in the notch, and a
> fullscreen game mode that steps aside automatically.
>
> No telemetry, no account. Optional paid theme packs fund it.
> github.com/fruyorsan/Kiro
>
> #Windows11 #Linux #OpenSource #Rust #Tauri #DesktopCustomization

### 4.7 Instagram / TikTok / YouTube Shorts

Use the existing English pack: `reels-global-en/PAYLASIM-PAKETI-EN.md` (captions, pinned
comment, covers, global peak hours). Keep audio, on-screen text, caption and hashtags
100% English. Two corrections to that pack: v1.20.50 → v1.20.51, and do not say
"nothing to buy"/"100% free" — the pinned comment already says GPLv3; add one honest
line: "Core is free; optional premium themes/pets are one-time purchases."

Post at 18:00–21:00 TRT (US East + EU overlap) and again 01:00–03:00 TRT for the US West
evening; cross-post the same MP4 natively to all three platforms.

**YouTube Shorts title:** `I replaced my Windows taskbar with a notch and a dock (free & open source)`

### 4.8 itch.io page

- **Title:** Kiro Taskbar
- **Short description / tagline:** Your taskbar, replaced by a notch and a dock.
- **Classification:** Application · Windows · Linux
- **Pricing:** Free download (link the GitHub releases / upload the portable zip; note
  optional paid add-ons are bought in-app through Polar, not on itch)
- **Tags:** windows, taskbar, desktop, customization, dynamic-island, dock, open-source,
  rust, tauri, productivity, widgets, ai
- **Description:**

  > Kiro Taskbar is a free, open-source (GPLv3) desktop shell for Windows 10/11 and
  > Linux. It replaces the taskbar with a spring-animated notch and a dock: music with
  > synced lyrics and a fullscreen Lyrics mode, a reorderable Control Center, desktop
  > widgets, an audio mixer, 23 seasonal themes, seven AI providers and a J.A.R.V.I.S.-
  > style voice assistant, a QR phone file bridge, and an FPS boost that hides the whole
  > shell at the OS level when a game goes fullscreen.
  >
  > No telemetry, no account. The core is free; 8 themes ship free, and optional premium
  > theme/pet packs are one-time purchases that fund development.
  >
  > Source code and every release: https://github.com/fruyorsan/Kiro

### 4.9 Long-form article — Dev.to / Medium / Hashnode

**Title:** I deleted my Windows taskbar and replaced it with a notch and a dock
**Subtitle:** Kiro Taskbar is an open-source Windows shell written in Rust + Tauri. Here is what it does and what I learned building a taskbar replacement that gets out of the way for games.
**Tags:** windows, opensource, rust, tauri

---

Your taskbar is 30 years old.

It was designed for a world of a few maximised windows, not for music panels, widgets,
AI assistants and fullscreen games. I wanted something that felt like it belonged on a
modern desktop, so I deleted the taskbar and replaced it with two pieces of furniture: a
dynamic-island-style **notch** at the top of the screen and a **dock** at the bottom.

It is called **Kiro Taskbar**. It is free, open source under GPLv3, and runs on Windows
10, Windows 11 and Linux. It is built with Rust, Tauri, React and TypeScript.

## What it actually does

The notch is the control surface. It holds a music panel with synced lyrics and a free
fullscreen Lyrics mode, a Control Center whose tiles and sliders you can rearrange,
Wi-Fi/Bluetooth/volume/brightness, a calendar, notes, a file shelf with image-to-PDF
conversion, Pomodoro and guided breathing, and an optional AI panel. The dock mirrors
your real pinned apps in the same order, with live window previews and attention dots.

Around that: desktop widgets (clock, weather, system stats, media, notes, calendar,
Pomodoro, and an Audio Mixer with per-app volume sliders), 23 seasonal themes on top of
four surface styles, custom accent colours, and a small mascot that lives on the rim.

There is also AI in the notch. You can connect Claude, ChatGPT, Gemini, OpenRouter,
Groq, DeepSeek or Mistral with your own API key, or use the local
J.A.R.V.I.S.-style voice assistant (beta, one free hour per day, unlimited with the
optional Lifetime bundle). And a QR button called Kiro Drop lets your phone send files
and clipboard text to the PC over local Wi-Fi without installing an app or creating an
account.

## The fullscreen problem

The reason I started was performance. A taskbar replacement is always-on-top, and
always-on-top windows are a problem for fullscreen games: they can pull the game out of
its direct-to-screen flip, cost frames, and compete for attention.

Kiro's FPS Boost path handles fullscreen games like this: when a fullscreen game starts,
it unregisters its appbar, hides its own windows at the OS level, raises the game's
process and memory priority, clears Windows EcoQoS throttling, mutes toast
notifications and can switch the game to a higher-performance GPU profile. When the game
exits, everything is reverted. It never injects a DLL and never reads the game's memory,
so anti-cheat processes are left alone.

That "step aside instead of fighting for the top of the Z-order" idea is the design
decision I am happiest with.

## Free, with honest extras

Kiro's core is GPLv3 and free: the notch, the dock, synced and fullscreen lyrics, eight
seasonal themes, widgets, the audio mixer, seven AI providers with your own keys, the QR
phone bridge over Wi-Fi, and FPS Boost. No telemetry, no analytics, no account.

Optional premium theme packs and a pet pack are one-time purchases that fund
development; the Lifetime bundle also unlocks unlimited J.A.R.V.I.S., Kiro Boost+,
Kiro Remote and Kiro Drop Cloud. The app source — including the store client — is still
GPLv3 in the same repository. I would rather say that plainly than pretend a paid pack
does not exist.

## What is next

The project has shipped 32 releases since November 2026, built and published by GitHub
Actions. What it needs most now is feedback from Linux users, multi-monitor setups and
people who game on unusual configurations — and a code-signing certificate so Windows
SmartScreen stops warning about the installer.

If you try it, tell me what breaks.

- Source and issues: https://github.com/fruyorsan/Kiro
- Downloads: https://fruyorsan.github.io/Kiro/
- Press kit: https://github.com/fruyorsan/Kiro/blob/main/PRESS.md

_Independent project, not affiliated with Amazon Kiro IDE._

---

### 4.10 Directories

| Directory | What to do | Copy |
| --- | --- | --- |
| **AlternativeTo** | Add/claim listing as an alternative to "Windows Taskbar" (also StartAllBack, Start11, ExplorerPatcher, Nexus Dock) — requires login | Use the 50-word pitch + tags: open source, windows, linux, desktop customization, taskbar replacement, GPLv3 |
| **OpenAlternative** | Submit at openalternative.co/submit (login required) | "Free, GPLv3 taskbar replacement for Windows/Linux: notch + dock, 23 themes, AI in the notch, FPS boost." |
| **Softpedia** | Submit via softpedia.com/user/submit.php (Cloudflare check, manual) | Short description + category: Desktop / Shell replacements; use `Kiro-Setup-1.20.51.exe` |
| **MajorGeeks** | Find the current submission route first (old form was empty) | Short description + screenshots + download URL |
| **LinuxLinks** | Email via their submission form (Linux angle) | "Kiro Taskbar — not just a dock: a Linux desktop shell with a notch, dock, widgets and AI (GPLv3, AppImage/.deb)." |
| **Slant** | Add to "Best Windows taskbar replacements" as an option (login) | One-paragraph neutral description |
| **Awesome lists** | Already merged: awesome-rust-apps. Open: awesome-rust, awesome-windows, awesome-ricing, awesome-tauri-apps, Awesome-Rust-Apps-for-Windows, awesome-alternatives-in-rust | Do not bump more than once a week; wait for review. One polite follow-up after 7 days, then leave it. |
| **winget** | PR #517982 is waiting on validation | After merge: update `PRESS.md` and the README install section to `winget install fruyorsan.Kiro`; mention it in every post from then on. |

### 4.11 Press and newsletter pitches

Send from the project mailbox (`Kirotaskbar@outlook.com`), plain text, no attachments,
one follow-up after 5–7 days, never more. Personalise the first line. Angle beats
features: a **free, GPLv3, Rust/Tauri taskbar replacement that is genuinely different**
is the story; the feature list is evidence. Mention the Windows installer is unsigned
only if they will run it on real hardware (SmartScreen will warn).

**Subject options:**
- `Open-source Windows taskbar replacement: a notch + dock instead of the taskbar`
- `Kiro Taskbar — free GPLv3 desktop shell for Windows 10/11 and Linux`
- `I replaced the Windows taskbar with a notch and a dock (open source, Rust)`

**Body template (~120 words):**

> Hi [name],
>
> I'm Furkan, the developer behind Kiro Taskbar — a free, open-source (GPLv3) shell for
> Windows 10/11 and Linux that replaces the taskbar with a dynamic-island-style notch
> and a dock.
>
> It's written in Rust + Tauri and does a few things I haven't seen combined elsewhere:
> 23 seasonal themes, synced and fullscreen lyrics, seven AI providers plus a local
> voice assistant in the notch, a QR phone file bridge, and an FPS boost that steps
> aside at the OS level when a game goes fullscreen (no injection).
>
> 32 releases, 10 UI languages, no telemetry or account. The core is free; optional
> premium theme/pet packs fund it. The Windows installer is not code-signed yet, so
> SmartScreen warns on first run.
>
> Screenshots, logo and facts: https://github.com/fruyorsan/Kiro/blob/main/PRESS.md
> A 20-second vertical clip and a 70-second 1080p demo are ready if useful.
>
> Thanks for your time,
> Furkan

**Who to pitch, and the angle that fits**

| Outlet type | Examples (public tips/contact pages) | Angle |
| --- | --- | --- |
| Windows blogs | XDA, How-To Geek, Neowin, gHacks, Deskmodder, WinFuture, BetaNews | "Free taskbar replacement that hides itself for fullscreen games" — test on Windows 11 |
| Linux blogs | It's FOSS, OMG! Ubuntu, LinuxLinks, 9to5Linux | Linux build with AppImage/.deb + notch, dock and AI; GPLv3 |
| Open-source newsletters / Rust | This Week in Rust (community updates submission), Rust Weekly, Tauri community channels (Discord `#showcase`) | Rust/Tauri internals, GPLv3, 32 automated releases; Tauri Discord showcase is the soft launch |
| Newsletters that cover GitHub finds | TLDR, Console.dev, GitHub Trending–style newsletters | "Open-source find of the week" framing, one screenshot |
| YouTube / TikTok creators | Windows customization and setup channels | Existing cold-DM template, updated: offer the 20 s clip, say "free GPLv3 core, optional paid theme packs" — never "nothing to buy" |

Update `outreach-log.md` with every send (date, outlet, angle, reply) so no one is
contacted twice.

---

## 5. Soft launch week (before D-day)

| Date | Action | Why |
| --- | --- | --- |
| Sun 3 Jan | Fix stale facts in `PRESS.md` and `launch-copy.md`; capture the English screenshots; set GitHub social preview | Reviewers and posts must not contradict each other |
| Mon 4 Jan | Post the theme loop reel on Instagram/TikTok/Shorts + X single post; no link spam | Warms the algorithm on English-only content |
| Tue 5 Jan | Tauri Discord `#showcase`; reply to every open issue and ship any quick fix | Feedback before the big day; never ask for stars as a favour |
| Wed 6 Jan | r/coolgithubprojects + r/SideProject soft posts (use copy above; adjust "launch" wording) | Finds bugs and gives the project an organic post history before the launch |
| Thu 7 Jan | Publish the Dev.to article (canonical URL goes to the repo/docs); cross-post to Medium/Hashnode | An indexable, substantive write-up; an independent platform reference |
| Fri 9 Jan | Send press pitches to 8–10 Windows + Linux outlets (first batch) | Weekday inbox attention; follow up after 5–7 days |
| Sat 10 Jan | Submit itch.io page + 2 directory listings (AlternativeTo, OpenAlternative) | Listings need review time |
| Mon 11 Jan | Final check: links, English gallery, PH listing drafted, HN body in clipboard, 20 s reel downloaded on phone | D-day runs on copy-paste |
| **Tue 12 Jan** | **D-day per section 3** | — |
| Wed 13 Jan | Second press batch (Linux + newsletters); r/software; LinkedIn post | Spreads the spike, avoids link dumping |
| Thu 14 Jan | Reply to everything; open GitHub Discussions thread "Launch feedback"; fix the top 1–2 reported bugs if fast | Converts attention into issues/PRs/stars |
| Fri 15–Sat 16 Jan | Write a public "what launching Kiro taught me" follow-up on X/Dev.to; log all mentions in `outreach-log.md`; update metrics | Second wave + SignPath evidence |

---

## 6. Measurement and the SignPath reapply trigger

Track these every Sunday in this table (fill after launch):

| Week | Stars | Forks | Watchers | Outside PRs merged | Total asset downloads | New release downloads | Independent mentions (URL) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 2 Jan 2027 | 52 | 6 | 4 | 0 (8 contributors) | 6,818 | 313 (v1.20.51, day 1) | 0 |

**Reapply to SignPath Foundation when at least two of these are true:**
- an independent article/video (not written by the maintainer) exists;
- a Reddit or HN thread has real discussion from other accounts;
- 100+ stars and 10+ forks, with 3+ merged PRs from outside accounts;
- `winget install fruyorsan.Kiro` works (PR merged).

In the application, say explicitly what changed since the decline: stars/forks growth,
independent mentions with URLs, winget, contributor PRs, download numbers, and an honest
description of the paid theme/pet packs (see `signpath-application.md` — its old
"no paid tier" wording must be corrected before any resubmission).

---

## 7. Do-not list

- No buying stars, upvotes, or "featured on" posts; no star-exchange threads.
- No alt accounts, no reposting the same link across many subs within an hour.
- No claims that Kiro is "100% free" or has "no paid tier" or "nothing to buy".
- No claim that the Windows installer is signed (it is not, yet).
- No "please upvote" on HN; no link in HN title; no landing pages requiring signup.
- No cold DMs with a link in the first message; no more than 10–15 DMs/day.
- No fake reviews or undisclosed self-posts ("a friend showed me this app").
- No mass-pinging maintainers of awesome lists; one polite follow-up, then stop.
