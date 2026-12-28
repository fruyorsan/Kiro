# Privacy policy

Kiro has no telemetry. There is no analytics service, no crash reporter, no
account, no advertising identifier and no "phone home" call. The project has no
server of its own, and the source code is public so every claim here can be
checked.

This page describes the only network requests the app can make, and what stays on
your machine.

Last updated: 28 December 2026.

## What stays on your machine

Everything under the app's configuration directory, which is
`%APPDATA%\com.fruyorsan.kiro` on Windows and
`~/.config/com.fruyorsan.kiro` on Linux:

- `settings.json` — your preferences, including **API keys you entered yourself**.
  Keys are stored in this file in plain text, so treat the file like any other
  credential file.
- `pinned_apps.json`, `custom_icons/` — your dock.
- The calendar cache, notes, the shelf's temporary files, downloaded `.kiropack`
  theme packs (`packs/`) and the log.
- Any **licence record** you activate in the store is stored in the **OS keychain**
  (Windows Credential Manager on Windows, Secret Service on Linux), with a local
  fallback file (`licenses.json` in the configuration directory) used only if the
  OS keychain is unavailable. It is sent only to Polar (to validate or deactivate
  the key) and to the Kiro pack server (to download packs your key covers).

Interface fonts (`Inter`, `Plus Jakarta Sans` and `Playfair Display`) are bundled
locally with the app; no external font CDN is contacted.

Uninstalling Kiro does not send anything anywhere. Delete the directory (and any
keychain entry for `com.fruyorsan.kiro.licenses`) and the data is gone.

## Payments and licence keys

Themes and pets are sold through **Polar** (<https://polar.sh>), which acts as the
merchant of record. Kiro never sees your card: the purchase happens on Polar's
checkout page in your browser.

- When you press a buy button, Kiro opens Polar's checkout in your browser.
- When you paste a licence key into the store (or when Kiro refreshes a saved key),
  Kiro contacts Polar (`api.polar.sh`) with: the licence key, Polar's public
  organisation id, a non-reversible hashed device label
  (`Desktop-<8-hex-hash> · <os>`), and a non-reversible hashed device identifier
  (`FNV-1a` hash of your computer name, username and OS) used solely to enforce
  the per-device activation limit. No plaintext hostname, username, email or name
  is sent.
- To download external `.kiropack` theme and pet bundles covered by your key, Kiro
  sends your licence key and Polar activation id to the Kiro pack server
  (`kiro-packs-worker.furknn-jpg.workers.dev` on Cloudflare Workers), which
  validates them against Polar and returns the entitled pack files without storing
  personal data.
- Polar handles the payment details, invoices and any refund requests under its
  own buyer terms and privacy policy.

Nothing about a purchase is reported back automatically: no order id, email or
name is ever stored by Kiro.

## Network requests Kiro can make

Each one happens only because of a feature you turned on or an action you took.

| When | Where | What is sent |
| --- | --- | --- |
| You ask the notch or pet AI a question | `api.anthropic.com`, `api.openai.com`, `generativelanguage.googleapis.com`, `openrouter.ai`, `api.groq.com`, `api.deepseek.com`, `api.mistral.ai` or `www.codebuff.com`, whichever provider you selected | Your prompt, any images you attached, the conversation context and **your own API key** |
| You open Synced Lyrics in the music panel | `lrclib.net` | The currently playing track title, artist, album and duration |
| Weather is on | `api.open-meteo.com` | An approximate location (coordinates) |
| The Air Quality widget is placed on a side | `air-quality-api.open-meteo.com` | An approximate location (coordinates) |
| Weather is on and you have not set a city | `get.geojs.io` or `ipwho.is` | Your IP address, to estimate a city. Only used to fill in the location |
| You search a city for weather or a second clock | `geocoding-api.open-meteo.com` | The text you typed |
| You add a calendar | The ICS or CalDAV address **you** supplied (Google, iCloud, Outlook, Proton, Nextcloud, your own server) | A standard calendar request, with your credentials if you set an account |
| You activate, refresh or deactivate a licence key | `api.polar.sh` | The licence key you typed, Polar's public organisation id, a hashed device label (`Desktop-<hash> · <os>`) and a non-reversible hashed device identifier |
| You download entitled `.kiropack` theme/pet packs | `kiro-packs-worker.furknn-jpg.workers.dev` (Cloudflare Workers) | Your licence key and Polar activation id (forwarded to Polar for validation only) |
| You open Kiro Drop in Anywhere (Lifetime) mode | `kiro-packs-worker.furknn-jpg.workers.dev` (Cloudflare Workers) | Your licence key (validated against Polar) and the **AES-256 end-to-end encrypted** files, text and clipboard items you send; the server never sees plaintext. Rooms auto-delete after about 30 minutes. Kiro Drop's free Wi-Fi mode talks only to your phone on your local network |
| You use J.A.R.V.I.S. (Beta) | `kiro-packs-worker.furknn-jpg.workers.dev` (Cloudflare Workers) | A non-reversible SHA-256 hardware-bound device hash (no plaintext hostname, username or PII), your optional licence key (validated against Polar for unlimited Lifetime access vs. the 1 hour/day free trial), your command/message, optional voice clip only if local `whisper.cpp` is unavailable, and lightweight live PC status (CPU/RAM/battery/volume/media title) |
| J.A.R.V.I.S. speaks a reply aloud | `speech.platform.bing.com` (via open-source `msedge-tts`) | Only the short reply text to synthesize neural speech (`tr-TR-AhmetNeural` / `en-GB-RyanNeural`). Falls back to offline Windows WinRT TTS if unreachable |
| You tap the J.A.R.V.I.S. microphone for the first time | `github.com` (`ggml-org/whisper.cpp` `b5907`) and `huggingface.co` (`ggerganov/whisper.cpp` `ggml-base-q5_1.bin`) | Standard HTTPS downloads (no identifier) to install the local offline speech-to-text engine once into `%APPDATA%\com.fruyorsan.kiro\jarvis-stt\`. After that, voice transcription runs locally on your PC |
| You open Settings › Store | `fruyorsan.github.io` | A request for the public price list (`prices.json`). No identifier is attached, and the answer is cached for a day |
| Kiro checks for or downloads updates | `api.github.com`, `github.com` | A request for the public release list or release asset. No identifier is attached |

Nothing else is contacted. There is no background upload, no usage statistics and
no diagnostic submission: **Settings › About › Copy Diagnostics** puts a report on
your clipboard and lets you paste it into a bug report yourself, if you choose to.

## Third parties

Third-party services you configure are governed by their own policies: Anthropic,
OpenAI, Google, OpenRouter, Groq, DeepSeek, Mistral, Codebuff, LRCLIB, Open-Meteo,
your calendar provider, Cloudflare, Polar and GitHub. Kiro only talks to them on
your behalf or for the features described above.

The **Claude Code CLI** option is different: Kiro runs the `claude` command that is
already installed and logged in on your machine, and that program's own terms and
privacy policy apply.

## Data controller and your rights (KVKK / GDPR)

- **Data controller (for app/support emails and licence validation initiated by the app):** Furkan Taha Akkose (`Kirotaskbar@outlook.com`).
- **Independent data controller (for checkout, billing, invoices and tax):** Polar Software, Inc. (<https://polar.sh/legal/privacy>).

Kiro itself does not maintain user accounts or a personal-data database. For any
support email you send, or under **Turkish KVKK (Law No. 6698, Art. 11)** and **EU
GDPR (Arts. 15–22)**, you may request access, correction, deletion, objection or
information about your personal data by emailing **Kirotaskbar@outlook.com**. For
payment, billing or invoice records, please contact Polar directly via its portal
or privacy policy.

## Children

Kiro is a desktop customisation tool with no user accounts and no data collection.
It is not directed at children and it does not knowingly receive personal data
from anyone, because it collects none.

## Changes

This policy is part of the repository, so every change is visible in the commit
history of `PRIVACY.md`.

## Contact

Questions or a correction: open an issue at
<https://github.com/fruyorsan/Kiro/issues> or email **Kirotaskbar@outlook.com**.
