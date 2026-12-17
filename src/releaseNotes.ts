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
