import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useT } from "../i18n";
import { setVisibleInterval } from "../hooks/visibleInterval";

export interface LyricLine {
  time_ms: number;
  text: string;
}

export interface LyricsResult {
  synced: LyricLine[];
  plain: string | null;
  source: string;
}

interface SyncedLyricsProps {
  title: string;
  artist: string;
  positionMs?: number;
  positionUpdatedAt?: number;
  durationMs?: number;
  isPlaying: boolean;
}

export function SyncedLyrics({
  title,
  artist,
  positionMs = 0,
  positionUpdatedAt,
  durationMs,
  isPlaying,
}: SyncedLyricsProps) {
  const t = useT();
  const [data, setData] = useState<LyricsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [livePos, setLivePos] = useState(positionMs);

  useEffect(() => {
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setData(null);
      return;
    }
    let alive = true;
    setLoading(true);
    const durationSecs = durationMs && durationMs > 0 ? durationMs / 1000 : undefined;
    invoke<LyricsResult>("get_synced_lyrics", {
      title: cleanTitle,
      artist: artist.trim(),
      durationSecs,
    })
      .then((res) => {
        if (alive) setData(res);
      })
      .catch(() => {
        if (alive) setData({ synced: [], plain: null, source: "error" });
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [title, artist, durationMs]);

  useEffect(() => {
    const baseAt = positionUpdatedAt || Date.now();
    const compute = () => {
      const elapsed = isPlaying ? Math.max(0, Date.now() - baseAt) : 0;
      const pos = positionMs + elapsed;
      setLivePos(durationMs && durationMs > 0 ? Math.min(pos, durationMs) : pos);
    };
    compute();
    if (!isPlaying) return;
    const id = setVisibleInterval(compute, 250);
    return () => clearInterval(id);
  }, [positionMs, positionUpdatedAt, durationMs, isPlaying]);

  const activeIdx = useMemo(() => {
    if (!data?.synced.length) return -1;
    const lines = data.synced;
    let idx = 0;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time_ms <= livePos + 200) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [data, livePos]);

  if (loading) {
    return (
      <div className="kiro-lyrics-box is-empty">
        <span className="kiro-lyrics-status">{t("music.lyricsLoading")}</span>
      </div>
    );
  }

  if (data && data.synced.length > 0) {
    const prevLine = activeIdx > 0 ? data.synced[activeIdx - 1]?.text : "";
    const curLine = activeIdx >= 0 ? data.synced[activeIdx]?.text : data.synced[0].text;
    const nextLine =
      activeIdx + 1 < data.synced.length ? data.synced[activeIdx + 1]?.text : "";

    return (
      <div className="kiro-lyrics-box" onClick={(e) => e.stopPropagation()}>
        <div className="kiro-lyrics-line is-dim">{prevLine || "\u00A0"}</div>
        <div className="kiro-lyrics-line is-active" key={`${activeIdx}-${curLine}`}>
          {curLine}
        </div>
        <div className="kiro-lyrics-line is-dim">{nextLine || "\u00A0"}</div>
      </div>
    );
  }

  if (data?.plain) {
    return (
      <div
        className="kiro-lyrics-box is-plain"
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="kiro-lyrics-plain">{data.plain}</div>
      </div>
    );
  }

  return (
    <div className="kiro-lyrics-box is-empty">
      <span className="kiro-lyrics-status">{t("music.lyricsEmpty")}</span>
    </div>
  );
}
