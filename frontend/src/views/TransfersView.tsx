import { useCallback, useEffect, useState } from 'react';
import { api, newIdempotencyKey, toApiError, type Account, type Transfer } from '../api';
import {
  AccountSelect,
  Field,
  KeyField,
  OutcomeView,
  SectionHead,
  Tabs,
  money,
  pad,
  utc,
  type Outcome,
} from '../components/ui';

interface Props {
  accounts: Account[];
  /** Accounts to pre-select, e.g. after the quick start. */
  preset: { from: number; to: number } | null;
  sessionTransfers: Transfer[];
  lookup: { id: number; nonce: number } | null;
  onMoneyMoved: (t: Transfer[]) => void;
  onSeen: (t: Transfer[]) => void;
  onOpenAccount: (id: number) => void;
}

interface LastRequest {
  from: number;
  to: number;
  amount: string;
  key: string;
  transferId: number;
}

export function TransfersView({ accounts, preset, sessionTransfers, lookup, onMoneyMoved, onSeen, onOpenAccount }: Props) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const reversedIds = new Set(sessionTransfers.filter((t) => t.reversalOf !== null).map((t) => t.reversalOf));

  const kindOf = (t: Transfer) =>
    t.reversalOf !== null ? 'REVERSAL' : byId.get(t.fromAccountId)?.accountType === 'EXTERNAL' ? 'DEPOSIT' : 'TRANSFER';

  // ---- 01 New transfer ----------------------------------------------------
  const [from, setFrom] = useState<number | ''>(preset?.from ?? '');
  const [to, setTo] = useState<number | ''>(preset?.to ?? '');
  const [amount, setAmount] = useState('25.00');
  const [key, setKey] = useState(newIdempotencyKey);
  const [rotateKey, setRotateKey] = useState(true);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [last, setLast] = useState<LastRequest | null>(null);
  const [busy, setBusy] = useState(false);

  const fromAccount = from === '' ? undefined : byId.get(from);

  const submit = async () => {
    if (from === '' || to === '') return;
    setBusy(true);
    try {
      const t = await api.transfer(from, to, amount, key);
      setOutcome({
        kind: 'ok',
        title: `201 · Transfer #${t.id} created`,
        body: `${money(t.amount)} ${t.currency} from #${t.fromAccountId} to #${t.toAccountId}. Use “Replay” to send the identical request again with the same key.`,
      });
      setLast({ from, to, amount, key, transferId: t.id });
      if (rotateKey) setKey(newIdempotencyKey());
      onMoneyMoved([t]);
    } catch (e) {
      setOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const replay = async () => {
    if (!last) return;
    setBusy(true);
    try {
      const t = await api.transfer(last.from, last.to, last.amount, last.key);
      const same = t.id === last.transferId;
      setOutcome({
        kind: 'ok',
        title: same ? `Replay returned transfer #${t.id} again: no money moved` : `Replay created NEW transfer #${t.id}`,
        body: same
          ? `Same Idempotency-Key and body → the API returned the stored response instead of transferring twice.`
          : `Expected #${last.transferId}. The idempotency guarantee did not hold.`,
      });
      onMoneyMoved([t]);
    } catch (e) {
      setOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const replayDifferentBody = async () => {
    if (!last) return;
    setBusy(true);
    try {
      const bumped = (Number(last.amount) + 1).toFixed(2);
      await api.transfer(last.from, last.to, bumped, last.key);
      setOutcome({
        kind: 'ok',
        title: 'Unexpected: the API accepted a reused key with a different body',
        body: 'Expected 409 Conflict.',
      });
    } catch (e) {
      setOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  // ---- 02 Lookup & reverse ------------------------------------------------
  const [lookupId, setLookupId] = useState('');
  const [found, setFound] = useState<Transfer | null>(null);
  const [lookupOutcome, setLookupOutcome] = useState<Outcome>(null);
  const [reverseOutcome, setReverseOutcome] = useState<Outcome>(null);

  const find = useCallback(
    async (id: number) => {
      setLookupId(String(id));
      setReverseOutcome(null);
      try {
        const t = await api.getTransfer(id);
        setFound(t);
        setLookupOutcome(null);
        onSeen([t]);
      } catch (e) {
        setFound(null);
        setLookupOutcome({ kind: 'error', error: toApiError(e) });
      }
    },
    [onSeen],
  );

  useEffect(() => {
    if (lookup) void find(lookup.id);
  }, [lookup, find]);

  const reverse = async (id: number) => {
    setBusy(true);
    try {
      const r = await api.reverse(id);
      setReverseOutcome({
        kind: 'ok',
        title: `201 · Transfer #${id} reversed by #${r.id}`,
        body: `${money(r.amount)} ${r.currency} moved back from #${r.fromAccountId} to #${r.toAccountId}. The original is kept unchanged.`,
      });
      onMoneyMoved([r]);
    } catch (e) {
      setReverseOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  // ---- 03 Concurrency lab -------------------------------------------------
  const [labMode, setLabMode] = useState<'race' | 'replay'>('race');
  const [labFrom, setLabFrom] = useState<number | ''>(preset?.from ?? '');
  const [labTo, setLabTo] = useState<number | ''>(preset?.to ?? '');
  const [labAmount, setLabAmount] = useState('10.00');
  const [labN, setLabN] = useState('20');
  const [labRunning, setLabRunning] = useState(false);
  const [labResult, setLabResult] = useState<LabResult | null>(null);

  const runLab = async () => {
    if (labFrom === '' || labTo === '') return;
    const n = Math.min(Math.max(parseInt(labN, 10) || 0, 2), 100);
    setLabN(String(n));
    setLabRunning(true);
    setLabResult(null);

    // Balance just before the run, so the expected outcome is exact.
    let balanceBefore: number | null = null;
    try {
      balanceBefore = (await api.getAccount(labFrom)).balance;
    } catch {
      /* the run below will report the error */
    }

    const sharedKey = newIdempotencyKey();
    const keys = Array.from({ length: n }, () => (labMode === 'race' ? newIdempotencyKey() : sharedKey));
    const started = performance.now();
    const settled = await Promise.allSettled(keys.map((k) => api.transfer(labFrom, labTo, labAmount, k)));
    const ms = performance.now() - started;

    const created: Transfer[] = [];
    const statuses = new Map<string, number>();
    settled.forEach((s) => {
      const code = s.status === 'fulfilled' ? '201' : String(toApiError(s.reason).status || 'NET');
      statuses.set(code, (statuses.get(code) ?? 0) + 1);
      if (s.status === 'fulfilled') created.push(s.value);
    });
    const distinct = new Set(created.map((t) => t.id));

    const cents = Math.round(Number(labAmount) * 100);
    let expected: string;
    let pass: boolean | null;
    if (labMode === 'race') {
      const affordable =
        balanceBefore !== null && cents > 0 ? Math.min(n, Math.floor(Math.round(balanceBefore * 100) / cents)) : null;
      expected =
        affordable === null
          ? 'Could not read the starting balance.'
          : `Balance before: ${money(balanceBefore!)}. Exactly ${affordable} of ${n} can be afforded; the rest must be refused with 422.`;
      pass = affordable === null ? null : distinct.size === affordable && (statuses.get('422') ?? 0) === n - affordable;
    } else {
      expected = `All ${n} requests share one key and body, so all must return the same single transfer.`;
      pass = created.length === n && distinct.size === 1;
    }

    setLabResult({ mode: labMode, n, ms, statuses, created: distinct.size, expected, pass });
    setLabRunning(false);
    const unique = [...new Map(created.map((t) => [t.id, t])).values()];
    onMoneyMoved(unique);
  };

  // ---- Render ---------------------------------------------------------------
  return (
    <>
      <section className="section">
        <SectionHead title="01 — New transfer" badge="POST /transfers" />
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="form-row">
            <AccountSelect label="From" accounts={accounts} value={from} onChange={setFrom} />
            <AccountSelect
              label="To"
              accounts={accounts.filter((a) => a.id !== from)}
              value={to}
              onChange={setTo}
              currency={fromAccount?.currency}
            />
          </div>
          <div className="form-row">
            <Field label="Amount" narrow>
              <input
                className="input mono"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <KeyField value={key} onChange={setKey} />
          </div>
          <div className="form-row" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
            <div className="form-row" style={{ alignItems: 'center' }}>
              <button type="submit" className="btn btn-solid" disabled={busy || from === '' || to === ''}>
                Send transfer →
              </button>
              <button type="button" className="btn btn-outline" disabled={busy || !last} onClick={() => void replay()}>
                Replay last (same key)
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={busy || !last}
                onClick={() => void replayDifferentBody()}
                title="Reuse the last key with amount + 1: expect 409"
              >
                Same key, new amount
              </button>
            </div>
            <label className="check">
              <input type="checkbox" checked={rotateKey} onChange={(e) => setRotateKey(e.target.checked)} />
              New key after success
            </label>
          </div>
          <OutcomeView outcome={outcome} />
        </form>
      </section>

      <section className="section">
        <SectionHead title="02 — Look up & reverse" badge="GET /transfers/{id}" />
        <div className="section-body form">
          <form
            className="form-row"
            onSubmit={(e) => {
              e.preventDefault();
              const id = parseInt(lookupId, 10);
              if (id > 0) void find(id);
            }}
          >
            <Field label="Transfer ID" narrow>
              <input
                className="input mono"
                value={lookupId}
                onChange={(e) => setLookupId(e.target.value.replace(/\D/g, ''))}
                inputMode="numeric"
                placeholder="1"
              />
            </Field>
            <button type="submit" className="btn btn-outline" style={{ height: 36 }} disabled={!lookupId}>
              Look up
            </button>
          </form>
          <OutcomeView outcome={lookupOutcome} />
          {found && (
            <div>
              <div className="kv">
                <div>
                  <span className="label">Transfer</span>
                  <span className="v">
                    T-{pad(found.id, 4)} · {kindOf(found)}
                  </span>
                </div>
                <div>
                  <span className="label">Amount</span>
                  <span className="v">
                    {money(found.amount)} {found.currency}
                  </span>
                </div>
                <div>
                  <span className="label">From → To</span>
                  <span className="v">
                    <button type="button" className="btn-link" onClick={() => onOpenAccount(found.fromAccountId)}>
                      #{found.fromAccountId}
                    </button>{' '}
                    →{' '}
                    <button type="button" className="btn-link" onClick={() => onOpenAccount(found.toAccountId)}>
                      #{found.toAccountId}
                    </button>
                  </span>
                </div>
                <div>
                  <span className="label">Created (UTC)</span>
                  <span className="v">{utc(found.createdAt)}</span>
                </div>
                <div>
                  <span className="label">Reversal of</span>
                  <span className="v">{found.reversalOf ? `T-${pad(found.reversalOf, 4)}` : '—'}</span>
                </div>
                <div>
                  <span className="label">Reversed in this session</span>
                  <span className="v">{reversedIds.has(found.id) ? 'YES' : 'NO'}</span>
                </div>
              </div>
              <div className="form-row" style={{ marginTop: 14 }}>
                <button
                  type="button"
                  className="btn btn-solid"
                  disabled={busy}
                  onClick={() => void reverse(found.id)}
                  title="POST /transfers/{id}/reverse"
                >
                  Reverse transfer →
                </button>
                <span className="hint">A transfer can be reversed once; reversing a reversal is a 409.</span>
              </div>
            </div>
          )}
          <OutcomeView outcome={reverseOutcome} />
        </div>
      </section>

      <section className="section">
        <SectionHead title="03 — Concurrency lab" badge="Parallel requests">
          <Tabs
            value={labMode}
            onChange={(m) => {
              setLabMode(m);
              setLabResult(null);
            }}
            options={[
              { value: 'race', label: 'Overdraft race' },
              { value: 'replay', label: 'Idempotent replay' },
            ]}
          />
        </SectionHead>
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void runLab();
          }}
        >
          <p className="hint">
            {labMode === 'race'
              ? 'Sends N transfers at once, each with its own key, from one account. Row locking must stop the account from going below zero: only as many as the balance covers may succeed.'
              : 'Sends N identical transfers at once with the same Idempotency-Key. Exactly one transfer may be created; every response must carry its id.'}
          </p>
          <div className="form-row">
            <AccountSelect label="From" accounts={accounts} value={labFrom} onChange={setLabFrom} />
            <AccountSelect
              label="To"
              accounts={accounts.filter((a) => a.id !== labFrom)}
              value={labTo}
              onChange={setLabTo}
              currency={labFrom === '' ? undefined : byId.get(labFrom)?.currency}
            />
          </div>
          <div className="form-row">
            <Field label="Amount each" narrow>
              <input
                className="input mono"
                value={labAmount}
                onChange={(e) => setLabAmount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <Field label="Requests" narrow>
              <input
                className="input mono"
                value={labN}
                onChange={(e) => setLabN(e.target.value.replace(/\D/g, ''))}
                inputMode="numeric"
              />
            </Field>
            <button
              type="submit"
              className="btn btn-solid"
              style={{ height: 36 }}
              disabled={labRunning || labFrom === '' || labTo === ''}
            >
              {labRunning ? (
                <>
                  <span className="spin" /> Running…
                </>
              ) : (
                'Fire requests →'
              )}
            </button>
          </div>
          {labResult && <LabResultView result={labResult} />}
        </form>
      </section>

      <section className="section">
        <SectionHead
          title="04 — Transfers this session"
          badge={`${sessionTransfers.length} ${sessionTransfers.length === 1 ? 'item' : 'items'}`}
        />
        {sessionTransfers.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Kind</th>
                  <th>From → To</th>
                  <th className="right">Amount</th>
                  <th className="right hide-sm">Created (UTC)</th>
                  <th className="right">Action</th>
                </tr>
              </thead>
              <tbody>
                {sessionTransfers.map((t) => {
                  const kind = kindOf(t);
                  const reversed = reversedIds.has(t.id);
                  return (
                    <tr key={t.id}>
                      <td className="id">T-{pad(t.id, 4)}</td>
                      <td>
                        <span
                          className={
                            'marker ' +
                            (reversed ? 'marker-dashed' : kind === 'REVERSAL' ? 'marker-hollow' : 'marker-solid')
                          }
                        >
                          {reversed ? 'REVERSED' : kind}
                        </span>
                      </td>
                      <td className="mono small">
                        <button type="button" className="btn-link" onClick={() => onOpenAccount(t.fromAccountId)}>
                          #{t.fromAccountId}
                        </button>{' '}
                        →{' '}
                        <button type="button" className="btn-link" onClick={() => onOpenAccount(t.toAccountId)}>
                          #{t.toAccountId}
                        </button>
                      </td>
                      <td className="num">
                        {money(t.amount)} <span className="ink-muted">{t.currency}</span>
                      </td>
                      <td className="time hide-sm">{utc(t.createdAt)}</td>
                      <td className="right">
                        <button
                          type="button"
                          className="btn btn-outline btn-mono btn-sm"
                          disabled={busy || reversed || kind === 'REVERSAL'}
                          onClick={() => {
                            setLookupId(String(t.id));
                            setFound(t);
                            setLookupOutcome(null);
                            void reverse(t.id);
                          }}
                        >
                          Reverse
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">No transfers yet. The API has no list endpoint, so this shows what you do here.</div>
        )}
      </section>
    </>
  );
}

interface LabResult {
  mode: 'race' | 'replay';
  n: number;
  ms: number;
  statuses: Map<string, number>;
  created: number;
  expected: string;
  pass: boolean | null;
}

function LabResultView({ result }: { result: LabResult }) {
  const ok = result.statuses.get('201') ?? 0;
  const refused = result.statuses.get('422') ?? 0;
  const other = result.n - ok - refused;
  const pct = (v: number) => `${(v / result.n) * 100}%`;

  return (
    <div className="outcome" style={{ gap: 12 }}>
      <div className="outcome-head" style={{ justifyContent: 'space-between' }}>
        <span className={'marker ' + (result.pass ? 'marker-solid' : result.pass === false ? 'marker-error' : 'marker-dashed')}>
          {result.pass ? 'PASS' : result.pass === false ? 'UNEXPECTED RESULT' : 'INCONCLUSIVE'}
        </span>
        <span className="label tabular">
          {result.n} requests · {result.ms.toFixed(0)}ms
        </span>
      </div>
      <div className="result-bar" aria-hidden="true">
        <span className="seg-ok" style={{ width: pct(ok) }} />
        <span className="seg-refused" style={{ width: pct(refused) }} />
        <span className="seg-other" style={{ width: pct(other) }} />
      </div>
      <div className="legend">
        {[...result.statuses.entries()]
          .sort()
          .map(([code, count]) => (
            <span key={code}>
              <i
                style={{
                  background:
                    code === '201'
                      ? 'var(--ink-primary)'
                      : code === '422'
                        ? 'repeating-linear-gradient(-45deg, var(--ink-muted) 0 1px, transparent 1px 4px)'
                        : 'var(--bg-secondary)',
                }}
              />
              {code} × {count}
            </span>
          ))}
        <span>
          DISTINCT TRANSFERS: <span className="ink">{result.created}</span>
        </span>
      </div>
      <div className="ink-sec small">{result.expected}</div>
    </div>
  );
}
