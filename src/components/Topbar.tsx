interface TopbarProps {
  monitoring: boolean;
  monitoringBusy: boolean;
  onToggleMonitoring: () => void;
}

export function Topbar({ monitoring, monitoringBusy, onToggleMonitoring }: TopbarProps) {
  return (
    <header className="topbar" data-tauri-drag-region>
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
          <small>{monitoring ? "复制后自动收入收集箱" : "开启后继续记录新内容"}</small>
        </span>
        <span className="recording-switch" aria-hidden="true">
          <i />
        </span>
      </button>
    </header>
  );
}
