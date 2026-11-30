import { useState } from 'react';
import { api, newIdempotencyKey, toApiError, type Account, type ApiError, type Transfer } from '../api';
import { AccountSelect, ErrorLine, Field, KeyField, money, toast } from '../components/ui';

interface Props {
  accounts: Account[];
  pair: { from: number; to: number } | null;
  transfers: Transfer[];
  onMoneyMoved: (t: Transfer[]) => void;
  onSeen: (t: Transfer[]) => void;
  onQuickStart: () => Promise<void>;
}

interface Last {
  from: number;
  to: number;
  amount: string;
  key: string;
  transfer: Transfer;
  note?: string;
}

export function TransferView({ accounts, pair, transfers, onMoneyMoved, onSeen, onQuickStart }: Props) {
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const name = (id: number) => byId.get(id)?.ownerName ?? `#${id}`;
  const customers = accounts.filter((a) => a.accountType === 'CUSTOMER');

  const [from, setFrom] = useState<number | ''>(pair?.from ?? '');
  const [to, setTo] = useState<number | ''>(pair?.to ?? '');
  const [amount, setAmount] = useState('25.00');
  const [key, setKey] = useState(newIdempotencyKey);
  const [last, setLast] = useState<Last | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const fromCurrency = from === '' ? undefined : byId.get(from)?.currency;
  const targets = accounts.filter((a) => a.id !== from && (!fromCurrency || a.currency === fromCurrency));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  };

  const send = () =>
    run(async () => {
      if (from === '' || to === '') return;
      const t = await api.transfer(from, to, amount, key);
      setLast({ from, to, amount, key, transfer: t });
      setKey(newIdempotencyKey());
      onMoneyMoved([t]);
      toast(`Sent ${money(t.amount)} ${t.currency}`);
    });

  const replay = () =>
    run(async () => {
      if (!last) return;
      const t = await api.transfer(last.from, last.to, last.amount, last.key);
      const same = t.id === last.transfer.id;
      setLast({
        ...last,
        note: same
          ? `Sent again with the same key: got transfer #${t.id} back, no money moved.`
          : `Unexpected: a new transfer #${t.id} was created.`,
      });
      onMoneyMoved([t]);
    });

  const conflict = () =>
    run(async () => {
      if (!last) return;
      await api.transfer(last.from, last.to, (Number(last.amount) + 1).toFixed(2), last.key);
      setLast({ ...last, note: 'Unexpected: the reused key was accepted with a different amount.' });
    });

  const reversedIds = new Set(transfers.map((t) => t.reversalOf).filter((x) => x !== null));

  const reverse = (id: number) =>
    run(async () => {
      const r = await api.reverse(id);
      onMoneyMoved([r]);
      toast(`Reversed #${id}`);
    });

  if (customers.length < 2) {
    return (
      <>
        <div className="page-head">
          <h1 className="page-title">Transfer</h1>
        </div>
        <div className="empty-state">
          <h2>You need two accounts</h2>
          <p>Create demo accounts to try a transfer in one click.</p>
          <button type="button" className="btn btn-primary" onClick={() => void run(onQuickStart)} disabled={busy}>
            {busy && <span className="spin" />} Create demo accounts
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
          <h1 className="page-title">Transfer</h1>
          <p className="page-sub">Move money between two accounts in the same currency.</p>
        </div>
      </div>

      <div className="stack">
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div className="card-body form">
            <div className="grid-2">
              <AccountSelect
                label="From"
                accounts={accounts}
                value={from}
                onChange={(v) => {
                  setFrom(v);
                  if (v !== '' && to !== '' && byId.get(to)?.currency !== byId.get(v)?.currency) setTo('');
                }}
              />
              <AccountSelect label="To" accounts={targets} value={to} onChange={setTo} />
            </div>
            <Field label="Amount">
              <input
                className="input input-amount"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <details className="advanced">
              <summary>Advanced</summary>
              <div className="form">
                <KeyField value={key} onChange={setKey} />
                <div className="row">
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!last || busy} onClick={() => void conflict()}>
                    Reuse last key with a different amount
                  </button>
                  <span className="small muted">Expect 409.</span>
                </div>
              </div>
            </details>
            <ErrorLine error={error} />
            {last && (
              <div className="result">
                <span>
                  {last.note ?? (
                    <>
                      Sent {money(last.transfer.amount)} {last.transfer.currency} to {name(last.to)}{' '}
                      <span className="mono muted">#{last.transfer.id}</span>
                    </>
                  )}
                </span>
                <div className="row" style={{ gap: 16 }}>
                  <button type="button" className="link" disabled={busy} onClick={() => void replay()}>
                    Send again with same key
                  </button>
                  <button
                    type="button"
                    className="link"
                    disabled={busy || reversedIds.has(last.transfer.id)}
                    onClick={() => void reverse(last.transfer.id)}
                  >
                    Reverse
                  </button>
                </div>
              </div>
            )}
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy || from === '' || to === ''}>
                {busy && <span className="spin" />} Send
              </button>
            </div>
          </div>
        </form>

        <Recent
          transfers={transfers}
          name={name}
          isDeposit={(t) => byId.get(t.fromAccountId)?.accountType === 'EXTERNAL'}
          reversedIds={reversedIds}
          busy={busy}
          onReverse={(id) => void reverse(id)}
          onSeen={onSeen}
        />
      </div>
    </>
  );
}

function Recent({
  transfers,
  name,
  isDeposit,
  reversedIds,
  busy,
  onReverse,
  onSeen,
}: {
  transfers: Transfer[];
  name: (id: number) => string;
  isDeposit: (t: Transfer) => boolean;
  reversedIds: Set<number | null>;
  busy: boolean;
  onReverse: (id: number) => void;
  onSeen: (t: Transfer[]) => void;
}) {
  const [find, setFind] = useState('');
  const [error, setError] = useState<ApiError | null>(null);

  const lookup = async () => {
    try {
      onSeen([await api.getTransfer(Number(find))]);
      setFind('');
      setError(null);
    } catch (e) {
      setError(toApiError(e));
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <span className="card-title">Recent transfers</span>
        <form
          className="input-group"
          onSubmit={(e) => {
            e.preventDefault();
            if (find) void lookup();
          }}
        >
          <input
            className="input mono"
            style={{ height: 32, width: 110 }}
            placeholder="Find by ID"
            value={find}
            onChange={(e) => setFind(e.target.value.replace(/\D/g, ''))}
            inputMode="numeric"
          />
          <button type="submit" className="btn btn-ghost btn-sm" disabled={!find}>
            Find
          </button>
        </form>
      </div>
      {error && (
        <div className="card-body" style={{ paddingBottom: 0 }}>
          <ErrorLine error={error} />
        </div>
      )}
      {transfers.length === 0 ? (
        <div className="empty">Transfers you make here will show up in this list.</div>
      ) : (
        <div>
          {transfers.map((t) => {
            const reversed = reversedIds.has(t.id);
            const label = t.reversalOf !== null ? 'Reversal' : isDeposit(t) ? 'Deposit' : reversed ? 'Reversed' : null;
            return (
              <div key={t.id} className="list-row">
                <span className="mono muted small" style={{ width: 36 }}>
                  #{t.id}
                </span>
                <div className="list-main">
                  <div className="list-title">
                    {name(t.fromAccountId)} <span className="muted">→</span> {name(t.toAccountId)}
                  </div>
                </div>
                {label && <span className="tag hide-sm">{label}</span>}
                <span className="amount">
                  {money(t.amount)}
                  <span className="unit">{t.currency}</span>
                </span>
                <button
                  type="button"
                  className="link small"
                  style={{ width: 56, textAlign: 'right' }}
                  disabled={busy || reversed || t.reversalOf !== null}
                  onClick={() => onReverse(t.id)}
                >
                  Reverse
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
