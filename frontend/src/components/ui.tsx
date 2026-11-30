import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { newIdempotencyKey, type Account, type ApiError } from '../api';

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function money(value: number): string {
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
}

export function signedMoney(value: number): string {
  return (value > 0 ? '+' : value < 0 ? '−' : '') + money(Math.abs(value));
}

/** "2026-11-30 01:04" in UTC. */
export function utc(iso: string | Date, seconds = false): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().slice(0, seconds ? 19 : 16).replace('T', ' ');
}

// ---------------------------------------------------------------------------
// Toasts: short confirmations at the bottom of the screen
// ---------------------------------------------------------------------------

type Toast = { id: number; text: string };
let toasts: Toast[] = [];
let toastSeq = 0;
const toastListeners = new Set<() => void>();
const emitToasts = () => toastListeners.forEach((l) => l());

export function toast(text: string) {
  const id = ++toastSeq;
  toasts = [...toasts, { id, text }].slice(-3);
  emitToasts();
  setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emitToasts();
  }, 3200);
}

export function Toasts() {
  const list = useSyncExternalStore(
    (l) => {
      toastListeners.add(l);
      return () => {
        toastListeners.delete(l);
      };
    },
    () => toasts,
  );
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Idempotency key input with a button to roll a fresh UUID. */
export function KeyField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Idempotency key">
      <div className="input-group">
        <input
          className="input mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Empty = no header"
          spellCheck={false}
        />
        <button type="button" className="btn btn-ghost" onClick={() => onChange(newIdempotencyKey())}>
          New
        </button>
      </div>
    </Field>
  );
}

export function AccountSelect({
  label,
  accounts,
  value,
  onChange,
}: {
  label: string;
  accounts: Account[];
  value: number | '';
  onChange: (id: number | '') => void;
}) {
  return (
    <Field label={label}>
      <select
        className="select"
        value={value}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      >
        <option value="">Choose an account</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.ownerName} — {money(a.balance)} {a.currency}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function ErrorLine({ error }: { error: ApiError | null }) {
  if (!error) return null;
  const p = error.problem;
  const fields = p?.errors ? Object.entries(p.errors) : [];
  return (
    <div className="error" role="alert">
      <span className="code">{error.status || 'ERR'}</span>
      <div>
        <div>{fields.length ? 'Some fields need fixing.' : (p?.detail ?? error.message)}</div>
        {fields.length > 0 && (
          <ul>
            {fields.map(([f, m]) => (
              <li key={f}>
                {f}: {m}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function StatusCode({ status }: { status: number | null }) {
  const bad = status === null || status >= 400;
  return <span className={'status' + (bad ? ' bad' : '')}>{status ?? 'NET'}</span>;
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

export function Drawer({
  title,
  actions,
  onClose,
  children,
}: {
  title: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-modal="true">
        <div className="drawer-head">
          <span className="drawer-title">{title}</span>
          <div className="row">
            {actions}
            <button type="button" className="btn btn-ghost btn-sm btn-icon" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}
