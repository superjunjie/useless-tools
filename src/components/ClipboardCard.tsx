import type { IconType } from "react-icons";
import { FaFigma, FaGithub } from "react-icons/fa6";
import {
  HiOutlineArrowTopRightOnSquare,
  HiOutlineBolt,
  HiOutlineCheck,
  HiOutlineDocumentDuplicate,
  HiOutlineDocumentText,
  HiOutlineFolder,
  HiOutlineLink,
  HiOutlinePencilSquare,
  HiOutlinePhoto,
  HiOutlineStar,
  HiOutlineTrash,
  HiStar,
} from "react-icons/hi2";
import type { ClipboardItem, ClipboardKind } from "../types";
import {
  KIND_LABELS,
  deriveFavoriteName,
  fileNameFromPath,
  folderFromPath,
  getDocumentPaths,
  getLinkInfo,
  relativeTime,
  truncateText,
} from "../lib/clipboard";

interface ClipboardCardProps {
  item: ClipboardItem;
  copied: boolean;
  onCopy: (item: ClipboardItem) => void;
  onFavorite: (item: ClipboardItem) => void;
  onRename: (item: ClipboardItem) => void;
  onDelete: (item: ClipboardItem) => void;
  onPreview: (item: ClipboardItem) => void;
  onOpenLink: (item: ClipboardItem) => void;
  onOpenDocument: (path: string) => void;
}

const KIND_ICONS: Record<ClipboardKind, IconType> = {
  text: HiOutlineDocumentText,
  link: HiOutlineLink,
  image: HiOutlinePhoto,
  document: HiOutlineFolder,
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

function LinkMedia({ host }: { host: string }) {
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
  onOpenDocument,
}: ClipboardCardProps) {
  const KindIcon = KIND_ICONS[item.kind];
  const favoriteName = item.favorite ? item.favoriteName || deriveFavoriteName(item) : null;
  const linkInfo = item.kind === "link" ? getLinkInfo(item.content) : null;
  const documentPaths = getDocumentPaths(item);
  const textContent = item.kind === "text" ? textParts(item.content) : null;
  const linkHost = linkInfo?.host ?? "网页链接";
  const imageTitle = item.title || "剪贴板图片";
  const documentTitle =
    documentPaths.length > 1
      ? `${fileNameFromPath(documentPaths[0])} 等 ${documentPaths.length} 个文件`
      : fileNameFromPath(documentPaths[0] ?? item.title ?? "文档");
  const primaryTitle =
    item.kind === "text"
      ? textContent!.title
      : item.kind === "link"
        ? linkHost
        : item.kind === "image"
          ? imageTitle
          : documentTitle;
  const primaryDescription =
    item.kind === "text"
      ? textContent!.description
      : item.kind === "link"
        ? item.content
        : item.kind === "image"
          ? item.imageWidth && item.imageHeight
            ? `${item.imageWidth} × ${item.imageHeight} · 点一下，查看原图`
            : "点一下，查看原图"
          : documentPaths.length > 1
            ? documentPaths.map((path) => fileNameFromPath(path)).join(" · ")
            : folderFromPath(documentPaths[0] ?? "") || documentPaths[0] || "本地文件";

  return (
    <article className={`clip-card clip-card--${item.kind} ${item.favorite ? "is-favorite" : ""}`}>
      {item.kind === "link" ? (
        <LinkMedia host={linkHost} />
      ) : item.kind === "image" ? (
        <button
          className="clip-media-button"
          type="button"
          onClick={() => onPreview(item)}
          aria-label={`预览图片${favoriteName ? `：${favoriteName}` : ""}`}
        >
          <span className="clip-media clip-media--image" aria-hidden="true">
            {item.imageData ? (
              <img src={item.imageData} alt="" draggable={false} />
            ) : (
              <HiOutlinePhoto />
            )}
          </span>
        </button>
      ) : (
        <span className={`clip-media clip-media--${item.kind}`} aria-hidden="true">
          <KindIcon />
        </span>
      )}

      <div className="clip-main">
        <div className="clip-title-row">
          {item.kind === "text" ? (
            <h3 className="clip-title" title={item.content}>
              {primaryTitle}
            </h3>
          ) : item.kind === "link" ? (
            <button
              className="clip-title clip-title-button"
              type="button"
              onClick={() => onOpenLink(item)}
              title={`打开 ${linkInfo?.href ?? item.content}`}
            >
              {primaryTitle}
            </button>
          ) : item.kind === "image" ? (
            <button
              className="clip-title clip-title-button"
              type="button"
              onClick={() => onPreview(item)}
              title={`预览 ${primaryTitle}`}
            >
              {primaryTitle}
            </button>
          ) : (
            <button
              className="clip-title clip-title-button"
              type="button"
              onClick={() => documentPaths[0] && onOpenDocument(documentPaths[0])}
              title={`打开 ${documentPaths[0] ?? primaryTitle}`}
            >
              {primaryTitle}
            </button>
          )}

          {item.favorite && (
            <button
              className="favorite-pill"
              type="button"
              onClick={() => onRename(item)}
              title="修改收藏名称"
            >
              <HiStar aria-hidden="true" />
              <span>{favoriteName}</span>
              <HiOutlinePencilSquare aria-hidden="true" />
            </button>
          )}
        </div>

        {primaryDescription &&
          (item.kind === "text" ? (
            <p className="clip-description clip-description--multiline">{primaryDescription}</p>
          ) : item.kind === "link" ? (
            <button
              className="clip-description clip-description-button"
              type="button"
              onClick={() => onOpenLink(item)}
              title={item.content}
            >
              {primaryDescription}
            </button>
          ) : item.kind === "image" ? (
            <button
              className="clip-description clip-description-button"
              type="button"
              onClick={() => onPreview(item)}
            >
              {primaryDescription}
            </button>
          ) : (
            <button
              className="clip-description clip-description-button"
              type="button"
              onClick={() => documentPaths[0] && onOpenDocument(documentPaths[0])}
              title={documentPaths.join("\n")}
            >
              {primaryDescription}
            </button>
          ))}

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
          onClick={() => onFavorite(item)}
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
            onClick={() => onOpenLink(item)}
            aria-label="打开链接"
            data-tip="打开链接"
          >
            <HiOutlineArrowTopRightOnSquare aria-hidden="true" />
          </button>
        )}
        <button
          className={`action-btn ${copied ? "is-copied" : ""}`}
          type="button"
          onClick={() => onCopy(item)}
          aria-label={copied ? "已复制" : "复制到剪贴板"}
          data-tip={copied ? "已复制" : "复制"}
        >
          {copied ? (
            <HiOutlineCheck aria-hidden="true" />
          ) : (
            <HiOutlineDocumentDuplicate aria-hidden="true" />
          )}
        </button>
        <button
          className="action-btn action-btn--danger"
          type="button"
          onClick={() => onDelete(item)}
          aria-label="删除记录"
          data-tip="删除"
        >
          <HiOutlineTrash aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
