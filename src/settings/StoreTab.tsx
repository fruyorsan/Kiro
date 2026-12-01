import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Check, Crown, Eye, KeyRound, RefreshCw, Skull, Square, Trash2, Waves, Wine } from "lucide-react";
import { useT } from "../i18n";
import {
  SEASON_PREVIEW_MAX_MS,
  SEASON_SETTING,
  hasUsedPreview,
  readSeasonPreview,
  setSeasonTheme,
  startSeasonPreview,
  stopSeasonPreview,
  type SeasonEffect,
} from "../season";
import {
  LIFETIME_PRODUCT,
  STORE_PRODUCTS,
  isPremiumTheme,
  productForBenefit,
  type StoreProduct,
} from "../store/catalog";
import {
  activateLicense,
  entitlementHasTheme,
  getEntitlements,
  getLicenses,
  licenseErrorCode,
  maskKey,
  refreshLicenses,
  removeLicense,
  useEntitlements,
  type StoredLicense,
} from "../store/entitlements";

const REFRESH_AFTER_MS = 12 * 60 * 60 * 1000;

function ThemeIcon({ theme }: { theme: SeasonEffect }) {
  if (theme === "venom") return <Skull size={19} strokeWidth={1.7} />;
  if (theme === "bordeaux") return <Wine size={19} strokeWidth={1.7} />;
  return <Waves size={19} strokeWidth={1.7} />;
}

function formatChecked(ms: number): string {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function StoreTab() {
  const t = useT();
  const entitlements = useEntitlements();
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [licenses, setLicenses] = useState<StoredLicense[]>(() => getLicenses());
  const [message, setMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [preview, setPreview] = useState(() => readSeasonPreview());
  const [tick, setTick] = useState(() => Date.now());

  // A live preview runs on the real dock and notch, so this panel only counts it
  // down and offers a way out. The theme itself reverts on its own (see
  // `readSeasonPreview`), even if Settings is closed.
  useEffect(() => {
    if (!preview) return;
    const id = window.setInterval(() => {
      const live = readSeasonPreview();
      setTick(Date.now());
      if (!live) {
        setPreview(null);
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [preview]);

  const previewSecondsLeft = preview
    ? Math.max(0, Math.ceil((preview.until - tick) / 1000))
    : 0;

  const handlePreview = (theme: SeasonEffect) => {
    startSeasonPreview(theme, SEASON_PREVIEW_MAX_MS);
    const started = readSeasonPreview();
    setTick(Date.now());
    setPreview(started);
  };

  const handleStopPreview = () => {
    stopSeasonPreview();
    setPreview(null);
  };

  const syncLicenses = () => setLicenses(getLicenses());

  const resetThemeIfLocked = () => {
    const active = (localStorage.getItem(SEASON_SETTING) ?? "auto").toLowerCase();
    if (isPremiumTheme(active) && !entitlementHasTheme(getEntitlements(), active)) {
      setSeasonTheme("auto");
      void invoke("save_setting", { key: SEASON_SETTING, value: "auto" }).catch(() => {});
    }
  };

  const doRefresh = async (manual: boolean) => {
    setRefreshing(true);
    try {
      const result = await refreshLicenses();
      syncLicenses();
      if (result.dropped > 0) resetThemeIfLocked();
      if (result.offline) {
        setMessage({ kind: "err", text: t("store.licenses.offline") });
      } else if (manual) {
        setMessage({ kind: "ok", text: t("store.licenses.refreshed") });
      }
    } catch {
      setMessage({ kind: "err", text: t("store.licenses.offline") });
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (Date.now() - (entitlements.checkedAt || 0) < REFRESH_AFTER_MS) return;
    void doRefresh(false);
    // Only on mount: a manual refresh has its own button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleBuy = (product: StoreProduct) => {
    if (!product.checkoutUrl) {
      setMessage({ kind: "err", text: t("store.checkout.missing") });
      return;
    }
    setMessage(null);
    void openUrl(product.checkoutUrl).catch(() => {
      setMessage({ kind: "err", text: t("store.checkout.error") });
    });
  };

  const handleActivate = async () => {
    if (!keyInput.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const { product } = await activateLicense(keyInput);
      setKeyInput("");
      syncLicenses();
      setMessage({
        kind: "ok",
        text: t("store.key.ok", { name: t(product.nameKey) }),
      });
    } catch (error) {
      const code = licenseErrorCode(error);
      const text =
        code === "network"
          ? t("store.key.network")
          : code === "not-found"
            ? t("store.key.invalid")
            : code === "usage-limit"
              ? t("store.key.limit")
              : code === "unknown-product"
                ? t("store.key.unknown")
                : code === "empty"
                  ? t("store.key.empty")
                  : t("store.key.error");
      setMessage({ kind: "err", text });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = (key: string) => {
    removeLicense(key);
    syncLicenses();
    resetThemeIfLocked();
    setMessage(null);
  };

  const lifetimeOwned = entitlements.allAccess;

  return (
    <div className="store-page">
      {preview && (
        <div className={`store-preview-bar store-tone-${preview.theme}`}>
          <span className="store-preview-live" aria-hidden="true" />
          <div className="store-preview-copy">
            <strong>
              {t("store.preview.running", {
                name: t(`appearance.season.${preview.theme}`),
              })}
            </strong>
            <span>{t("store.preview.hint")}</span>
          </div>
          <span className="store-preview-timer">
            {`${String(Math.floor(previewSecondsLeft / 60)).padStart(1, "0")}:${String(
              previewSecondsLeft % 60
            ).padStart(2, "0")}`}
          </span>
          <button type="button" className="store-btn ghost" onClick={handleStopPreview}>
            <Square size={12} />
            {t("store.preview.stop")}
          </button>
        </div>
      )}

      <div className={`store-hero ${lifetimeOwned ? "is-owned" : ""}`}>
        <div className="store-hero-glow" aria-hidden="true" />
        <div className="store-hero-copy">
          <span className="store-eyebrow">
            <Crown size={13} strokeWidth={1.9} /> {t("store.hero.eyebrow")}
          </span>
          <h2>{t(LIFETIME_PRODUCT.nameKey)}</h2>
          <p>{t(LIFETIME_PRODUCT.descKey)}</p>
          <div className="store-hero-perks">
            <span><Check size={13} /> {t("store.hero.perk1")}</span>
            <span><Check size={13} /> {t("store.hero.perk2")}</span>
            <span><Check size={13} /> {t("store.hero.perk3")}</span>
          </div>
        </div>
        <div className="store-hero-buy">
          {LIFETIME_PRODUCT.oldPrice && (
            <span className="store-old-price">{LIFETIME_PRODUCT.oldPrice}</span>
          )}
          <span className="store-price">{LIFETIME_PRODUCT.price}</span>
          <button
            type="button"
            className={`store-btn primary ${lifetimeOwned ? "is-owned" : ""}`}
            disabled={lifetimeOwned || !LIFETIME_PRODUCT.checkoutUrl}
            onClick={() => handleBuy(LIFETIME_PRODUCT)}
          >
            {lifetimeOwned
              ? t("store.owned")
              : LIFETIME_PRODUCT.checkoutUrl
                ? t("store.hero.buy")
                : t("store.soon")}
          </button>
          <span className="store-hero-note">{t("store.hero.note")}</span>
        </div>
      </div>

      <section className="store-section">
        <div className="store-section-head">
          <h3>{t("store.premium")}</h3>
          <p>{t("store.premium.desc")}</p>
        </div>
        <div className="store-grid">
          {STORE_PRODUCTS.map((product) => {
            const theme = product.themes[0];
            const owned = entitlementHasTheme(entitlements, theme);
            return (
              <article key={product.nameKey} className={`store-card ${owned ? "is-owned" : ""}`}>
                <span className={`store-card-icon store-tone-${theme}`}>
                  <ThemeIcon theme={theme} />
                </span>
                <div className="store-card-copy">
                  <h4>{t(product.nameKey)}</h4>
                  <p>{t(product.descKey)}</p>
                  <span className="store-card-pets">{t("store.pets.included")}</span>
                </div>
                <div className="store-card-foot">
                  <span className="store-card-price">{product.price}</span>
                  {!owned && (
                    <button
                      type="button"
                      className="store-btn ghost"
                      disabled={hasUsedPreview(theme)}
                      onClick={() => handlePreview(theme)}
                      title={hasUsedPreview(theme) ? t("store.preview.used") : t("store.preview.button")}
                    >
                      <Eye size={13} />
                      {hasUsedPreview(theme) ? t("store.preview.used") : t("store.preview.button")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="store-btn"
                    disabled={owned}
                    onClick={() => handleBuy(product)}
                  >
                    {owned
                      ? t("store.owned")
                      : product.checkoutUrl
                        ? t("store.buy")
                        : t("store.soon")}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <section className="store-section store-key-section">
        <div className="store-section-head">
          <h3>{t("store.key.title")}</h3>
          <p>{t("store.key.desc")}</p>
        </div>
        <div className="store-key-row">
          <label className="store-key-input">
            <KeyRound size={15} strokeWidth={1.8} />
            <input
              type="text"
              spellCheck={false}
              autoComplete="off"
              value={keyInput}
              placeholder={t("store.key.placeholder")}
              onChange={(event) => setKeyInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleActivate();
              }}
            />
          </label>
          <button
            type="button"
            className="store-btn primary"
            disabled={busy || !keyInput.trim()}
            onClick={() => void handleActivate()}
          >
            {busy ? t("store.key.activating") : t("store.key.activate")}
          </button>
        </div>
        {message && <p className={`store-msg ${message.kind}`}>{message.text}</p>}
      </section>

      {licenses.length > 0 && (
        <section className="store-section">
          <div className="store-section-head store-section-head-row">
            <div>
              <h3>{t("store.licenses")}</h3>
              <p>{t("store.licenses.desc")}</p>
            </div>
            <button
              type="button"
              className="store-btn ghost"
              disabled={refreshing}
              onClick={() => void doRefresh(true)}
            >
              <RefreshCw size={13} className={refreshing ? "store-spin" : ""} />
              {t("store.licenses.refresh")}
            </button>
          </div>
          <div className="store-license-list">
            {licenses.map((license) => {
              const product = productForBenefit(license.benefitId);
              return (
                <div className="store-license-row" key={license.key}>
                  <span className="store-license-icon">
                    <KeyRound size={14} strokeWidth={1.8} />
                  </span>
                  <div className="store-license-copy">
                    <strong>{product ? t(product.nameKey) : t("store.licenses.unknown")}</strong>
                    <span>
                      {maskKey(license.key)}
                      {license.checkedAt ? ` · ${formatChecked(license.checkedAt)}` : ""}
                    </span>
                  </div>
                  <span className="store-status">{t("store.licenses.active")}</span>
                  <button
                    type="button"
                    className="store-icon-btn"
                    title={t("store.licenses.remove")}
                    aria-label={t("store.licenses.remove")}
                    onClick={() => handleRemove(license.key)}
                  >
                    <Trash2 size={14} strokeWidth={1.8} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <p className="store-footnote">{t("store.footnote")}</p>
    </div>
  );
}
