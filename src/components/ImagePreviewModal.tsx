import { useEffect, useRef } from "react";
import {
  HiOutlineCheck,
  HiOutlineClock,
  HiOutlineDocumentDuplicate,
  HiOutlinePhoto,
  HiOutlineXMark,
  HiStar,
} from "react-icons/hi2";
import type { ClipboardItem } from "../types";
import { formatFileSize, fullTimestamp } from "../lib/clipboard";

interface ImagePreviewModalProps {
  item: ClipboardItem;
  imageData: string | null;
  loading: boolean;
  copied: boolean;
  onClose: () => void;
  onCopy: (item: ClipboardItem) => void;
}

export function ImagePreviewModal({
  item,
  imageData,
  loading,
  copied,
  onClose,
  onCopy,
}: ImagePreviewModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const fileSize = formatFileSize(item.fileSize);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  return (
    <div
      className="modal-backdrop image-preview-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="image-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-preview-title"
      >
        <header className="image-preview-header">
          <div className="image-preview-heading">
            <span className="image-preview-icon">
              <HiOutlinePhoto aria-hidden="true" />
            </span>
            <div>
              <span>图片预览</span>
              <h2 id="image-preview-title">{item.favoriteName || item.title || "剪贴板图片"}</h2>
            </div>
          </div>
          <button
            ref={closeButtonRef}
            className="preview-close"
            type="button"
            onClick={onClose}
            aria-label="关闭预览"
          >
            <HiOutlineXMark aria-hidden="true" />
          </button>
        </header>

        <div className="image-preview-stage">
          {loading ? (
            <div className="image-preview-loading" role="status">
              <span className="image-preview-spinner" aria-hidden="true" />
              <p>正在载入原图…</p>
            </div>
          ) : imageData ? (
            <img src={imageData} alt={item.favoriteName || "剪贴板图片预览"} draggable={false} />
          ) : (
            <div className="image-preview-missing">
              <HiOutlinePhoto aria-hidden="true" />
              <p>图片文件暂时无法读取</p>
            </div>
          )}
        </div>

        <footer className="image-preview-footer">
          <div className="image-preview-meta">
            {item.favorite && (
              <span className="preview-favorite">
                <HiStar aria-hidden="true" />
                {item.favoriteName || "已收藏"}
              </span>
            )}
            {item.imageWidth && item.imageHeight && (
              <span>
                {item.imageWidth} × {item.imageHeight}
              </span>
            )}
            {fileSize && <span>{fileSize}</span>}
            <span>
              <HiOutlineClock aria-hidden="true" />
              {fullTimestamp(item.createdAt)}
            </span>
          </div>
          <div className="image-preview-actions">
            <button
              className="button button--primary button--compact"
              type="button"
              onClick={() => onCopy(item)}
            >
              {copied ? (
                <HiOutlineCheck aria-hidden="true" />
              ) : (
                <HiOutlineDocumentDuplicate aria-hidden="true" />
              )}
              {copied ? "已复制图片" : "复制图片"}
            </button>
          </div>
        </footer>
      </section>
    </div>
  );
}
