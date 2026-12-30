import { useEffect, useState } from "react";
import {
  HiOutlineArrowUpTray,
  HiOutlineLockClosed,
  HiOutlineLockOpen,
  HiOutlineShieldCheck,
} from "react-icons/hi2";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { ToastTone } from "../../types";
import { isTauriRuntime } from "../../lib/backend";
import { EncryptPanel } from "./EncryptPanel";
import { DecryptPanel } from "./DecryptPanel";
import type { VaultNativeDrop } from "./VaultShared";
import "./vault.css";

type VaultMode = "encrypt" | "decrypt";

export function PixelVaultPage({
  onNotify,
}: {
  onNotify: (message: string, tone?: ToastTone) => void;
}) {
  const [mode, setMode] = useState<VaultMode>("encrypt");
  const [nativeDrop, setNativeDrop] = useState<VaultNativeDrop | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "enter" || event.payload.type === "over") {
          setDragging(true);
        } else if (event.payload.type === "leave") {
          setDragging(false);
        } else if (event.payload.type === "drop") {
          setDragging(false);
          const scale = window.devicePixelRatio || 1;
          const { paths, position } = event.payload;
          setNativeDrop({
            seq: Date.now(),
            paths,
            x: position.x / scale,
            y: position.y / scale,
          });
        }
      })
      .then((fn) => {
        if (disposed) fn();
        else cleanup = fn;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  return (
    <div className="vault-page" data-testid="vault-page">
      <header className="topbar vault-topbar" data-tauri-drag-region>
        <div className="page-heading" data-tauri-drag-region>
          <div className="eyebrow" data-tauri-drag-region>
            <span className="eyebrow-line" aria-hidden="true" />
            02 / PIXEL VAULT
          </div>
          <h1>
            {mode === "encrypt" ? (
              <><span>把文件，</span><em>藏进画里。</em></>
            ) : (
              <><span>从像素里，</span><em>找回它。</em></>
            )}
          </h1>
          <p className="page-subtitle">
            {mode === "encrypt"
              ? "文档或代码仓库压缩加密后写进无损 PNG，一张或多张都能装。"
              : "自动识别分片归属，先验证密码与文件清单，再把原样目录还原出来。"}
          </p>
        </div>

        <div className="vault-mode-switch" role="tablist" aria-label="加密和解密切换" data-tauri-drag-region={undefined}>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "encrypt"}
            className={`vault-mode-tab ${mode === "encrypt" ? "is-active" : ""}`}
            onClick={() => setMode("encrypt")}
            data-testid="vault-tab-encrypt"
          >
            <HiOutlineLockClosed />
            <span>加密藏入</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "decrypt"}
            className={`vault-mode-tab ${mode === "decrypt" ? "is-active" : ""}`}
            onClick={() => setMode("decrypt")}
            data-testid="vault-tab-decrypt"
          >
            <HiOutlineLockOpen />
            <span>解密还原</span>
          </button>
        </div>
      </header>

      <div className="vault-subbar">
        <div className="vault-flow-notes">
          <span>ZIP 归档</span><i>→</i><span>Argon2id + AEAD</span><i>→</i><span>像素 LSB · 无损 PNG</span>
        </div>
        <div className="vault-local-notes">
          {!isTauriRuntime() && <span className="vault-preview-pill">网页预览 · 示例数据</span>}
          <span className="vault-local-pill"><HiOutlineShieldCheck />本地离线处理</span>
        </div>
      </div>

      <div className="vault-scroll-area">
        <div className="vault-pane-host" hidden={mode !== "encrypt"}>
          <EncryptPanel active={mode === "encrypt"} nativeDrop={nativeDrop} onNotify={onNotify} />
        </div>
        <div className="vault-pane-host" hidden={mode !== "decrypt"}>
          <DecryptPanel active={mode === "decrypt"} nativeDrop={nativeDrop} onNotify={onNotify} />
        </div>
      </div>

      {dragging && (
        <div className="vault-drop-veil" aria-hidden="true">
          <div>
            <HiOutlineArrowUpTray />
            <strong>松开即可导入到当前模式</strong>
            <span>{mode === "encrypt" ? "自动识别源文件与载体图片" : "自动识别藏图并查找同组分片"}</span>
          </div>
        </div>
      )}
    </div>
  );
}
