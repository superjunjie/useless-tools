import type { ComponentType } from "react";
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
  return (
    <div className="category-tabs" role="tablist" aria-label="剪贴板内容分类">
      {categories.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          className={`category-tab ${active === key ? "is-active" : ""} ${
            key === "favorite" ? "category-tab--favorite" : ""
          }`}
          type="button"
          role="tab"
          aria-selected={active === key}
          onClick={() => onChange(key)}
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
          <span className="category-count">{counts[key]}</span>
        </button>
      ))}
    </div>
  );
}
