import {
  HiOutlineChevronDown,
  HiOutlineChevronLeft,
  HiOutlineChevronRight,
} from "react-icons/hi2";
import { buildPageNumbers } from "../lib/clipboard";

interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  pageSize: number;
  pageSizeOptions: readonly number[];
  onChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

export function Pagination({
  page,
  totalPages,
  total,
  pageSize,
  pageSizeOptions,
  onChange,
  onPageSizeChange,
}: PaginationProps) {
  const pages = buildPageNumbers(page, totalPages);
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);

  return (
    <footer className="pagination-bar" aria-label="历史记录分页">
      <p className="pagination-summary">
        {total > 0 ? (
          <>
            第 <strong>{start}–{end}</strong> 条，共 <strong>{total}</strong> 条
          </>
        ) : (
          "暂无记录"
        )}
      </p>

      <div className="pagination-controls">
        <button
          className="page-arrow"
          type="button"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
          aria-label="上一页"
        >
          <HiOutlineChevronLeft aria-hidden="true" />
        </button>

        <div className="page-numbers">
          {pages.map((entry, index) =>
            entry === "ellipsis" ? (
              <span className="page-ellipsis" key={`ellipsis-${index}`} aria-hidden="true">
                ···
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                className={`page-number ${entry === page ? "is-active" : ""}`}
                onClick={() => onChange(entry)}
                aria-current={entry === page ? "page" : undefined}
                aria-label={`第 ${entry} 页`}
              >
                {entry}
              </button>
            ),
          )}
        </div>

        <button
          className="page-arrow"
          type="button"
          disabled={page >= totalPages}
          onClick={() => onChange(page + 1)}
          aria-label="下一页"
        >
          <HiOutlineChevronRight aria-hidden="true" />
        </button>
      </div>

      <label className="page-size-control">
        <span className="sr-only">每页显示条数</span>
        <select
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
          aria-label="每页显示条数"
        >
          {pageSizeOptions.map((size) => (
            <option key={size} value={size}>
              {size} 条/页
            </option>
          ))}
        </select>
        <HiOutlineChevronDown aria-hidden="true" />
      </label>
    </footer>
  );
}
