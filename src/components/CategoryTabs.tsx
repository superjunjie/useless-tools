import { useEffect, useRef, type ComponentType } from "react";
import {
  HiOutlineFolder,
  HiOutlineLink,
  HiOutlinePhoto,
  HiOutlineSquares2X2,
  HiOutlineStar,
  HiOutlineDocumentText,
} from "react-icons/hi2";
import type { CategoryCounts, CategoryKey } from "../types";

interface CategoryTabsProps {
  active: CategoryKey;
  counts: CategoryCounts;
  onChange: (category: CategoryKey) => void;
}

interface CategoryConfig {
  key: CategoryKey;
  label: string;
  icon: ComponentType<{ "aria-hidden"?: boolean | "true" }>;
}

const categories: CategoryConfig[] = [
  { key: "all", label: "全部", icon: HiOutlineSquares2X2 },
  { key: "text", label: "文本", icon: HiOutlineDocumentText },
  { key: "link", label: "链接", icon: HiOutlineLink },
  { key: "image", label: "图片", icon: HiOutlinePhoto },
  { key: "document", label: "文档", icon: HiOutlineFolder },
  { key: "favorite", label: "收藏", icon: HiOutlineStar },
];

export function CategoryTabs({ active, counts, onChange }: CategoryTabsProps) {
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef(new Map<CategoryKey, HTMLButtonElement>());

  function centerTab(key: CategoryKey) {
    const container = tabsRef.current;
    const tab = tabRefs.current.get(key);
    if (!container || !tab) return;
    const maxScroll = container.scrollWidth - container.clientWidth;
    if (maxScroll <= 0) return;

    const containerRect = container.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    const tabCenter =
      tabRect.left - containerRect.left + container.scrollLeft + tabRect.width / 2;
    const target = Math.max(0, Math.min(maxScroll, tabCenter - container.clientWidth / 2));
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      left: target,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }

  useEffect(() => {
    centerTab(active);
    // Only recenter when the active tab changes (including programmatic resets).
  }, [active]);

  return (
    <div
      className="category-tabs"
      role="tablist"
      aria-label="剪贴板内容分类"
      ref={tabsRef}
    >
      {categories.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          ref={(node) => {
            if (node) tabRefs.current.set(key, node);
            else tabRefs.current.delete(key);
          }}
          className={`category-tab ${active === key ? "is-active" : ""} ${
            key === "favorite" ? "category-tab--favorite" : ""
          }`}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => {
            if (key === active) centerTab(key);
            else onChange(key);
          }}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
          <span className="category-count">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}
