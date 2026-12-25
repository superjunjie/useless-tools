import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { isTauriRuntime } from "../lib/backend";

const isWindowsDesktop =
  isTauriRuntime() && /Windows/i.test(navigator.userAgent);

function MinimizeGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3.2 8.4h9.6" />
    </svg>
  );
}

function MaximizeGlyph({ restored }: { restored: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      {restored ? (
        <>
          <path d="M5.2 4.1h7v7" />
          <rect x="3.2" y="6.1" width="7" height="7" rx="0.8" />
        </>
      ) : (
        <rect x="3.2" y="3.6" width="9.6" height="9.6" rx="1" />
      )}
    </svg>
  );
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="m3.7 3.7 8.6 8.6m0-8.6-8.6 8.6" />
    </svg>
  );
}

/**
 * Windows uses a frameless window with an overlay titlebar.
 * The drag area and controls stay transparent so the page background
 * continues underneath them; macOS keeps its native overlay traffic lights.
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!isWindowsDesktop) return;

    let disposed = false;
    let unlisten: (() => void) | undefined;
    const appWindow = getCurrentWindow();

    const syncMaximized = () => {
      appWindow
        .isMaximized()
        .then((value) => {
          if (!disposed) setMaximized(value);
        })
        .catch(() => undefined);
    };

    syncMaximized();
    appWindow
      .onResized(syncMaximized)
      .then((cleanup) => {
        if (disposed) cleanup();
        else unlisten = cleanup;
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  if (!isWindowsDesktop) return null;

  const appWindow = getCurrentWindow();

  return (
    <>
      <div
        className="titlebar-drag-region"
        data-tauri-drag-region
        aria-hidden="true"
      />
      <div className="window-controls" role="group" aria-label="窗口控制">
        <button
          className="window-control"
          type="button"
          aria-label="最小化"
          title="最小化"
          onClick={() => {
            void appWindow.minimize().catch(() => undefined);
          }}
        >
          <MinimizeGlyph />
        </button>
        <button
          className="window-control"
          type="button"
          aria-label={maximized ? "向下还原" : "最大化"}
          title={maximized ? "向下还原" : "最大化"}
          onClick={() => {
            void appWindow.toggleMaximize().catch(() => undefined);
          }}
        >
          <MaximizeGlyph restored={maximized} />
        </button>
        <button
          className="window-control window-control--close"
          type="button"
          aria-label="关闭到托盘"
          title="关闭到托盘"
          onClick={() => {
            void appWindow.close().catch(() => undefined);
          }}
        >
          <CloseGlyph />
        </button>
      </div>
    </>
  );
}
