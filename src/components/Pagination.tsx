import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import {
  HiOutlineCheck,
  HiOutlineChevronDown,
  HiOutlineChevronLeft,
  HiOutlineChevronRight,
  HiOutlineXMark,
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
  const [pageSizeOpen, setPageSizeOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ right: 16, bottom: 64 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  function openPageSizeMenu() {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setMenuPosition({
        right: Math.max(12, Math.round(window.innerWidth - rect.right)),
        bottom: Math.max(12, Math.round(window.innerHeight - rect.top + 8)),
      });
    }
    setPageSizeOpen(true);
  }

  function choosePageSize(size: number) {
    onPageSizeChange(size);
    setPageSizeOpen(false);
  }

  useEffect(() => {
    if (!pageSizeOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPageSizeOpen(false);
    };
    const handleResize = () => setPageSizeOpen(false);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [pageSizeOpen]);

  return (
    <>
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

        <div className="page-size-control">
          <button
            ref={triggerRef}
            className="page-size-trigger"
            type="button"
            aria-haspopup="listbox"
            aria-expanded={pageSizeOpen}
            aria-label={`每页显示 ${pageSize} 条，点击修改`}
            onClick={() => (pageSizeOpen ? setPageSizeOpen(false) : openPageSizeMenu())}
          >
            <span>
              <strong>{pageSize}</strong> 条/页
            </span>
            <HiOutlineChevronDown aria-hidden="true" />
          </button>
        </div>

        <div className="pagination-controls">
          <div className="pagination-stepper">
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
        </div>
      </footer>

      {pageSizeOpen &&
        createPortal(
          <>
            <div
              className="page-size-backdrop"
              aria-hidden="true"
              onClick={() => setPageSizeOpen(false)}
            />
            <div
              className="page-size-menu"
              role="dialog"
              aria-modal="true"
              aria-label="每页显示条数"
              style={
                {
                  "--menu-right": `${menuPosition.right}px`,
                  "--menu-bottom": `${menuPosition.bottom}px`,
                } as CSSProperties
              }
            >
              <div className="page-size-sheet-head">
                <span className="page-size-menu-title">每页显示</span>
                <button
                  className="page-size-close"
                  type="button"
                  onClick={() => setPageSizeOpen(false)}
                  aria-label="关闭每页条数选择"
                >
                  <HiOutlineXMark aria-hidden="true" />
                </button>
              </div>

              <div className="page-size-options" role="listbox" aria-label="每页显示条数">
                {pageSizeOptions.map((size) => {
                  const selected = size === pageSize;
                  return (
                    <button
                      key={size}
                      className={`page-size-option ${selected ? "is-selected" : ""}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-value={size}
                      onClick={() => choosePageSize(size)}
                    >
                      <span className="page-size-option-label">
                        <strong>{size}</strong> 条/页
                      </span>
                      <span className="page-size-radio" aria-hidden="true">
                        {selected && <HiOutlineCheck />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
