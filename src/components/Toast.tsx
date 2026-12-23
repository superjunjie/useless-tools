import {
  HiOutlineCheckCircle,
  HiOutlineExclamationTriangle,
  HiOutlineInformationCircle,
  HiOutlineXMark,
} from "react-icons/hi2";
import type { ToastMessage } from "../types";
import { errorMessage } from "../lib/backend";

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function Toast({ toast, onDismiss }: ToastProps) {
  if (!toast) return null;
  const Icon =
    toast.tone === "error"
      ? HiOutlineExclamationTriangle
      : toast.tone === "info"
        ? HiOutlineInformationCircle
        : HiOutlineCheckCircle;

  return (
    <div className={`toast toast--${toast.tone}`} role="status" aria-live="polite" key={toast.id}>
      <span className="toast-icon">
        <Icon aria-hidden="true" />
      </span>
      <span className="toast-message">{errorMessage(toast.message)}</span>
      <button className="toast-close" type="button" onClick={onDismiss} aria-label="关闭提示">
        <HiOutlineXMark aria-hidden="true" />
      </button>
    </div>
  );
}
