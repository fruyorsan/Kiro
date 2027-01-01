import { useEffect, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useT } from "../i18n";
import "./WindowControls.css";

export function WindowControls({ onBeforeClose }: { onBeforeClose?: () => void | Promise<void> } = {}) {
  const t = useT();
  const [focused, setFocused] = useState(true);

  useEffect(() => {
    const unlisten = getCurrentWebviewWindow().onFocusChanged(({ payload }) => setFocused(payload));
    return () => {
      unlisten.then((fn) => fn());
    };
  }, []);

  const win = getCurrentWebviewWindow();

  const handleClose = async () => {
    try {
      await onBeforeClose?.();
    } catch {
      /* still close */
    }
    win.close().catch(() => {});
  };

  return (
    <div className={`wc${focused ? "" : " blurred"}`}>
      <button className="wc-btn minimize" aria-label={t("window.minimize")} onClick={() => win.minimize().catch(() => {})} />
      {/* Must go through close(): Rust's CloseRequested handler frees Settings /
          Calendar / Notepad. Calling hide() here kept closed pages alive in
          the shared renderer forever. */}
      <button className="wc-btn close" aria-label={t("window.close")} onClick={() => void handleClose()} />
    </div>
  );
}
