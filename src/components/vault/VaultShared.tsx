import { useState, type ReactNode } from "react";
import {
  HiOutlineCheck,
  HiOutlineDocumentDuplicate,
  HiOutlineExclamationCircle,
  HiOutlineEye,
  HiOutlineEyeSlash,
  HiOutlineLockClosed,
} from "react-icons/hi2";
import type { VaultProgressEvent } from "../../types";
import { vaultPasswordStrength } from "../../lib/vaultFormat";

export interface VaultNativeDrop {
  seq: number;
  paths: string[];
  x: number;
  y: number;
}

export function VaultSection({
  step,
  title,
  subtitle,
  action,
  children,
}: {
  step: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="vault-card">
      <div className="vault-card-head">
        <div className="vault-card-heading">
          <span className="vault-step">{step}</span>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        {action && <div className="vault-card-action">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function VaultPasswordField({
  value,
  onChange,
  label,
  placeholder,
  strength = false,
  testId,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  strength?: boolean;
  testId?: string;
}) {
  const [visible, setVisible] = useState(false);
  const score = vaultPasswordStrength(value);
  return (
    <div className="vault-password-field">
      <div className="vault-label-row">
        <label className="vault-label">
          <HiOutlineLockClosed aria-hidden="true" />
          {label}
        </label>
        {strength && <span className={`vault-strength-text s${score.score}`}>{score.label}</span>}
      </div>
      <div className="vault-password-wrap">
        <input
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          data-testid={testId}
        />
        <button
          type="button"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? "隐藏密码" : "显示密码"}
          title={visible ? "隐藏密码" : "显示密码"}
        >
          {visible ? <HiOutlineEyeSlash /> : <HiOutlineEye />}
        </button>
      </div>
      {strength && (
        <div className="vault-strength-meter">
          <div className="vault-strength-bars">
            {[1, 2, 3, 4].map((n) => (
              <i key={n} className={score.score >= n ? `active s${n}` : ""} />
            ))}
          </div>
          <span>{score.hint}</span>
        </div>
      )}
    </div>
  );
}

export function VaultProgress({ value }: { value: VaultProgressEvent | null }) {
  if (!value || value.percent >= 100) return null;
  return (
    <div className="vault-progress" role="status" aria-live="polite">
      <div>
        <span>{value.message}</span>
        <strong>{value.percent}%</strong>
      </div>
      <div className="vault-progress-track">
        <i style={{ width: `${value.percent}%` }} />
      </div>
    </div>
  );
}

export function VaultError({
  message,
  onClose,
}: {
  message: string | null;
  onClose: () => void;
}) {
  if (!message) return null;
  return (
    <div className="vault-error" role="alert">
      <HiOutlineExclamationCircle aria-hidden="true" />
      <p>{message}</p>
      <button type="button" onClick={onClose} aria-label="关闭错误提示">×</button>
    </div>
  );
}

export function VaultCopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="vault-link-btn"
      onClick={() => {
        void navigator.clipboard
          .writeText(text)
          .then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
          })
          .catch(() => undefined);
      }}
    >
      {copied ? <HiOutlineCheck /> : <HiOutlineDocumentDuplicate />}
      {copied ? "已复制" : "复制"}
    </button>
  );
}
