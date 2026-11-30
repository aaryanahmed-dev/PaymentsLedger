import { useEffect, type ReactNode } from 'react';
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

/** "2026-11-30 01:04:12" in UTC, as in the template's index table. */
export function utc(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export function accountLabel(a: Account): string {
  return `#${a.id}  ${a.ownerName} · ${a.currency} · ${money(a.balance)}`;
}

export function pad(id: number, width = 3): string {
  return String(id).padStart(width, '0');
}

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

export function SectionHead({ title, badge, children }: { title: string; badge?: ReactNode; children?: ReactNode }) {
  return (
    <div className="section-head">
      <div className="section-title">
        <span className="label-strong">{title}</span>
        {badge !== undefined && <span className="badge">{badge}</span>}
      </div>
      {children}
    </div>
  );
}

export function Field({ label, children, narrow }: { label: string; children: ReactNode; narrow?: boolean }) {
  return (
    <label className={'field' + (narrow ? ' field-narrow' : '')}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Tabs<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <div className="tabs" role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          className={o.value === value ? 'is-active' : ''}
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
    <Field label="Idempotency-Key">
      <div className="input-group">
        <input
          className="input mono"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="(empty = header omitted)"
          spellCheck={false}
        />
        <button type="button" className="btn btn-outline btn-mono" onClick={() => onChange(newIdempotencyKey())}>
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
  currency,
}: {
  label: string;
  accounts: Account[];
  value: number | '';
  onChange: (id: number | '') => void;
  /** When set, accounts in other currencies are listed last and marked. */
  currency?: string;
}) {
  const sorted = currency
    ? [...accounts].sort((a, b) => Number(a.currency !== currency) - Number(b.currency !== currency) || a.id - b.id)
    : accounts;
  return (
    <Field label={label}>
      <select
        className="select mono"
        value={value}
        onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))}
      >
        <option value="">Select account…</option>
        {sorted.map((a) => (
          <option key={a.id} value={a.id}>
            {accountLabel(a)}
            {a.accountType === 'EXTERNAL' ? '  [EXTERNAL]' : ''}
            {currency && a.currency !== currency ? '  ≠ currency' : ''}
          </option>
        ))}
      </select>
    </Field>
  );
}

// ---------------------------------------------------------------------------
// Request outcomes
// ---------------------------------------------------------------------------

export type Outcome = { kind: 'ok'; title: string; body?: ReactNode } | { kind: 'error'; error: ApiError } | null;

export function OutcomeView({ outcome }: { outcome: Outcome }) {
  if (!outcome) return null;
  if (outcome.kind === 'ok') {
    return (
      <div className="outcome outcome-ok" role="status">
        <div className="outcome-head">
          <span className="marker marker-solid">{outcome.title}</span>
        </div>
        {outcome.body && <div className="ink-sec">{outcome.body}</div>}
      </div>
    );
  }
  const { error } = outcome;
  const p = error.problem;
  return (
    <div className="outcome outcome-error" role="alert">
      <div className="outcome-head">
        <span className="status-code mono is-error">{error.status || 'ERR'}</span>
        <span className="label-strong">{p?.title ?? (error.status ? 'Request failed' : 'Network error')}</span>
      </div>
      <div className="ink-sec">{p?.detail ?? error.message}</div>
      {p?.errors && Object.keys(p.errors).length > 0 && (
        <ul>
          {Object.entries(p.errors).map(([field, msg]) => (
            <li key={field}>
              <span className="ink">{field}</span>: {msg}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function StatusCode({ status }: { status: number | null }) {
  const isError = status === null || status >= 400;
  return <span className={'status-code' + (isError ? ' is-error' : '')}>{status ?? 'NET'}</span>;
}

// ---------------------------------------------------------------------------
// Drawer
// ---------------------------------------------------------------------------

export function Drawer({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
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
          <span className="label-strong" style={{ fontWeight: 600 }}>
            {title}
          </span>
          <button type="button" className="btn btn-outline btn-mono btn-sm" onClick={onClose}>
            Esc [×]
          </button>
        </div>
        <div className="drawer-body">{children}</div>
      </aside>
    </>
  );
}
