import { HiOutlineExclamationTriangle, HiOutlineTrash, HiOutlineXMark } from "react-icons/hi2";
import type { ClipboardItem } from "../types";
import { excerptForItem, KIND_LABELS } from "../lib/clipboard";

interface DeleteDialogProps {
  item: ClipboardItem;
  deleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function DeleteDialog({ item, deleting, onCancel, onConfirm }: DeleteDialogProps) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !deleting) onCancel();
      }}
    >
      <section
        className="dialog-card delete-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-dialog-title"
        aria-describedby="delete-dialog-description"
      >
        <button
          className="dialog-close"
          type="button"
          onClick={onCancel}
          disabled={deleting}
          aria-label="关闭"
        >
          <HiOutlineXMark aria-hidden="true" />
        </button>
        <div className="dialog-emblem dialog-emblem--red">
          <HiOutlineTrash aria-hidden="true" />
        </div>
        <span className="dialog-kicker">删除记录</span>
        <h2 id="delete-dialog-title">真的要和它说再见吗？</h2>
        <p className="dialog-description" id="delete-dialog-description">
          删除后就找不回来了。如果只是暂时不想看到，收藏或保留它会更稳妥。
        </p>
        <div className="dialog-preview">
          <span className={`kind-tile kind-tile--small kind-tile--${item.kind}`} aria-hidden="true">
            <HiOutlineExclamationTriangle />
          </span>
          <div className="dialog-preview-copy">
            <span>{KIND_LABELS[item.kind]}</span>
            <strong>{excerptForItem(item)}</strong>
          </div>
        </div>
        <div className="dialog-actions">
          <button className="button button--ghost" type="button" onClick={onCancel} disabled={deleting}>
            先留着
          </button>
          <button className="button button--danger" type="button" onClick={onConfirm} disabled={deleting}>
            <HiOutlineTrash aria-hidden="true" />
            {deleting ? "正在删除…" : "确认删除"}
          </button>
        </div>
      </section>
    </div>
  );
}
