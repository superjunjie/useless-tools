import { HiOutlineTrash, HiOutlineXMark, HiStar } from "react-icons/hi2";

interface ClearDialogProps {
  count: number;
  favoriteCount: number;
  clearing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ClearDialog({
  count,
  favoriteCount,
  clearing,
  onCancel,
  onConfirm,
}: ClearDialogProps) {
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !clearing) onCancel();
      }}
    >
      <section
        className="dialog-card clear-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-dialog-title"
        aria-describedby="clear-dialog-description"
      >
        <button
          className="dialog-close"
          type="button"
          onClick={onCancel}
          disabled={clearing}
          aria-label="关闭"
        >
          <HiOutlineXMark aria-hidden="true" />
        </button>
        <div className="dialog-emblem dialog-emblem--red">
          <HiOutlineTrash aria-hidden="true" />
        </div>
        <span className="dialog-kicker">清空未收藏</span>
        <h2 id="clear-dialog-title">给收集箱腾点地方？</h2>
        <p className="dialog-description" id="clear-dialog-description">
          只会清理还没有收藏的记录，对应的图片缓存也会一并移除；收藏的内容会稳稳留下。
        </p>

        <div className="clear-stats">
          <div className="clear-stat">
            <strong>{count}</strong>
            <span>条将删除</span>
          </div>
          <div className="clear-stat clear-stat--keep">
            <HiStar aria-hidden="true" />
            <strong>{favoriteCount}</strong>
            <span>条将保留</span>
          </div>
        </div>

        <div className="dialog-actions">
          <button className="button button--ghost" type="button" onClick={onCancel} disabled={clearing}>
            先不清理
          </button>
          <button className="button button--danger" type="button" onClick={onConfirm} disabled={clearing}>
            <HiOutlineTrash aria-hidden="true" />
            {clearing ? "正在清理…" : `清空 ${count} 条`}
          </button>
        </div>
      </section>
    </div>
  );
}
