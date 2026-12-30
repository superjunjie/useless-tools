import {
  HiOutlineBolt,
  HiOutlineClipboardDocumentList,
  HiOutlineLockClosed,
  HiOutlineSquares2X2,
  HiOutlineWrenchScrewdriver,
} from "react-icons/hi2";
import type { ToolKey } from "../types";
import logoUrl from "../assets/logo.png";

interface SidebarProps {
  total: number;
  mobile?: boolean;
  activeTool: ToolKey;
  onSelectTool: (tool: ToolKey) => void;
}

export function Sidebar({ total, mobile = false, activeTool, onSelectTool }: SidebarProps) {
  const shortcutKeys = /Mac|iPhone|iPad/i.test(navigator.platform)
    ? ["⌘", "⇧", "V"]
    : ["Ctrl", "Shift", "V"];

  return (
    <aside className="sidebar">
      <div className="brand-block" data-tauri-drag-region>
        <div className="brand-logo-wrap">
          <img className="brand-logo" src={logoUrl} alt="莓用良品 logo" draggable={false} />
        </div>
        <div className="brand-copy">
          <strong className="brand-name">莓用良品</strong>
          <span className="brand-english">USELESS TOOLS</span>
        </div>
      </div>

      <p className="brand-slogan" data-tauri-drag-region>
        没什么大用，但真的很好用
      </p>

      <nav className="sidebar-nav" aria-label="工具导航">
        <button
          className={`nav-item ${activeTool === "clipboard" ? "is-active" : ""}`}
          type="button"
          aria-current={activeTool === "clipboard" ? "page" : undefined}
          onClick={() => onSelectTool("clipboard")}
          data-testid="nav-clipboard"
        >
          <span className="nav-icon">
            <HiOutlineClipboardDocumentList aria-hidden="true" />
          </span>
          <span className="nav-label">
            <strong>剪贴板</strong>
            <small>CLIPBOARD</small>
          </span>
          <span className="nav-count">{total}</span>
        </button>
        {!mobile && (
        <button
          className={`nav-item ${activeTool === "vault" ? "is-active" : ""}`}
          type="button"
          aria-current={activeTool === "vault" ? "page" : undefined}
          onClick={() => onSelectTool("vault")}
          data-testid="nav-vault"
        >
          <span className="nav-icon">
            <HiOutlineSquares2X2 aria-hidden="true" />
          </span>
          <span className="nav-label">
            <strong>像素密匣</strong>
            <small>PIXEL VAULT</small>
          </span>
          <span className="nav-count">新</span>
        </button>
        )}
      </nav>

      <div className="sidebar-bottom">
        {mobile ? (
          <div className="shortcut-card">
            <span className="shortcut-kicker">
              <HiOutlineBolt aria-hidden="true" />
              同步方式
            </span>
            <p>回到应用时自动读取系统剪贴板，也可以在顶部手动读取。</p>
          </div>
        ) : activeTool === "clipboard" ? (
          <div className="shortcut-card">
            <span className="shortcut-kicker">
              <HiOutlineBolt aria-hidden="true" />
              快捷入口
            </span>
            <div className="shortcut-keys" aria-label={`快捷键 ${shortcutKeys.join(" ")}`}>
              {shortcutKeys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </div>
            <p>在任意地方按下，叫出剪贴板收集箱。</p>
          </div>
        ) : (
          <div className="shortcut-card">
            <span className="shortcut-kicker">
              <HiOutlineSquares2X2 aria-hidden="true" />
              藏图小提示
            </span>
            <p>小文件不选载体时自动配小画布；发送时务必选 PNG 原文件。</p>
          </div>
        )}

        <div className="sidebar-footer">
          <span className="footer-mark">
            <HiOutlineWrenchScrewdriver aria-hidden="true" />
          </span>
          <span className="footer-copy">
            <strong>莓用良品</strong>
            <small>v0.2.0 · 数据仅存本机</small>
          </span>
          <HiOutlineLockClosed className="footer-lock" aria-hidden="true" />
        </div>
      </div>
    </aside>
  );
}
