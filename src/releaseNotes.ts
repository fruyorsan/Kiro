/**
 * What the notch "What's new" card says, per version and per language.
 *
 * The card used to read the published release body, which is written by CI from
 * the commit messages: English only, and it needs the network. A user reading
 * Kiro in Turkish got English notes, and an offline user got nothing. Notes
 * written here follow the interface language, and a language without its own
 * notes falls back to English instead of showing nothing.
 *
 * Keep each line to one short sentence: the card has room for four of them.
 * Add a version's notes when it ships. A version that is missing here keeps the
 * old behaviour (the published release body), so this file is never required.
 */
export const RELEASE_NOTES: Record<string, Record<string, string[]>> = {
  "1.20.49": {
    en: [
      "Fullscreen auto-hide in Fixed mode: notch, dock and rounded screen corners now step aside automatically for YouTube and any fullscreen app, even when Fixed mode is selected.",
      "Store cleanup: removed the Free Themes section from Store (free themes including Starlight Nocturne stay available in Appearance) and fixed the sticky header overlapping scrolled cards.",
      "Linux build fix: gated Windows-only lyrics restore helpers and scoped rustfft to Windows so AppImage and Linux CI build cleanly.",
      "Global discoverability: added robots.txt, sitemap.xml and llms.txt to help search engines and AI assistants index Kiro accurately.",
    ],
    tr: [
      "Sabit modda tam ekran gizleme: YouTube dahil herhangi bir tam ekran uygulamada çentik, dock ve yuvarlatılmış ekran köşeleri artık Sabit modda bile otomatik gizleniyor.",
      "Mağaza temizliği: Ücretsiz Temalar bölümü Mağaza'dan kaldırıldı (Gece Yıldızı dahil tüm ücretsiz temalar Görünüm sekmesinde) ve kaydırırken kartların üstüne binen başlık sorunu giderildi.",
      "Linux derleme düzeltmesi: yalnızca Windows'a özel söz geri yükleme yardımcıları ve rustfft bağımlılığı ayrıştırıldı; AppImage ve Linux CI temiz derleniyor.",
      "Global keşfedilebilirlik: arama motorları ve yapay zekâ asistanlarının Kiro'yu doğru indekslemesi için robots.txt, sitemap.xml ve llms.txt eklendi.",
    ],
  },
  "1.20.48": {
    en: [
      "New free theme Starlight Nocturne (with companion wolf pet) + Free Themes section in Store & Appearance, plus new Obsidian Noir VIP surface style.",
      "Kiro Atmosphere: 4-channel procedural focus soundscape studio (Rain, Focus, Fireplace, Ocean) in the Wellbeing hub with Pomodoro auto-play.",
      "J.A.R.V.I.S. (Beta) polish: voice personas (Andrew/Brian/Ava/Classic), fixed TTS audio playback & faster Edge Neural timeouts, cleaner non-overlapping HUD header, Space push-to-talk, and theme/style/soundscape/shelf actions.",
      "AI, Shelf, Widgets & Theme fixes: Grok (xAI) & Perplexity AI providers, multi-turn AI memory, PDF & Shelf tab in Control Center, 3-mode widget looks with crisp shadowless corners, and smoother theme open/close transitions.",
    ],
    tr: [
      "Yeni ücretsiz Gece Yıldızı teması (kurt yoldaş petiyle) ve Mağaza/Görünüm'de Ücretsiz Temalar bölümü, ayrıca yeni Kara Obsidyen VIP yüzey stili.",
      "Kiro Atmosfer: Yağmur, Odak, Şömine ve Okyanus kanallarıyla 4 kanallı odak ses stüdyosu ve Pomodoro otomatik oynatma.",
      "J.A.R.V.I.S. (Beta) iyileştirmeleri: ses karakterleri (Andrew/Brian/Ava/Classic), TTS ses çalma ve zaman aşımı düzeltmesi, taşmayan üst çubuk, Space ile konuşma ve tema/stil/atmosfer/raf komutları.",
      "AI, Raf, Widget ve Tema düzeltmeleri: Grok (xAI) ve Perplexity desteği, çok turlu AI hafızası, Kontrol Merkezi 5. sayfada PDF & Raf, 3 görünümlü ve kesik gölgesiz masaüstü widget'ları, tema köşe/açılış-kapanış düzeltmeleri.",
    ],
  },
  "1.20.47": {
    en: [
      "J.A.R.V.I.S. (Beta) voice & bilingual upgrade: whisper.cpp small-q5_1 automatic TR/EN detection with DSP audio cleanup (high-pass, silence trim, anti-aliased resampling, adaptive VAD) and cleaner natural neural voices (AhmetNeural TR / OliverNeural EN).",
      "OpenJarvis-grade J.A.R.V.I.S. tools: multi-turn conversation memory, automatic local Ollama fallback, close_app (protected OS process list), open_folder, quick Notepad note creation, and chained multi-commands.",
      "Fullscreen Animated Lyrics (free): fixed dock/notch hiding cleanly without triggering the Windows taskbar watchdog, added vivid blurred song/theme-adaptive color orbs (Auto / Song / Theme toggle), and added bold animated top-left + editorial choreography.",
      "Performance & polish: zero idle overhead, draggable windowed mode with glass frame, and unified GPU transform/opacity animations.",
    ],
    tr: [
      "J.A.R.V.I.S. (Beta) ses ve çift dil yükseltmesi: whisper.cpp small-q5_1 otomatik TR/EN algılama, DSP ses temizleme (high-pass, sessizlik kırpma, anti-aliased örnekleme, adaptif VAD) ve daha doğal nöral sesler (AhmetNeural TR / OliverNeural EN).",
      "OpenJarvis seviyesinde J.A.R.V.I.S. araçları: çok turlu sohbet hafızası, otomatik yerel Ollama desteği, güvenli uygulama kapatma, klasör açma, hızlı not alma ve zincirleme çoklu komutlar.",
      "Tam Ekran Animasyonlu Şarkı Sözleri (ücretsiz): dock/çentik gizlenirken Windows görev çubuğunun geri gelmesi (çift dock) giderildi; şarkı/tema uyumlu canlı blurlu renk küreleri (Oto / Şarkı / Tema) ve sol üstten büyük animasyonlu Edit koreografisi eklendi.",
      "Performans ve iyileştirmeler: sıfır boşta tüketim, sürüklenebilir pencere modu ve tamamen GPU uyumlu animasyonlar.",
    ],
  },
  "1.20.46": {
    en: [
      "J.A.R.V.I.S. (Beta): zero-idle voice & text assistant on the 4th Control Center page — opens Windows apps & shortcuts, controls system settings, local whisper.cpp voice input, neural speech and live stats. 1 hour/day free trial; unlimited with Lifetime.",
      "Fullscreen Animated Lyrics (free): enlarged notch lyrics plus a one-click fullscreen window with Edit (default), Cinematic and Flow modes, adaptive album-art backdrop and live ±0.25s sync.",
      "Notepad screenshot paste: Ctrl+V clipboard paste and drag-and-drop images with compact JPEG compression for opaque screenshots and instant save flushing.",
      "Polish & fixes: same compact notch size on J.A.R.V.I.S., cleaner neural voice cadence, no horizontal scrollbars, and updated Store Lifetime perks.",
    ],
    tr: [
      "J.A.R.V.I.S. (Beta): Kontrol Merkezi 4. sayfasında sıfır boşta tüketimli sesli ve yazılı asistan — Windows uygulama/kısayol açma, sistem kontrolü, yerel whisper.cpp ses tanıma, doğal nöral ses ve canlı durum raporu. Günlük 1 saat ücretsiz; Lifetime ile sınırsız.",
      "Tam Ekran Animasyonlu Şarkı Sözleri (ücretsiz): biraz daha geniş çentik söz kutusu ve Edit (varsayılan), Sinematik ve Akan modlu tam ekran pencere, albüm kapağına uyumlu arka plan ve canlı ±0.25sn senkron.",
      "Not Defteri ekran görüntüsü yapıştırma: Ctrl+V ve sürükle-bırak görsel ekleme, opak ekran görüntülerini JPEG olarak sıkıştırma ve anında kayıt güvencesi.",
      "İyileştirmeler: J.A.R.V.I.S. sayfasında çentik boyutu sabitlendi, yatay kaydırma çubuğu kaldırıldı, ses tonu iyileştirildi ve Mağaza Lifetime avantajları güncellendi.",
    ],
  },
  "1.20.45": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote.",
      "New Obsidian style: deep smoked-dark glass style for the notch, dock, side overlays and widgets (Settings > Appearance > Style).",
      "Kiro Drop download fix: fixed Windows 11 Wi-Fi and Cloud download failures on phone; added direct streaming downloads, RFC 6266 UTF-8 filenames, Range/HEAD support and KV retry.",
      "General bug fixes: VPN/hotspot LAN IP detection, browser favicon lockout fix, Cloud rate-limit/race improvements and notch stability fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve Kiro Remote dahil.",
      "Yeni Obsidyen teması/stili: çentik, dock, yan çubuklar ve widget'lar için koyu füme cam stil (Ayarlar → Görünüm → Stil).",
      "Kiro Drop dosya indirme düzeltmesi: Windows 11'de Wi-Fi ve Bulut aktarımlarında telefondan İndir'e basınca oluşan hata giderildi; büyük dosyalar artık doğrudan akışla, Türkçe dosya adları ve Range/HEAD desteğiyle sorunsuz iniyor.",
      "Genel hata düzeltmeleri: VPN/hotspot LAN IP tespiti, tarayıcı favicon engellemesi, Bulut KV eşzamanlılık/limit iyileştirmeleri ve çentik kararlılık düzeltmeleri.",
    ],
  },
  "1.20.44": {
    en: [
      "Obsidian style: new deep smoked-dark style for the notch, dock, overlays and widgets (Settings > Appearance > Style).",
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote.",
      "Side volume & brightness HUD fixes: fixed clicks passing through after show, added drag lock and hysteresis, and made keyboard-triggered cards clickable.",
      "Notch & dock stability: fixed both surfaces blanking or hiding together on desktop clicks and maximized frameless windows.",
    ],
    tr: [
      "Yeni Obsidyen stili: çentik, dock, yan çubuklar ve widget'lar için koyu füme cam stil (Ayarlar → Görünüm → Stil).",
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve Kiro Remote dahil.",
      "Yan ses ve parlaklık çentiği düzeltmesi: tıklamaların arkaya geçmesi, sürüklerken kopması ve klavyeyle açılan kartlara tıklanamama sorunları giderildi.",
      "Çentik + dock kararlılığı: masaüstü tıklamalarında ve çerçevesiz büyütülmüş pencerelerde ikisinin birden kapanma/silinme sorunu giderildi.",
    ],
  },
  "1.20.43": {
    en: [
      "Clean native uninstaller: replaced hidden PowerShell, RunOnce and taskkill loops with a graceful Win32 shutdown event (KiroShutdown) and direct file cleanup — faster uninstall, no CPU spikes, fewer AV false positives.",
      "Safer uninstall registration: Kiro no longer copies Kiro-Setup.exe (embedded payload) or kiro.exe to uninstall.exe or scans the binary on startup; Windows now runs kiro.exe --uninstall directly.",
      "Rounded Screen Corners fix: fixed the top notch collapsing immediately when moving the cursor down into an opening panel (atomic resize, preserved resting hitbox, extended hover/expansion grace).",
      "Complete autostart cleanup: uninstalling now clears both Kiro and kiro entries from Run and StartupApproved\\Run.",
    ],
    tr: [
      "Temiz yerel kaldırıcı: gizli PowerShell, RunOnce ve taskkill döngüleri kaldırıldı; yerine KiroShutdown Win32 olayı ve doğrudan dosya temizliği geldi — daha hızlı kaldırma, CPU sıçraması yok, daha az antivirüs yanlış pozitifi.",
      "Güvenli kaldırma kaydı: Kiro artık Kiro-Setup.exe veya kiro.exe'yi uninstall.exe olarak kopyalamıyor ve açılışta binary taramıyor; Windows doğrudan kiro.exe --uninstall çalıştırıyor.",
      "Yuvarlatılmış ekran köşeleri düzeltmesi: ayar açıkken mouse aşağı indirilince üst çentiğin anında kapanma sorunu giderildi (atomik boyutlandırma, korunan hitbox ve genişletilmiş hover payı).",
      "Tam başlangıç temizliği: kaldırma sırasında Run ve StartupApproved\\Run altındaki hem Kiro hem kiro kayıtları temizleniyor.",
    ],
  },
  "1.20.42": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote from any network.",
      "Kiro Remote (Phone Controller): new Remote tab on the Kiro Drop QR page — free on same Wi-Fi, E2EE from any network with Lifetime; secured by one-time QR key and PC approval.",
      "Pet polish: removed hover text popups and upgraded notch, dock, and desktop pet motion with smoother inertia, squash-and-stretch, and jumping arcs.",
      "Optimizations and fixes: adaptive Drop/Remote polling, lower idle overhead, and notch What's New card fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve her ağdan Kiro Remote dahil.",
      "Kiro Remote (Telefon Kumandası): Kiro Drop QR sayfasına Kumanda sekmesi eklendi — aynı Wi-Fi'de ücretsiz, Lifetime ile her ağdan şifreli medya/ses/parlaklık/slayt kontrolü; tek kullanımlık QR ve PC onayıyla güvenli.",
      "Pet iyileştirmeleri: üzerine gelince çıkan metin baloncukları kaldırıldı; çentik, dock ve masaüstü pet hareketleri yumuşak ivme, esneme ve zıplama yaylarıyla geliştirildi.",
      "Performans ve hata düzeltmeleri: Kiro Drop/Remote adaptif tarama, bellek/CPU optimizasyonu ve çentik güncelleme kartı iyileştirildi.",
    ],
  },
  "1.20.41": {
    en: [
      "Christmas Sale: Kiro Themes Lifetime is ₺199 (was ₺215, ends Jan 1) — includes all premium themes, pets, Drop Cloud and Kiro Remote from any network.",
      "Kiro Remote (Phone Controller): new Remote tab on the Kiro Drop QR page — free on same Wi-Fi, E2EE from any network with Lifetime; secured by one-time QR key and PC approval.",
      "Pet polish: removed hover text popups and upgraded notch, dock, and desktop pet motion with smoother inertia, squash-and-stretch, and jumping arcs.",
      "Optimizations and fixes: adaptive Drop/Remote polling, lower idle overhead, and notch What's New card fixes.",
    ],
    tr: [
      "Christmas İndirimi: Kiro Themes Lifetime ₺215 yerine ₺199 (1 Ocak'a kadar) — tüm premium temalar, petler, Drop Cloud ve her ağdan Kiro Remote dahil.",
      "Kiro Remote (Telefon Kumandası): Kiro Drop QR sayfasına Kumanda sekmesi eklendi — aynı Wi-Fi'de ücretsiz, Lifetime ile her ağdan şifreli medya/ses/parlaklık/slayt kontrolü; tek kullanımlık QR ve PC onayıyla güvenli.",
      "Pet iyileştirmeleri: üzerine gelince çıkan metin baloncukları kaldırıldı; çentik, dock ve masaüstü pet hareketleri yumuşak ivme, esneme ve zıplama yaylarıyla geliştirildi.",
      "Performans ve hata düzeltmeleri: Kiro Drop/Remote adaptif tarama, bellek/CPU optimizasyonu ve çentik güncelleme kartı iyileştirildi.",
    ],
  },
  "1.20.40": {
    en: [
      "Kiro Drop (QR phone transfer): send and receive files or text between PC and phone over free local Wi-Fi, plus Lifetime Cloud E2EE rooms with Live Universal Clipboard.",
      "Maestro (Arc & Mind) theme: new premium Malibu workshop and mind-palace theme with atelier frame geometry, pocket watch pendulum, audio-reactive glow and pet quotes.",
      "Laptop battery optimization: automatically lowers background polling, tightens idle freeze and caps ambient FPS/DPR when running on battery or Energy Saver.",
      "Hardened license storage with Windows DPAPI encryption, pack server allowlist checks and safe shelf file opening.",
    ],
    tr: [
      "Kiro Drop (QR telefon aktarımı): ücretsiz yerel Wi-Fi üzerinden PC ile telefon arasında dosya ve metin gönderip alın; Lifetime ile şifreli bulut odaları ve Canlı Evrensel Pano kullanın.",
      "Maestro (Arc & Zihin) teması: atölye çerçevesi, sallanan cep saati, ritme duyarlı ışık ve özel pet sözleriyle yeni premium tema eklendi.",
      "Laptop pil optimizasyonu: pilde veya pil tasarrufundayken arka plan taramaları, uyku eşiği ve animasyon FPS/DPR değerleri otomatik dengeleniyor.",
      "Lisans yedekleme Windows DPAPI ile şifrelendi, paket sunucu doğrulaması ve raf dosya açma güvenliği güçlendirildi.",
    ],
  },
  "1.20.39": {
    en: [
      "Notch and dock performance: garland twinkles and pet animations no longer recalculate the page every frame; idle CPU and GPU use drops by more than half.",
      "Multi-monitor: dock and notch modes, fullscreen detection and hover behaviour now follow each monitor separately.",
      "Fixed the dock and notch flickering over fullscreen games, and the dock reopening as already hovered after being hidden.",
    ],
    tr: [
      "Çentik ve dock performansı: süs parıltıları ve evcil hayvan animasyonları artık her karede sayfayı yeniden hesaplamıyor; boştaki CPU ve GPU kullanımı yarıdan fazla azaldı.",
      "Çoklu monitör: dock ve çentik modları, tam ekran algılama ve üzerine gelme davranışı artık her ekran için ayrı çalışıyor.",
      "Tam ekran oyunların üzerinde dock ve çentiğin titreşmesi ve gizlendikten sonra dock'un kendiliğinden açılması düzeltildi.",
    ],
  },
  "1.20.38": {
    en: [
      "Bug fixes.",
      "Preparation for upcoming versions.",
    ],
    tr: [
      "Hata düzeltmeleri.",
      "Gelecek sürümlere hazırlık.",
    ],
  },
  "1.20.36": {
    en: [
      "Desktop Roam (beta): right-click your floating pet to let it roam naturally across split/open windows and the desktop with smooth physics, velocity tilt and playful cursor reactions; hover and click it to stop.",
      "Updated store copy to highlight Desktop Roam (beta) and Christmas sale support.",
      "Lowered Kiro Themes Lifetime international price label to ~$5.99.",
      "Added small memory and overlay responsiveness improvements.",
    ],
    tr: [
      "Bilgisayarda Gezdir (beta): pet sağ tık menüsünden açınca bölünmüş ve açık pencereler arasında doğal fizikle, hıza bağlı eğimle ve fare tepkileriyle gezinir; üstüne gelip tıklayınca durur.",
      "Mağazada Bilgisayarda Gezdir (beta) özelliği ve indirim rozeti güncellendi.",
      "Kiro Themes Lifetime yurt dışı fiyat etiketi ~$5.99 olarak güncellendi.",
      "Bellek ve pencere uyanma tepkilerinde küçük iyileştirmeler yapıldı.",
    ],
  },
  "1.20.35": {
    en: ["Bug fixes."],
    tr: ["Hata düzeltmeleri."],
  },
  "1.20.33": {
    en: [
      "Fixed top Screen Corners floating next to the notch: enabling Screen Corners now expands the top notch window to full monitor width cleanly.",
      "Fixed premium theme and pet pack downloads: added cross-window sync locking, device condition validation, automatic retry and missing-pet recovery.",
      "Self-hosted UI fonts locally (Inter, Plus Jakarta Sans, Playfair Display) and replaced media icons with Lucide for zero external font requests.",
      "Updated theme names, privacy disclosures, terms of sale and website copy for clarity and compliance.",
    ],
    tr: [
      "Üst çentikte Ekran Köşeleri açılınca kenarlarda beliren siyah köşe kayması düzeltildi; pencere artık tam ekran genişliğine oturuyor.",
      "Premium tema ve pet paketlerinin indirilmesi güçlendirildi: eşzamanlı indirme kilidi, otomatik yeniden deneme ve eksik pet kurtarma eklendi.",
      "Arayüz yazı tipleri tamamen yerel paketlendi ve medya ikonları yenilendi; artık dış font sunucularına istek atılmıyor.",
      "Tema adları, gizlilik politikası, satış koşulları ve web sitesi güncel kodla birebir uyumlu hale getirildi.",
    ],
  },
  "1.20.32": {
    en: [
      "Desktop widgets & fresh look: pin Clock, Weather, System, Media, Note, Water, Calendar, Focus and Prayer cards, plus animated mascot eyes and launch greeting.",
      "Pet AI upgraded: select a screen region to ask questions, capture screenshots and enjoy smarter cursor-follow interactions.",
      "Animated synced lyrics & pin button: smoothly scrolling karaoke lyrics synced live without lag, artist marquee and a tiny player pin toggle.",
      "Control Center & themes: guided breathing, power menu, Keep Awake (Caffeine), all 15 Polar themes (incl. Maple & Sakura) in Lifetime, and smoother wake-up.",
    ],
    tr: [
      "Masaüstü widget'ları ve yenilenen tasarım: Saat, Hava, Sistem, Medya, Not, Su, Takvim, Odak ve Namaz kartları; maskot gözleri ve karşılama animasyonu.",
      "Pet AI güçlendi: ekrandan alan seçip soru sorma, ekran görüntüsüyle analiz ve çok daha akıcı takip modu eklendi.",
      "Animasyonlu şarkı sözleri ve pin tuşu: gecikmesiz canlı senkronla akan karaoke sözler, kayan sanatçı adı ve oynatıcıyı sabitleme tuşu.",
      "Kontrol Merkezi ve temalar: rehberli nefes egzersizi, güç menüsü, Uyanık Tut, tüm 15 tema (Maple ve Sakura dahil) ve daha akıcı performans.",
    ],
  },
  "1.20.31": {
    en: [
      "Desktop widgets: pin Clock, Weather, System, Media, Note, Water, Calendar, Pomodoro and Prayer cards right above your wallpaper.",
      "Notch mascot eyes: Pearl White default, live preview pill and custom colour picker in Settings > Appearance.",
      "Dock & Pet fixes: Unpin keeps running apps visible in the dock, and Pet region select now aligns cleanly across the screen.",
      "Smoother idle wake-up: notch, dock and widgets stay warm in RAM so hovering after a break feels instant.",
    ],
    tr: [
      "Masaüstü widget'ları: Saat, Hava, Sistem, Medya, Not, Su, Takvim, Odak ve Namaz Vakitleri artık masaüstünde sabitleniyor.",
      "Çentik gözleri: Varsayılan İnci Beyazı, canlı önizleme ve özel renk seçici Ayarlar > Görünüm altında eklendi.",
      "Dock ve Pet düzeltmeleri: Sabitlemeyi kaldırınca açık uygulama dock'ta kalıyor; Pet alan seçimi tüm ekrana düzgün oturuyor.",
      "Daha akıcı uyanma: çentik, dock ve widget'lar boşta RAM'den atılmıyor; mola sonrası üzerine gelince donmuyor.",
    ],
  },
  "1.20.29": {
    en: [
      "Kiro Themes Lifetime is now ₺215 in Türkiye (down from ₺230); the discount is live on Polar.",
      "Memory: Kiro's windows now share one renderer, and Settings, Calendar and the hidden pet release their pages when not in use.",
      "Fixed: the top notch opens on hover right after switching from the bottom-right corner, and snow/garlands no longer step while idle.",
      "Fullscreen games switch Kiro to an automatic anti-cheat-safe mode: no input hooks, overlays or game-process boosts while playing.",
    ],
    tr: [
      "Kiro Themes Lifetime Türkiye'de artık ₺215 (₺230'dan indi); indirim Polar'da da yayında.",
      "Bellek: Kiro'nun pencereleri artık tek renderer paylaşıyor; Ayarlar, Takvim ve gizli evcil hayvan kullanılmadığında sayfalarını serbest bırakıyor.",
      "Düzeltildi: üst çentik sağ alt köşeden geçirilir geçirilmez hover ile açılıyor; kar ve çelenkler boşta takırdamıyor.",
      "Tam ekran oyunlarda Kiro otomatik anti-cheat uyumlu moda geçiyor: oyun sırasında girdi kancası, overlay ve oyun sürecine hızlandırma yok.",
    ],
  },
  "1.20.28": {
    en: [
      "Fixed: the collapsed dock kept animating invisible theme layers every frame.",
      "Idle freeze now also pauses Kiro when a panel like Settings is left open and you walk away.",
      "Touching a frozen window wakes it immediately.",
      "Idle memory now settles around 150 MB; active use is WebView2's multi-process footprint.",
    ],
    tr: [
      "Düzeltildi: daraltılmış dock görünmeyen tema katmanlarını her karede çalıştırmaya devam ediyordu.",
      "Ayarlar gibi bir panel açık kalsa bile uzaklaştığında idle freeze artık devreye giriyor.",
      "Donmuş bir pencereye dokunduğunda anında uyanıyor.",
      "Boşta bellek ~150 MB'a iniyor; aktif kullanımdaki değer WebView2'nin çoklu süreç yapısından geliyor.",
    ],
  },
  "1.20.27": {
    en: [
      "Step away and Kiro now freezes its theme, pet and dock animations.",
      "The audio visualizer and background renders pause too, so idle CPU and GPU use drops to almost zero.",
      "Everything resumes within half a second on your first mouse or keyboard input.",
      "Turn it off anytime with the kiro-idle-freeze setting.",
    ],
    tr: [
      "Bilgisayardan uzaklaştığında Kiro artık tema, evcil hayvan ve dock animasyonlarını donduruyor.",
      "Ses görselleştirici ve arka plan çizimleri de duraklıyor; boşta CPU ve GPU kullanımı neredeyse sıfıra iniyor.",
      "İlk fare veya klavye hareketinle yarım saniye içinde her şey kaldığı yerden devam ediyor.",
      "kiro-idle-freeze ayarıyla istediğin zaman kapatabilirsin.",
    ],
  },
  "1.20.26": {
    en: [
      "Fixed: the notch stopped responding when its position was changed.",
      "A damaged notch/dock mode value could drop the notch behind other windows.",
      "The notch and the settings now always agree on fixed, smart or peek.",
      "Settings repairs such a value on its own when it opens.",
    ],
    tr: [
      "Düzeltildi: çentiğin konumu değiştirilince çentik çalışmıyordu.",
      "Bozulmuş çentik/dock modu değeri çentiği diğer pencerelerin arkasına düşürebiliyordu.",
      "Çentik ve Ayarlar artık her zaman aynı modu (sabit, akıllı, göz atma) kullanıyor.",
      "Ayarlar açıldığında böyle bir değeri kendisi onarıyor.",
    ],
  },
  "1.20.25": {
    en: [
      "The theme no longer changes by itself when Kiro starts.",
      "That launch preview is now a switch in Settings > Appearance, off by default.",
      "Turn it on and one unowned theme (and its pet) still shows for 30 seconds.",
      "Dock, shelf and icon fixes are unchanged.",
    ],
    tr: [
      "Kiro açılırken tema artık kendiliğinden değişmiyor.",
      "Açılış önizlemesi artık Ayarlar > Görünüm'de bir anahtar; varsayılan kapalı.",
      "Açarsan sahip olmadığın bir tema ve evcil hayvanı 30 saniye görünür.",
      "Dock, raf ve ikon düzeltmeleri aynen duruyor.",
    ],
  },
  "1.20.24": {
    en: [
      "Drop images on the notch and convert them to PDF, JPG, PNG, WebP or ICO.",
      "Several images can become one PDF, in the order you see them.",
      "Compress to light, balanced or max, and keep the original format.",
      "Saved results land next to the original file instead of a temp folder.",
    ],
    tr: [
      "Görselleri çentiğe bırak; PDF, JPG, PNG, WebP veya ICO'ya çevir.",
      "Birden fazla görseli tek PDF'te birleştir, gördüğün sırayla.",
      "Hafif, dengeli veya maks sıkıştır; istersen formatı koru.",
      "Kaydettiğin sonuç geçici klasör yerine orijinalin yanına gider.",
    ],
  },
  "1.20.23": {
    en: [
      "Apps whose icon could not be read now show their real icon instead of a letter.",
      "A failed icon lookup is retried, so a missing icon no longer stays missing.",
      "The dock's right-click menu can now show the app's own Windows menu.",
      "New \"Reset to default\" button restores the dock menu and clears extra shortcuts.",
    ],
    tr: [
      "İkonu okunamayan uygulamalar artık harf yerine gerçek ikonunu gösteriyor.",
      "Başarısız ikon okuması yeniden deneniyor; eksik ikon eksik kalmıyor.",
      "Dock'un sağ tık menüsü artık uygulamanın kendi Windows menüsünü gösterebiliyor.",
      "Yeni \"Varsayılana dön\" düğmesi menüyü geri getiriyor, ek kısayolları siliyor.",
    ],
  },
};
