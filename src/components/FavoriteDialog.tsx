import { useState, type FormEvent } from "react";
import {
  HiOutlineExclamationTriangle,
  HiOutlineFolder,
  HiOutlineLink,
  HiOutlinePencilSquare,
  HiOutlinePhoto,
  HiOutlineDocumentText,
  HiOutlineXMark,
  HiStar,
} from "react-icons/hi2";
import type { IconType } from "react-icons";
import type { ClipboardItem, ClipboardKind } from "../types";
import { deriveFavoriteName, excerptForItem, KIND_LABELS } from "../lib/clipboard";
import { errorMessage } from "../lib/backend";

interface FavoriteDialogProps {
  item: ClipboardItem;
  mode: "add" | "rename";
  onCancel: () => void;
  onSubmit: (name: string) => Promise<void>;
}

const KIND_ICONS: Record<ClipboardKind, IconType> = {
  text: HiOutlineDocumentText,
  link: HiOutlineLink,
  image: HiOutlinePhoto,
  document: HiOutlineFolder,
};

export function FavoriteDialog({ item, mode, onCancel, onSubmit }: FavoriteDialogProps) {
  const [name, setName] = useState(() =>
    mode === "rename" ? item.favoriteName || deriveFavoriteName(item) : deriveFavoriteName(item),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const KindIcon = KIND_ICONS[item.kind];
  const trimmed = name.trim();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmed);
    } catch (submitError) {
      setError(errorMessage(submitError));
      setSubmitting(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !submitting) onCancel();
      }}
    >
      <form
        className="dialog-card favorite-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="favorite-dialog-title"
        onSubmit={handleSubmit}
      >
        <button
          className="dialog-close"
          type="button"
          onClick={onCancel}
          disabled={submitting}
          aria-label="关闭"
        >
          <HiOutlineXMark aria-hidden="true" />
        </button>

        <div className="dialog-emblem dialog-emblem--amber">
          {mode === "add" ? <HiStar aria-hidden="true" /> : <HiOutlinePencilSquare aria-hidden="true" />}
        </div>
        <span className="dialog-kicker">{mode === "add" ? "收藏这条内容" : "编辑收藏"}</span>
        <h2 id="favorite-dialog-title">
          {mode === "add" ? "给它起个好找的名字" : "改个更好找的名字"}
        </h2>
        <p className="dialog-description">
          {mode === "add"
            ? "下次只要记得名字，就能在「收藏」里一眼找到它。"
            : "只修改收藏名称，原始内容不会发生变化。"}
        </p>

        <div className="dialog-preview">
          <span className={`kind-tile kind-tile--small kind-tile--${item.kind}`} aria-hidden="true">
            <KindIcon />
          </span>
          <div className="dialog-preview-copy">
            <span>{KIND_LABELS[item.kind]}</span>
            <strong>{excerptForItem(item)}</strong>
          </div>
        </div>

        <label className="field-label" htmlFor="favorite-name">
          收藏名称
        </label>
        <div className={`name-field ${error ? "has-error" : ""}`}>
          <input
            id="favorite-name"
            name="favorite-name"
            type="text"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如：周会灵感、设计参考、常用链接"
            maxLength={40}
            autoFocus
            onFocus={(event) => event.currentTarget.select()}
            disabled={submitting}
            autoComplete="off"
          />
          <span className="name-counter">{name.length}/40</span>
        </div>

        {error && (
          <p className="dialog-error" role="alert">
            <HiOutlineExclamationTriangle aria-hidden="true" />
            {error}
          </p>
        )}

        <div className="dialog-actions">
          <button className="button button--ghost" type="button" onClick={onCancel} disabled={submitting}>
            取消
          </button>
          <button className="button button--primary" type="submit" disabled={!trimmed || submitting}>
            {mode === "add" ? <HiStar aria-hidden="true" /> : <HiOutlinePencilSquare aria-hidden="true" />}
            {submitting ? "正在保存…" : mode === "add" ? "收藏起来" : "保存名称"}
          </button>
        </div>
      </form>
    </div>
  );
}
