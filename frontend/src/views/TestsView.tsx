import { useState } from 'react';
import {
  api,
  newIdempotencyKey,
  toApiError,
  type Account,
  type ApiError,
  type ReconciliationReport,
  type Transfer,
} from '../api';
import { AccountSelect, ErrorLine, Field, money } from '../components/ui';

interface Props {
  accounts: Account[];
  pair: { from: number; to: number } | null;
  report: ReconciliationReport | null;
  reportLoading: boolean;
  reportError: ApiError | null;
  onRunReconciliation: () => Promise<void>;
  onMoneyMoved: (t: Transfer[]) => void;
  onQuickStart: () => Promise<void>;
}

interface Verdict {
  pass: boolean;
  ok: number;
  refused: number;
  n: number;
  line: string;
}

/** Fires n transfers at once and tallies the responses. */
async function fire(from: number, to: number, amount: string, keys: string[]) {
  const settled = await Promise.allSettled(keys.map((k) => api.transfer(from, to, amount, k)));
  const created: Transfer[] = [];
  let refused = 0;
  let other = 0;
  settled.forEach((s) => {
    if (s.status === 'fulfilled') created.push(s.value);
    else if (toApiError(s.reason).status === 422) refused++;
    else other++;
  });
  const unique = [...new Map(created.map((t) => [t.id, t])).values()];
  return { created, unique, refused, other };
}

export function TestsView({
  accounts,
  pair,
  report,
  reportLoading,
  reportError,
  onRunReconciliation,
  onMoneyMoved,
  onQuickStart,
}: Props) {
  const customers = accounts.filter((a) => a.accountType === 'CUSTOMER');
  const defaultPair = (): { from: number | ''; to: number | '' } => {
    if (pair) return pair;
    const rich = [...customers].sort((a, b) => b.balance - a.balance)[0];
    const other = rich && customers.find((a) => a.id !== rich.id && a.currency === rich.currency);
    return { from: rich?.id ?? '', to: other?.id ?? '' };
  };
  const [from, setFrom] = useState<number | ''>(() => defaultPair().from);
  const [to, setTo] = useState<number | ''>(() => defaultPair().to);
  const [count, setCount] = useState('20');
  const [amount, setAmount] = useState('10.00');

  const [race, setRace] = useState<Verdict | null>(null);
  const [dupe, setDupe] = useState<Verdict | null>(null);
  const [running, setRunning] = useState<'race' | 'dupe' | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [seeding, setSeeding] = useState(false);

  const byId = new Map(accounts.map((a) => [a.id, a]));
  const fromCurrency = from === '' ? undefined : byId.get(from)?.currency;
  const targets = accounts.filter((a) => a.id !== from && (!fromCurrency || a.currency === fromCurrency));
  const n = Math.min(Math.max(parseInt(count, 10) || 20, 2), 100);
  const ready = from !== '' && to !== '' && running === null;

  const runRace = async () => {
    if (from === '' || to === '') return;
    setRunning('race');
    setError(null);
    try {
      const before = (await api.getAccount(from)).balance;
      const cents = Math.round(Number(amount) * 100);
      const affordable = cents > 0 ? Math.min(n, Math.floor(Math.round(before * 100) / cents)) : 0;
      const keys = Array.from({ length: n }, newIdempotencyKey);
      const r = await fire(from, to, amount, keys);
      const after = (await api.getAccount(from)).balance;
      setRace({
        pass: r.unique.length === affordable && r.refused === n - affordable && after >= 0,
        ok: r.unique.length,
        refused: r.refused,
        n,
        line: `Balance ${money(before)} → ${money(after)}. ${affordable} of ${n} were affordable.`,
      });
      onMoneyMoved(r.unique);
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setRunning(null);
    }
  };

  const runDupe = async () => {
    if (from === '' || to === '') return;
    setRunning('dupe');
    setError(null);
    try {
      const key = newIdempotencyKey();
      const r = await fire(from, to, '1.00', Array(n).fill(key));
      setDupe({
        pass: r.created.length === n && r.unique.length === 1,
        ok: r.unique.length,
        refused: r.refused,
        n,
        line:
          r.unique.length === 1
            ? `All ${r.created.length} responses returned transfer #${r.unique[0].id}.`
            : `${r.unique.length} transfers were created.`,
      });
      onMoneyMoved(r.unique);
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setRunning(null);
    }
  };

  const seed = async () => {
    setSeeding(true);
    try {
      await onQuickStart();
    } catch (e) {
      setError(toApiError(e));
      setSeeding(false);
    }
  };

  if (customers.length < 2) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">Tests</h1>
        </div>
        <div className="empty-state">
          <h2>You need two accounts</h2>
          <p>The tests send money between two accounts. Create demo accounts to start.</p>
          <button type="button" className="btn btn-primary" onClick={() => void seed()} disabled={seeding}>
            {seeding && <span className="spin" />} Create demo accounts
          </button>
          <ErrorLine error={error} />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Tests</h1>
          <p className="page-sub">Check the ledger's guarantees against the live API.</p>
        </div>
      </div>

      <div className="stack">
        <div className="card">
          <div className="card-body form">
            <div className="grid-2">
              <AccountSelect
                label="From"
                accounts={customers}
                value={from}
                onChange={(v) => {
                  setFrom(v);
                  setTo('');
                }}
              />
              <AccountSelect label="To" accounts={targets} value={to} onChange={setTo} />
            </div>
            <details className="advanced">
              <summary>Settings</summary>
              <div className="grid-2 form">
                <Field label="Requests per test">
                  <input
                    className="input mono"
                    value={count}
                    onChange={(e) => setCount(e.target.value.replace(/\D/g, ''))}
                    inputMode="numeric"
                  />
                </Field>
                <Field label="Amount per transfer (overdraft test)">
                  <input
                    className="input mono"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    inputMode="decimal"
                  />
                </Field>
              </div>
            </details>
            <ErrorLine error={error} />
          </div>
        </div>

        <div className="tests">
          <div className="test">
            <span className="eyebrow">01</span>
            <h3>No overdrafts</h3>
            <p>
              Sends {n} transfers of {amount} at the same time. Only as many as the balance covers should go through.
            </p>
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void runRace()}>
              {running === 'race' && <span className="spin" />} Run
            </button>
            {race && <VerdictView v={race} okLabel="sent" noLabel="refused" />}
          </div>

          <div className="test">
            <span className="eyebrow">02</span>
            <h3>No double charges</h3>
            <p>Sends the same 1.00 transfer {n} times at once with one idempotency key. Only one should happen.</p>
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void runDupe()}>
              {running === 'dupe' && <span className="spin" />} Run
            </button>
            {dupe && <VerdictView v={dupe} okLabel="created" />}
          </div>

          <div className="test">
            <span className="eyebrow">03</span>
            <h3>Ledger balances</h3>
            <p>All entries must sum to zero, and every balance must equal its own entries.</p>
            <button
              type="button"
              className="btn btn-primary"
              disabled={reportLoading}
              onClick={() => void onRunReconciliation()}
            >
              {reportLoading && <span className="spin" />} Run
            </button>
            <ErrorLine error={reportError} />
            {report && (
              <div className="verdict">
                <div className="verdict-word">
                  <span className={'dot' + (report.balanced ? ' on' : '')} />
                  {report.balanced ? 'Pass' : 'Fail'}
                </div>
                <span className="soft">
                  Sum {money(report.ledgerTotal)} across {report.entriesChecked} entries.
                  {report.mismatches.length > 0 && ` ${report.mismatches.length} accounts don't match.`}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

function VerdictView({ v, okLabel, noLabel }: { v: Verdict; okLabel: string; noLabel?: string }) {
  const pct = (x: number) => `${(x / v.n) * 100}%`;
  return (
    <div className="verdict">
      <div className="verdict-word">
        <span className={'dot' + (v.pass ? ' on' : '')} />
        {v.pass ? 'Pass' : 'Fail'}
      </div>
      {noLabel && (
        <div className="bar" aria-hidden="true">
          <span className="ok" style={{ width: pct(v.ok) }} />
          <span className="no" style={{ width: pct(v.refused) }} />
        </div>
      )}
      <span className="mono small">
        {v.ok} {okLabel}
        {noLabel && ` · ${v.refused} ${noLabel}`}
      </span>
      <span className="soft">{v.line}</span>
    </div>
  );
}
