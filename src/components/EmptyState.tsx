import {
  HiOutlineArrowPath,
  HiOutlineLockClosed,
  HiOutlineMagnifyingGlass,
  HiOutlineSparkles,
} from "react-icons/hi2";
import logoUrl from "../assets/logo.png";
import type { CategoryKey } from "../types";

interface EmptyStateProps {
  category: CategoryKey;
  query: string;
  onReset: () => void;
  mobile?: boolean;
  onSyncClipboard?: () => void;
}

const categoryHints: Record<CategoryKey, string> = {
  all: "复制一段文字、一张图片或一个链接，它会自动出现在这里。",
  text: "试试复制一段文字，我们会立刻替你收好。",
  link: "复制一个 http 或 https 链接，就能在这里一键打开。",
  image: "复制或截图一张图片，历史记录里就能直接预览。",
  document: "在访达或文件管理器里复制文件，文档会自动归到这里。",
  favorite: "点亮记录右侧的星标，给常用内容起个顺手的名字。",
};

const mobileCategoryHints: Record<CategoryKey, string> = {
  all: "在任意应用复制文字或链接，回到这里会自动收录，也可以点下方按钮手动读取。",
  text: "复制一段文字，回到这里或点上方「读取剪贴板」就能收好。",
  link: "复制一个 http 或 https 链接，就能在这里一键打开。",
  image: "安卓端暂不支持从系统剪贴板读取图片。",
  document: "安卓端暂不支持读取复制的文件。",
  favorite: "点亮记录右侧的星标，给常用内容起个顺手的名字。",
};

export function EmptyState({
  category,
  query,
  onReset,
  mobile = false,
  onSyncClipboard,
}: EmptyStateProps) {
  const isSearching = Boolean(query.trim());
  const description = isSearching
    ? `没有找到包含“${query.trim()}”的内容，换个关键词，或者看看全部记录。`
    : (mobile ? mobileCategoryHints : categoryHints)[category];
  const showReset = isSearching || category !== "all";
  const showSync = !showReset && Boolean(mobile && onSyncClipboard);

  return (
    <div className={`empty-state ${mobile ? "empty-state--mobile" : ""}`}>
      <div className="empty-stage" aria-hidden="true">
        <span className="empty-glow" />
        <span className="empty-orbit empty-orbit--one" />
        <span className="empty-orbit empty-orbit--two" />
        <span className="empty-logo">
          <img src={logoUrl} alt="" draggable={false} />
        </span>
        <span className="empty-spark empty-spark--one">
          <HiOutlineSparkles />
        </span>
        <span className="empty-spark empty-spark--two">
          <HiOutlineSparkles />
        </span>
      </div>

      <span className="empty-kicker">
        {isSearching ? "NO MATCH FOUND" : "NOTHING HERE YET"}
      </span>
      <h2>{isSearching ? "没有找到相符的记录" : "这里还空空的"}</h2>
      <p>{description}</p>

      {(showReset || showSync) && (
        <button
          className="empty-action"
          type="button"
          onClick={showSync ? onSyncClipboard : onReset}
        >
          {showSync ? (
            <HiOutlineArrowPath aria-hidden="true" />
          ) : isSearching ? (
            <HiOutlineMagnifyingGlass aria-hidden="true" />
          ) : (
            <HiOutlineArrowPath aria-hidden="true" />
          )}
          {showSync ? "读取剪贴板" : isSearching ? "清空搜索" : "查看全部记录"}
        </button>
      )}

      {mobile && (
        <span className="empty-footnote">
          <HiOutlineLockClosed aria-hidden="true" />
          记录只保存在本机
        </span>
      )}
    </div>
  );
}
