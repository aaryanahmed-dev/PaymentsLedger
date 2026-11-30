import { useMemo, useState } from 'react';
import { api, toApiError, type Account, type ApiError, type ReconciliationReport } from '../api';
import { ErrorLine, Field, money, toast } from '../components/ui';

interface Props {
  accounts: Account[];
  loaded: boolean;
  error: ApiError | null;
  report: ReconciliationReport | null;
  onOpen: (id: number) => void;
  onCreated: () => Promise<void>;
  onQuickStart: () => Promise<void>;
  onShowTests: () => void;
}

export function AccountsView({ accounts, loaded, error, report, onOpen, onCreated, onQuickStart, onShowTests }: Props) {
  const [creating, setCreating] = useState(false);
  const [showFunding, setShowFunding] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedError, setSeedError] = useState<ApiError | null>(null);

  const customers = accounts.filter((a) => a.accountType === 'CUSTOMER');
  const visible = showFunding ? accounts : customers;

  const totals = useMemo(() => {
    const m = new Map<string, number>();
    customers.forEach((a) => m.set(a.currency, (m.get(a.currency) ?? 0) + a.balance));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [customers]);

  const seed = async () => {
    setSeeding(true);
    setSeedError(null);
    try {
      await onQuickStart();
      toast('Demo accounts ready');
    } catch (e) {
      setSeedError(toApiError(e));
      setSeeding(false);
    }
  };

  if (loaded && !error && customers.length === 0) {
    return (
      <>
        <div className="page-head">
          <div>
            <h1 className="page-title">Accounts</h1>
          </div>
        </div>
        <div className="empty-state">
          <h2>No accounts yet</h2>
          <p>Create two demo accounts with 100.00 EUR to start, or add your own.</p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn btn-primary" onClick={() => void seed()} disabled={seeding}>
              {seeding && <span className="spin" />} Create demo accounts
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setCreating(true)}>
              New account
            </button>
          </div>
          <ErrorLine error={seedError} />
        </div>
        {creating && (
          <div style={{ marginTop: 24 }}>
            <NewAccount onDone={onCreated} onCancel={() => setCreating(false)} />
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Accounts</h1>
          <p className="page-sub">Click an account to deposit, send money or see its history.</p>
        </div>
        <div className="row">
          <button type="button" className="btn btn-ghost" onClick={() => void seed()} disabled={seeding}>
            {seeding && <span className="spin" />} Demo accounts
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCreating((c) => !c)}>
            New account
          </button>
        </div>
      </div>

      <div className="stack">
        {seedError && <ErrorLine error={seedError} />}
        {creating && <NewAccount onDone={onCreated} onCancel={() => setCreating(false)} />}

        <div className="stats">
          <div className="stat">
            <div className="stat-label">Customer funds</div>
            <div className="stat-value">
              {totals.length ? money(totals[0][1]) : '0.00'}
              <span className="unit">{totals[0]?.[0] ?? ''}</span>
            </div>
          </div>
          <div className="stat">
            <div className="stat-label">Accounts</div>
            <div className="stat-value">{loaded ? customers.length : '—'}</div>
          </div>
          <button type="button" className="stat" onClick={onShowTests}>
            <div className="stat-label">Ledger</div>
            <div className="stat-value">
              {report ? (
                <>
                  <span className={'dot' + (report.balanced ? ' on' : '')} />
                  {report.balanced ? 'Balanced' : 'Unbalanced'}
                </>
              ) : (
                '—'
              )}
            </div>
          </button>
        </div>

        {error && <ErrorLine error={error} />}

        <div className="card">
          <div className="card-head">
            <span className="card-title">All accounts</span>
            <label className="row small soft" style={{ cursor: 'pointer' }}>
              <input type="checkbox" checked={showFunding} onChange={(e) => setShowFunding(e.target.checked)} />
              Show funding accounts
            </label>
          </div>
          {!loaded ? (
            <div className="empty">Loading…</div>
          ) : (
            <div>
              {visible.map((a) => (
                <button key={a.id} type="button" className="list-row" onClick={() => onOpen(a.id)}>
                  <div className="list-main">
                    <div className="list-title">{a.ownerName}</div>
                    <div className="list-sub mono">#{a.id}</div>
                  </div>
                  {a.accountType === 'EXTERNAL' && <span className="tag hide-sm">Funding</span>}
                  <span className="amount">
                    {money(a.balance)}
                    <span className="unit">{a.currency}</span>
                  </span>
                  <span className="chev">→</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function NewAccount({ onDone, onCancel }: { onDone: () => Promise<void>; onCancel: () => void }) {
  const [owner, setOwner] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const a = await api.createAccount(owner, currency);
      toast(`Created ${a.ownerName}`);
      setOwner('');
      setError(null);
      await onDone();
      onCancel();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="card-head">
        <span className="card-title">New account</span>
      </div>
      <div className="card-body form">
        <div className="grid-2">
          <Field label="Owner name">
            <input className="input" value={owner} onChange={(e) => setOwner(e.target.value)} autoFocus />
          </Field>
          <Field label="Currency">
            <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option>EUR</option>
              <option>USD</option>
              <option>GBP</option>
            </select>
          </Field>
        </div>
        <ErrorLine error={error} />
        <div className="row">
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Create
          </button>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </form>
  );
}
