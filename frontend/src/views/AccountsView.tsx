import { useState } from 'react';
import { api, toApiError, type Account, type AccountType, type ApiError } from '../api';
import { Field, OutcomeView, SectionHead, Tabs, money, pad, utc, type Outcome } from '../components/ui';

type Filter = 'ALL' | AccountType;

export function AccountsView({
  accounts,
  loading,
  error,
  onReload,
  onOpen,
  onQuickStart,
}: {
  accounts: Account[];
  loading: boolean;
  error: ApiError | null;
  onReload: () => Promise<void>;
  onOpen: (id: number) => void;
  onQuickStart: () => Promise<{ alice: Account; bob: Account }>;
}) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [owner, setOwner] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);
  const [flashId, setFlashId] = useState<number | null>(null);

  const [quickOutcome, setQuickOutcome] = useState<Outcome>(null);
  const [quickBusy, setQuickBusy] = useState(false);

  const quickStart = async () => {
    setQuickBusy(true);
    try {
      await onQuickStart();
    } catch (e) {
      setQuickOutcome({ kind: 'error', error: toApiError(e) });
      setQuickBusy(false);
    }
  };

  const rows = filter === 'ALL' ? accounts : accounts.filter((a) => a.accountType === filter);

  const create = async () => {
    setBusy(true);
    try {
      const a = await api.createAccount(owner, currency.toUpperCase());
      setOutcome({
        kind: 'ok',
        title: `201 · Account #${a.id} created`,
        body: (
          <>
            {a.ownerName}, {a.currency}, balance {money(a.balance)}.{' '}
            <button type="button" className="btn-link" onClick={() => onOpen(a.id)}>
              Open and deposit →
            </button>
          </>
        ),
      });
      setOwner('');
      setFlashId(a.id);
      await onReload();
    } catch (e) {
      setOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="section-intro">
        <div className="kicker">
          <span className="label">Payments Ledger</span>
          <span className="ink-muted">/</span>
          <span className="label-strong" style={{ fontSize: 11 }}>
            Test Console
          </span>
        </div>
        <h1>Move money and check that the ledger still balances.</h1>
        <p>
          Create accounts, deposit and transfer funds, replay idempotent requests, fire concurrent transfers, and check
          the ledger after each step. Every request and response appears in the log.
        </p>
      </div>

      <section className="section">
        <SectionHead title="00 — Quick start" badge="1 click" />
        <div className="section-body form">
          <ol className="steps">
            <li>
              <span className="label-strong">Set up</span>
              <span className="ink-sec">Creates two EUR accounts and deposits 100.00 into the first.</span>
            </li>
            <li>
              <span className="label-strong">Transfer &amp; replay</span>
              <span className="ink-sec">Send money, then replay it with the same Idempotency-Key: no double charge.</span>
            </li>
            <li>
              <span className="label-strong">Race</span>
              <span className="ink-sec">Fire 20 parallel transfers in the concurrency lab: only what the balance covers succeeds.</span>
            </li>
            <li>
              <span className="label-strong">Verify</span>
              <span className="ink-sec">Run reconciliation: all ledger entries still sum to zero.</span>
            </li>
          </ol>
          <div className="form-row" style={{ alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-solid"
              onClick={() => void quickStart()}
              disabled={quickBusy}
            >
              {quickBusy ? (
                <>
                  <span className="spin" /> Setting up…
                </>
              ) : (
                'Create demo accounts →'
              )}
            </button>
            <span className="hint">Then you land on Transfers with both accounts selected.</span>
          </div>
          <OutcomeView outcome={quickOutcome} />
        </div>
      </section>

      <section className="section">
        <SectionHead title="01 — New account" badge="POST /accounts" />
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <div className="form-row">
            <Field label="Owner name">
              <input
                className="input"
                value={owner}
                onChange={(e) => setOwner(e.target.value)}
                placeholder="Alice Martin"
                maxLength={120}
              />
            </Field>
            <Field label="Currency" narrow>
              <input
                className="input mono"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                list="currencies"
                maxLength={5}
                spellCheck={false}
              />
              <datalist id="currencies">
                <option value="EUR" />
                <option value="USD" />
                <option value="GBP" />
              </datalist>
            </Field>
            <button type="submit" className="btn btn-solid" style={{ height: 36 }} disabled={busy}>
              Create account →
            </button>
          </div>
          <OutcomeView outcome={outcome} />
        </form>
      </section>

      <section className="section">
        <SectionHead title="02 — Accounts" badge={`${rows.length} ${rows.length === 1 ? 'item' : 'items'}`}>
          <div className="form-row" style={{ alignItems: 'center' }}>
            <Tabs<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'ALL', label: 'All' },
                { value: 'CUSTOMER', label: 'Customer' },
                { value: 'EXTERNAL', label: 'External' },
              ]}
            />
            <button
              type="button"
              className="btn btn-outline btn-mono btn-sm"
              onClick={() => void onReload()}
              disabled={loading}
            >
              {loading ? <span className="spin" /> : '↻'} Refresh
            </button>
          </div>
        </SectionHead>

        {error && (
          <div className="section-body">
            <OutcomeView outcome={{ kind: 'error', error }} />
          </div>
        )}

        {rows.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Owner</th>
                  <th>Type</th>
                  <th>CCY</th>
                  <th className="right">Balance</th>
                  <th className="right hide-sm">Created (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr
                    key={a.id}
                    className={'clickable' + (a.id === flashId ? ' is-flash' : '')}
                    onClick={() => onOpen(a.id)}
                    tabIndex={0}
                    onKeyDown={(e) => e.key === 'Enter' && onOpen(a.id)}
                  >
                    <td className="id">ACC-{pad(a.id)}</td>
                    <td className="strong">{a.ownerName}</td>
                    <td>
                      <span className={'marker ' + (a.accountType === 'CUSTOMER' ? 'marker-solid' : 'marker-hollow')}>
                        {a.accountType}
                      </span>
                    </td>
                    <td className="mono small ink-sec">{a.currency}</td>
                    <td className={'num' + (a.balance < 0 ? ' ink-sec' : '')}>{money(a.balance)}</td>
                    <td className="time hide-sm">{utc(a.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !error && <div className="empty">{loading ? 'Loading accounts…' : 'No accounts'}</div>
        )}
      </section>
    </>
  );
}
