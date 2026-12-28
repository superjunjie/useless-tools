import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import { FaFigma, FaGithub } from "react-icons/fa6";
import {
  HiOutlineArrowTopRightOnSquare,
  HiOutlineArchiveBox,
  HiOutlineBars3BottomLeft,
  HiOutlineBookOpen,
  HiOutlineBolt,
  HiOutlineCheck,
  HiOutlineCircleStack,
  HiOutlineCodeBracketSquare,
  HiOutlineCommandLine,
  HiOutlineDocument,
  HiOutlineDocumentDuplicate,
  HiOutlineDocumentText,
  HiOutlineFilm,
  HiOutlineFolder,
  HiOutlineLanguage,
  HiOutlineLink,
  HiOutlineMusicalNote,
  HiOutlinePaintBrush,
  HiOutlinePencilSquare,
  HiOutlinePhoto,
  HiOutlinePresentationChartBar,
  HiOutlineStar,
  HiOutlineTableCells,
  HiOutlineTrash,
  HiStar,
} from "react-icons/hi2";
import { getLinkIcon } from "../lib/backend";
import {
  KIND_LABELS,
  type DocumentCategory,
  deriveFavoriteName,
  fileNameFromPath,
  folderFromPath,
  getDocumentCategory,
  getDocumentPaths,
  getLinkInfo,
  isPdfLink,
  relativeTime,
  truncateText,
} from "../lib/clipboard";
import type { ClipboardItem, ClipboardKind } from "../types";

interface ClipboardCardProps {
  item: ClipboardItem;
  copied: boolean;
  onCopy: (item: ClipboardItem) => void;
  onFavorite: (item: ClipboardItem) => void;
  onRename: (item: ClipboardItem) => void;
  onDelete: (item: ClipboardItem) => void;
  onPreview: (item: ClipboardItem) => void;
  onOpenLink: (item: ClipboardItem) => void;
  onOpenPdf: (path: string) => void;
}

const KIND_ICONS: Record<ClipboardKind, IconType> = {
  text: HiOutlineDocumentText,
  link: HiOutlineLink,
  image: HiOutlinePhoto,
  document: HiOutlineFolder,
};

const DOCUMENT_ICONS: Record<DocumentCategory, IconType> = {
  pdf: HiOutlineDocumentText,
  word: HiOutlineDocument,
  spreadsheet: HiOutlineTableCells,
  presentation: HiOutlinePresentationChartBar,
  text: HiOutlineBars3BottomLeft,
  archive: HiOutlineArchiveBox,
  executable: HiOutlineCommandLine,
  code: HiOutlineCodeBracketSquare,
  image: HiOutlinePhoto,
  design: HiOutlinePaintBrush,
  video: HiOutlineFilm,
  audio: HiOutlineMusicalNote,
  ebook: HiOutlineBookOpen,
  database: HiOutlineCircleStack,
  font: HiOutlineLanguage,
  generic: HiOutlineFolder,
};

function textParts(content: string): { title: string; description: string } {
  const lines = content.split(/\r?\n/);
  const firstIndex = lines.findIndex((line) => line.trim().length > 0);
  const firstLine = firstIndex >= 0 ? lines[firstIndex].trim() : content.trim();
  const rest = firstIndex >= 0 ? lines.slice(firstIndex + 1).join("\n").trim() : "";
  return {
    title: truncateText(firstLine, 64) || "空白文本",
    description: rest,
  };
}

function LinkMedia({ host, url }: { host: string; url: string }) {
  const [iconSrc, setIconSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setIconSrc(null);
    void getLinkIcon(url).then((source) => {
      if (active) setIconSrc(source);
    });
    return () => {
      active = false;
    };
  }, [url]);

  if (iconSrc) {
    return (
      <span className="clip-media clip-media--link clip-media--favicon" aria-hidden="true">
        <img src={iconSrc} alt="" draggable={false} />
      </span>
    );
  }

  const normalized = host.toLowerCase();
  if (normalized === "github.com" || normalized.endsWith(".github.com")) {
    return (
      <span className="clip-media clip-media--link clip-media--github" aria-hidden="true">
        <FaGithub />
      </span>
    );
  }
  if (normalized.includes("figma.")) {
    return (
      <span className="clip-media clip-media--link clip-media--figma" aria-hidden="true">
        <FaFigma />
      </span>
    );
  }
  if (normalized.includes("tauri.")) {
    return (
      <span className="clip-media clip-media--link clip-media--amber" aria-hidden="true">
        <HiOutlineBolt />
      </span>
    );
  }
  return (
    <span className="clip-media clip-media--link" aria-hidden="true">
      <HiOutlineLink />
    </span>
  );
}

export function ClipboardCard({
  item,
  copied,
  onCopy,
  onFavorite,
  onRename,
  onDelete,
  onPreview,
  onOpenLink,
  onOpenPdf,
}: ClipboardCardProps) {
  const favoriteName = item.favorite ? item.favoriteName || deriveFavoriteName(item) : null;
  const linkInfo = item.kind === "link" ? getLinkInfo(item.content) : null;
  const documentPaths = getDocumentPaths(item);
  const documentCategory =
    item.kind === "document"
      ? getDocumentCategory(documentPaths[0] ?? item.title ?? "")
      : null;
  const pdfDocumentPath =
    item.kind === "document"
      ? documentPaths.find((path) => getDocumentCategory(path) === "pdf") ?? null
      : null;
  const pdfLink = item.kind === "link" && isPdfLink(item.content);
  const KindIcon = documentCategory ? DOCUMENT_ICONS[documentCategory] : KIND_ICONS[item.kind];
  const textContent = item.kind === "text" ? textParts(item.content) : null;
  const linkHost = linkInfo?.host ?? "网页链接";
  const documentTitle =
    documentPaths.length > 1
      ? `${fileNameFromPath(documentPaths[0])} 等 ${documentPaths.length} 个文件`
      : fileNameFromPath(documentPaths[0] ?? item.title ?? "文档");
  const originalTitle =
    item.kind === "text"
      ? textContent!.title
      : item.kind === "link"
        ? linkHost
        : item.kind === "image"
          ? item.title || "剪贴板图片"
          : documentTitle;
  const primaryTitle = favoriteName ?? originalTitle;
  const primaryDescription =
    item.kind === "text"
      ? favoriteName
        ? item.content
        : textContent!.description
      : item.kind === "link"
        ? item.content
        : item.kind === "image"
          ? item.imageWidth && item.imageHeight
            ? `${item.imageWidth} × ${item.imageHeight} · 点击缩略图查看原图`
            : "点击缩略图查看原图"
          : documentPaths.length > 1
            ? documentPaths.map((path) => fileNameFromPath(path)).join(" · ")
            : folderFromPath(documentPaths[0] ?? "") || documentPaths[0] || "本地文件";
  const thumbnailSrc = item.thumbnailData ?? item.imageData ?? null;

  return (
    <article
      className={`clip-card clip-card--${item.kind} ${item.favorite ? "is-favorite" : ""} ${
        copied ? "is-copied" : ""
      }`}
      onClick={() => onCopy(item)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onCopy(item);
        }
      }}
      tabIndex={0}
      aria-label={`点击复制：${primaryTitle}`}
    >
      {item.kind === "link" ? (
        <LinkMedia host={linkHost} url={item.content} />
      ) : item.kind === "image" ? (
        <button
          className="clip-media-button"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onPreview(item);
          }}
          aria-label={`预览图片：${primaryTitle}`}
        >
          <span className="clip-media clip-media--image" aria-hidden="true">
            {thumbnailSrc ? (
              <img src={thumbnailSrc} alt="" draggable={false} />
            ) : (
              <HiOutlinePhoto />
            )}
          </span>
        </button>
      ) : (
        <span
          className={`clip-media clip-media--${item.kind} ${
            documentCategory ? `clip-media--file-${documentCategory}` : ""
          }`}
          aria-hidden="true"
        >
          <KindIcon />
        </span>
      )}

      <div className="clip-main">
        <div className="clip-title-row">
          {item.favorite && <HiStar className="favorite-title-star" aria-hidden="true" />}
          <h3
            className={`clip-title ${item.favorite ? "clip-title--favorite" : ""}`}
            title={favoriteName ?? item.content}
          >
            {primaryTitle}
          </h3>
        </div>

        {primaryDescription && (
          <p
            className={`clip-description ${
              item.kind === "text" ? "clip-description--multiline" : ""
            }`}
          >
            {primaryDescription}
          </p>
        )}

        <div className="clip-meta">
          <span>{KIND_LABELS[item.kind]}</span>
          <i aria-hidden="true">·</i>
          <span>{relativeTime(item.createdAt)}</span>
          {item.kind === "document" && documentPaths.length > 1 && (
            <>
              <i aria-hidden="true">·</i>
              <span>{documentPaths.length} 个文件</span>
            </>
          )}
        </div>
      </div>

      <div className="clip-actions" aria-label="记录操作">
        <button
          className={`action-btn ${item.favorite ? "is-starred" : ""}`}
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onFavorite(item);
          }}
          aria-label={item.favorite ? "取消收藏" : "收藏"}
          aria-pressed={item.favorite}
          data-tip={item.favorite ? "取消收藏" : "收藏"}
        >
          {item.favorite ? <HiStar aria-hidden="true" /> : <HiOutlineStar aria-hidden="true" />}
        </button>
        {item.kind === "link" && (
          <button
            className="action-btn action-btn--jump"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpenLink(item);
            }}
            aria-label={pdfLink ? "在浏览器中打开 PDF" : "打开链接"}
            data-tip={pdfLink ? "浏览器打开 PDF" : "打开链接"}
          >
            <HiOutlineArrowTopRightOnSquare aria-hidden="true" />
          </button>
        )}
        {pdfDocumentPath && (
          <button
            className="action-btn action-btn--jump"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpenPdf(pdfDocumentPath);
            }}
            aria-label="在浏览器中打开 PDF"
            data-tip="浏览器打开 PDF"
          >
            <HiOutlineArrowTopRightOnSquare aria-hidden="true" />
          </button>
        )}
        <button
          className={`action-btn ${copied ? "is-copied" : ""}`}
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onCopy(item);
          }}
          aria-label={copied ? "已复制" : "复制到剪贴板"}
          data-tip={copied ? "已复制" : "复制"}
        >
          {copied ? (
            <HiOutlineCheck aria-hidden="true" />
          ) : (
            <HiOutlineDocumentDuplicate aria-hidden="true" />
          )}
        </button>
        {item.favorite && (
          <button
            className="action-btn"
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onRename(item);
            }}
            aria-label="修改收藏名称"
            data-tip="改名"
          >
            <HiOutlinePencilSquare aria-hidden="true" />
          </button>
        )}
        <button
          className="action-btn action-btn--danger"
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(item);
          }}
          aria-label={item.favorite ? "删除收藏" : "删除记录"}
          data-tip="删除"
        >
          <HiOutlineTrash aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
