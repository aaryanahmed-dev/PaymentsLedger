import { useCallback, useEffect, useState } from 'react';
import {
  api,
  newIdempotencyKey,
  toApiError,
  type Account,
  type ApiError,
  type LedgerEntry,
  type Page,
  type Transfer,
} from '../api';
import {
  AccountSelect,
  Drawer,
  Field,
  KeyField,
  OutcomeView,
  SectionHead,
  money,
  pad,
  signedMoney,
  utc,
  type Outcome,
} from './ui';

const PAGE_SIZE = 10;

export function AccountDrawer({
  accountId,
  accounts,
  onClose,
  onMoneyMoved,
  onOpenTransfer,
}: {
  accountId: number;
  accounts: Account[];
  onClose: () => void;
  onMoneyMoved: (t: Transfer[]) => void;
  onOpenTransfer: (id: number) => void;
}) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [entries, setEntries] = useState<Page<LedgerEntry> | null>(null);
  const [page, setPage] = useState(0);

  const [depositAmount, setDepositAmount] = useState('100.00');
  const [depositKey, setDepositKey] = useState(newIdempotencyKey);
  const [depositOutcome, setDepositOutcome] = useState<Outcome>(null);

  const [sendTo, setSendTo] = useState<number | ''>('');
  const [sendAmount, setSendAmount] = useState('10.00');
  const [sendKey, setSendKey] = useState(newIdempotencyKey);
  const [sendOutcome, setSendOutcome] = useState<Outcome>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(
    async (p: number) => {
      try {
        const [a, e] = await Promise.all([api.getAccount(accountId), api.entries(accountId, p, PAGE_SIZE)]);
        setAccount(a);
        setEntries(e);
        setLoadError(null);
      } catch (e) {
        setLoadError(toApiError(e));
      }
    },
    [accountId],
  );

  useEffect(() => {
    void reload(page);
  }, [reload, page]);

  const afterMove = (t: Transfer) => {
    onMoneyMoved([t]);
    if (page === 0) void reload(0);
    else setPage(0);
  };

  const deposit = async () => {
    setBusy(true);
    try {
      const t = await api.deposit(accountId, depositAmount, depositKey);
      setDepositOutcome({
        kind: 'ok',
        title: `201 · Deposit recorded as transfer #${t.id}`,
        body: `${money(t.amount)} ${t.currency} from external funding account #${t.fromAccountId}. Send again with the same key to see the replay return #${t.id} without moving money.`,
      });
      afterMove(t);
    } catch (e) {
      setDepositOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    if (sendTo === '') return;
    setBusy(true);
    try {
      const t = await api.transfer(accountId, sendTo, sendAmount, sendKey);
      setSendOutcome({
        kind: 'ok',
        title: `201 · Transfer #${t.id} created`,
        body: `${money(t.amount)} ${t.currency} to account #${t.toAccountId}.`,
      });
      setSendKey(newIdempotencyKey());
      afterMove(t);
    } catch (e) {
      setSendOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const others = accounts.filter((a) => a.id !== accountId);

  return (
    <Drawer title={`Account // #${pad(accountId)}`} onClose={onClose}>
      {loadError && (
        <div className="section-body">
          <OutcomeView outcome={{ kind: 'error', error: loadError }} />
        </div>
      )}

      {account && (
        <div className="section">
          <div className="section-body" style={{ paddingTop: 28 }}>
            <div className="label" style={{ marginBottom: 10 }}>
              Balance
            </div>
            <div className="big-number">
              {money(account.balance)}
              <span className="unit">{account.currency}</span>
            </div>
            <div className="kv" style={{ marginTop: 24 }}>
              <div>
                <span className="label">Owner</span>
                <span className="v">{account.ownerName}</span>
              </div>
              <div>
                <span className="label">Type</span>
                <span className="v">{account.accountType}</span>
              </div>
              <div>
                <span className="label">Created (UTC)</span>
                <span className="v">{utc(account.createdAt)}</span>
              </div>
              <div>
                <span className="label">Ledger entries</span>
                <span className="v">{entries?.totalElements ?? '—'}</span>
              </div>
            </div>
            {account.accountType === 'EXTERNAL' && (
              <p className="hint" style={{ marginTop: 14 }}>
                External funding account: the source of every deposit in {account.currency}. Its balance goes negative
                by design, mirroring the money that entered the system.
              </p>
            )}
          </div>
        </div>
      )}

      <div className="section">
        <SectionHead title="01 — Deposit" badge="POST /deposits" />
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void deposit();
          }}
        >
          <div className="form-row">
            <Field label="Amount" narrow>
              <input
                className="input mono"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <KeyField value={depositKey} onChange={setDepositKey} />
          </div>
          <div className="form-row">
            <button type="submit" className="btn btn-solid" disabled={busy}>
              Deposit →
            </button>
            <span className="hint">EUR, USD and GBP only. At most 2 decimal places.</span>
          </div>
          <OutcomeView outcome={depositOutcome} />
        </form>
      </div>

      <div className="section">
        <SectionHead title="02 — Send money" badge="POST /transfers" />
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <AccountSelect
            label="To account"
            accounts={others}
            value={sendTo}
            onChange={setSendTo}
            currency={account?.currency}
          />
          <div className="form-row">
            <Field label="Amount" narrow>
              <input
                className="input mono"
                value={sendAmount}
                onChange={(e) => setSendAmount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <KeyField value={sendKey} onChange={setSendKey} />
          </div>
          <div className="form-row">
            <button type="submit" className="btn btn-solid" disabled={busy || sendTo === ''}>
              Send →
            </button>
          </div>
          <OutcomeView outcome={sendOutcome} />
        </form>
      </div>

      <div className="section">
        <SectionHead title="03 — Ledger entries" badge={entries ? `${entries.totalElements} rows` : '—'} />
        {entries && entries.content.length > 0 ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Entry</th>
                    <th>Transfer</th>
                    <th className="right">Amount</th>
                    <th className="right">Created (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.content.map((e) => (
                    <tr key={e.id} className="clickable" onClick={() => onOpenTransfer(e.transferId)}>
                      <td className="id">E-{pad(e.id, 4)}</td>
                      <td className="mono small">T-{pad(e.transferId, 4)} ↗</td>
                      <td className={'num' + (e.amount < 0 ? ' ink-sec' : ' ink')}>{signedMoney(e.amount)}</td>
                      <td className="time">{utc(e.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pager">
              <span className="label">
                Page {entries.page + 1} / {Math.max(entries.totalPages, 1)}
              </span>
              <div className="tabs">
                <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>
                  ← Newer
                </button>
                <button type="button" disabled={page + 1 >= entries.totalPages} onClick={() => setPage(page + 1)}>
                  Older →
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="empty">{entries ? 'No entries yet — make a deposit' : 'Loading…'}</div>
        )}
      </div>
    </Drawer>
  );
}
