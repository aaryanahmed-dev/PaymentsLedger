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

/** One line of a test's output panel. */
type OutLine =
  | { kind: 'cmd' | 'note' | 'pass' | 'fail'; text: string }
  | { kind: 'hit'; hit: Hit }
  | { kind: 'kv'; key: string; value: string; bad?: boolean };

interface Verdict {
  pass: boolean;
  ok: number;
  refused: number;
  n: number;
  line: string;
  output: OutLine[];
}

/** The outcome of one request fired by a test. */
interface Hit {
  i: number;
  status: number;
  result: string;
  ms: number;
}

/** Fires n transfers at once and tallies the responses. */
async function fire(from: number, to: number, amount: string, keys: string[]) {
  const hits: Hit[] = [];
  const created: Transfer[] = [];
  let refused = 0;
  let other = 0;
  await Promise.all(
    keys.map(async (k, i) => {
      const started = performance.now();
      try {
        const t = await api.transfer(from, to, amount, k);
        created.push(t);
        hits.push({ i: i + 1, status: 201, result: `transfer #${t.id}`, ms: performance.now() - started });
      } catch (e) {
        const err = toApiError(e);
        if (err.status === 422) refused++;
        else other++;
        hits.push({
          i: i + 1,
          status: err.status,
          result: err.problem?.title ?? err.message,
          ms: performance.now() - started,
        });
      }
    }),
  );
  hits.sort((a, b) => a.i - b.i);
  const unique = [...new Map(created.map((t) => [t.id, t])).values()];
  return { created, unique, refused, other, hits };
}

const verdictLine = (pass: boolean): OutLine =>
  pass ? { kind: 'pass', text: 'PASS' } : { kind: 'fail', text: 'FAIL' };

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
      const pass = r.unique.length === affordable && r.refused === n - affordable && after >= 0;
      setRace({
        pass,
        ok: r.unique.length,
        refused: r.refused,
        n,
        line: `Balance ${money(before)} → ${money(after)}. ${affordable} of ${n} were affordable.`,
        output: [
          { kind: 'cmd', text: `GET /accounts/${from}` },
          { kind: 'kv', key: 'balance before', value: money(before) },
          { kind: 'cmd', text: `POST /transfers ×${n}  concurrent, ${amount} each, a new key per request` },
          ...r.hits.map((hit): OutLine => ({ kind: 'hit', hit })),
          { kind: 'cmd', text: `GET /accounts/${from}` },
          { kind: 'kv', key: 'balance after', value: money(after), bad: after < 0 },
          { kind: 'kv', key: 'expected', value: `${affordable} created · ${n - affordable} refused (422)` },
          {
            kind: 'kv',
            key: 'actual',
            value: `${r.unique.length} created · ${r.refused} refused${r.other ? ` · ${r.other} other errors` : ''}`,
            bad: !pass,
          },
          verdictLine(pass),
        ],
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
      const pass = r.created.length === n && r.unique.length === 1;
      setDupe({
        pass,
        ok: r.unique.length,
        refused: r.refused,
        n,
        line:
          r.unique.length === 1
            ? `All ${r.created.length} responses returned transfer #${r.unique[0].id}.`
            : `${r.unique.length} transfers were created.`,
        output: [
          { kind: 'cmd', text: `POST /transfers ×${n}  concurrent, 1.00 each` },
          { kind: 'note', text: `Idempotency-Key: ${key}  (the same on every request)` },
          ...r.hits.map((hit): OutLine => ({ kind: 'hit', hit })),
          { kind: 'kv', key: 'expected', value: `${n} successful responses · 1 transfer` },
          {
            kind: 'kv',
            key: 'actual',
            value: `${r.created.length} successful responses · ${r.unique.length} transfer${r.unique.length === 1 ? '' : 's'}`,
            bad: !pass,
          },
          verdictLine(pass),
        ],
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
                <VerdictWord pass={report.balanced} />
                <span className="soft">
                  Sum {money(report.ledgerTotal)} across {report.entriesChecked} entries.
                  {report.mismatches.length > 0 && ` ${report.mismatches.length} accounts don't match.`}
                </span>
                <Output lines={reconciliationOutput(report)} />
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
      <VerdictWord pass={v.pass} />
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
      <Output lines={v.output} />
    </div>
  );
}

function VerdictWord({ pass }: { pass: boolean }) {
  return (
    <div className={'verdict-word ' + (pass ? 'pass' : 'fail')}>
      <span className="dot on" />
      {pass ? 'Pass' : 'Fail'}
    </div>
  );
}

function reconciliationOutput(report: ReconciliationReport): OutLine[] {
  return [
    { kind: 'cmd', text: 'GET /admin/reconciliation' },
    { kind: 'kv', key: 'checked at', value: new Date(report.checkedAt).toLocaleString() },
    { kind: 'kv', key: 'accounts checked', value: String(report.accountsChecked) },
    { kind: 'kv', key: 'entries checked', value: String(report.entriesChecked) },
    { kind: 'kv', key: 'sum of all entries', value: money(report.ledgerTotal), bad: report.ledgerTotal !== 0 },
    ...(report.mismatches.length === 0
      ? [{ kind: 'kv', key: 'mismatched accounts', value: 'none' } as OutLine]
      : report.mismatches.map(
          (m): OutLine => ({
            kind: 'kv',
            key: `account #${m.accountId}`,
            value: `balance ${money(m.balance)} ≠ entries ${money(m.entriesSum)} (off by ${money(m.difference)})`,
            bad: true,
          }),
        )),
    verdictLine(report.balanced),
  ];
}

/** Terminal-style output: every request the test made and what came back. */
function Output({ lines }: { lines: OutLine[] }) {
  return (
    <details className="test-output" open>
      <summary>Output</summary>
      <div className="code">
        {lines.map((l, idx) => {
          switch (l.kind) {
            case 'cmd':
              return (
                <div key={idx} className="out-cmd">
                  <span className="out-prompt">$</span> {l.text}
                </div>
              );
            case 'note':
              return (
                <div key={idx} className="out-note">
                  {l.text}
                </div>
              );
            case 'hit': {
              const { hit } = l;
              const cls = hit.status >= 200 && hit.status < 300 ? 'out-ok' : hit.status === 422 ? 'out-muted' : 'out-bad';
              return (
                <div key={idx} className="out-hit">
                  <span className="out-muted">{hit.i}</span>
                  <span className={cls}>{hit.status === 0 ? 'ERR' : hit.status}</span>
                  <span className="out-result">{hit.result}</span>
                  <span className="out-muted">{Math.round(hit.ms)} ms</span>
                </div>
              );
            }
            case 'kv':
              return (
                <div key={idx} className="out-kv">
                  <span className="out-muted">{l.key}</span>
                  <span className={l.bad ? 'out-bad' : ''}>{l.value}</span>
                </div>
              );
            case 'pass':
            case 'fail':
              return (
                <div key={idx} className={l.kind === 'pass' ? 'out-ok out-verdict' : 'out-bad out-verdict'}>
                  {l.kind === 'pass' ? '✓' : '✗'} {l.text}
                </div>
              );
          }
        })}
      </div>
    </details>
  );
}
