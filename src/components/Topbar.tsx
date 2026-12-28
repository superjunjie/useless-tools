import { HiOutlineArrowPath } from "react-icons/hi2";
import logoUrl from "../assets/logo.png";

interface TopbarProps {
  monitoring: boolean;
  monitoringBusy: boolean;
  onToggleMonitoring: () => void;
  mobile?: boolean;
  syncing?: boolean;
  onSyncClipboard?: () => void;
}

export function Topbar({
  monitoring,
  monitoringBusy,
  onToggleMonitoring,
  mobile = false,
  syncing = false,
  onSyncClipboard,
}: TopbarProps) {
  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="mobile-brand">
        <img src={logoUrl} alt="" draggable={false} />
        <div>
          <strong>莓用良品</strong>
          <span>ANDROID · 剪贴板历史</span>
        </div>
      </div>

      <div className="page-heading" data-tauri-drag-region>
        <div className="eyebrow" data-tauri-drag-region>
          <span className="eyebrow-line" aria-hidden="true" />
          01 / CLIPBOARD HISTORY
        </div>
        <h1>
          <span>你复制过的，</span>
          <em>都在这儿。</em>
        </h1>
        <p className="page-subtitle">
          文本、链接、图片和文档自动分好类；收藏的内容会单独、稳稳地收着。
        </p>
      </div>

      <div className="topbar-actions">
        {mobile && onSyncClipboard && (
          <button
            className={`mobile-sync-button ${syncing ? "is-syncing" : ""}`}
            type="button"
            onClick={onSyncClipboard}
            disabled={syncing}
            aria-label="读取系统剪贴板"
            title="读取系统剪贴板"
          >
            <HiOutlineArrowPath aria-hidden="true" />
            <span>读取剪贴板</span>
          </button>
        )}
        <button
          className={`recording-control ${monitoring ? "is-on" : ""}`}
          type="button"
          role="switch"
          aria-checked={monitoring}
          aria-label="自动记录剪贴板"
          onClick={onToggleMonitoring}
          disabled={monitoringBusy}
          title={monitoring ? "点击暂停自动记录" : "点击开启自动记录"}
        >
          <span className="recording-copy">
            <strong>{monitoring ? "自动记录中" : "已暂停记录"}</strong>
            <small>
              {monitoring
                ? mobile
                  ? "回到应用时自动读取剪贴板"
                  : "复制后自动收入收集箱"
                : "开启后继续记录新内容"}
            </small>
          </span>
          <span className="recording-switch" aria-hidden="true">
            <i />
          </span>
        </button>
      </div>
    </header>
  );
}
