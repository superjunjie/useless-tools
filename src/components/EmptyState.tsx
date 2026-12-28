import {
  HiOutlineArrowPath,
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
  all: "在任意应用复制文字或链接，回到这里或点上方「读取剪贴板」即可收录。",
  text: "复制一段文字，回到这里或点上方「读取剪贴板」就能收好。",
  link: "复制一个 http 或 https 链接，就能在这里一键打开。",
  image: "安卓端暂不支持从系统剪贴板读取图片。",
  document: "安卓端暂不支持读取复制的文件。",
  favorite: "点亮记录右侧的星标，给常用内容起个顺手的名字。",
};

export function EmptyState({ category, query, onReset, mobile = false }: EmptyStateProps) {
  const isSearching = Boolean(query.trim());
  return (
    <div className="empty-state">
      <div className="empty-art" aria-hidden="true">
        <span className="empty-orbit empty-orbit--one" />
        <span className="empty-orbit empty-orbit--two" />
        <img src={logoUrl} alt="" draggable={false} />
        <span className="empty-spark empty-spark--one">
          <HiOutlineSparkles />
        </span>
        <span className="empty-spark empty-spark--two">
          <HiOutlineSparkles />
        </span>
      </div>
      <h2>{isSearching ? "没有找到相符的记录" : "这里还空空的"}</h2>
      <p>
        {isSearching
          ? `没有找到包含“${query.trim()}”的内容，换个关键词，或者看看全部记录。`
          : (mobile ? mobileCategoryHints : categoryHints)[category]}
      </p>
      <button className="empty-action" type="button" onClick={onReset}>
        {isSearching ? (
          <>
            <HiOutlineMagnifyingGlass aria-hidden="true" /> 清空搜索
          </>
        ) : (
          <>
            <HiOutlineArrowPath aria-hidden="true" /> 查看全部记录
          </>
        )}
      </button>
    </div>
  );
}
