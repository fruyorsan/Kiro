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
