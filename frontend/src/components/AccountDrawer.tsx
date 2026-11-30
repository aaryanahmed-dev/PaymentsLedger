import { useCallback, useEffect, useState } from 'react';
import {
  api,
  newIdempotencyKey,
  toApiError,
  type Account,
  type ApiError,
  type LedgerEntry,
  type Transfer,
} from '../api';
import { AccountSelect, Drawer, ErrorLine, Field, KeyField, Segmented, money, signedMoney, toast, utc } from './ui';

const PAGE_SIZE = 15;

export function AccountDrawer({
  accountId,
  accounts,
  onClose,
  onMoneyMoved,
}: {
  accountId: number;
  accounts: Account[];
  onClose: () => void;
  onMoneyMoved: (t: Transfer[]) => void;
}) {
  const [account, setAccount] = useState<Account | null>(null);
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  const [mode, setMode] = useState<'deposit' | 'send'>('deposit');
  const [amount, setAmount] = useState('100.00');
  const [to, setTo] = useState<number | ''>('');
  const [key, setKey] = useState(newIdempotencyKey);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    try {
      const [a, page] = await Promise.all([api.getAccount(accountId), api.entries(accountId, 0, PAGE_SIZE)]);
      setAccount(a);
      setEntries(page.content);
      setTotal(page.totalElements);
      setLoadError(null);
    } catch (e) {
      setLoadError(toApiError(e));
    }
  }, [accountId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const loadMore = async () => {
    try {
      const page = await api.entries(accountId, Math.floor(entries.length / PAGE_SIZE), PAGE_SIZE);
      setEntries((prev) => [...prev, ...page.content.filter((e) => !prev.some((p) => p.id === e.id))]);
    } catch (e) {
      setLoadError(toApiError(e));
    }
  };

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const t =
        mode === 'deposit'
          ? await api.deposit(accountId, amount, key)
          : await api.transfer(accountId, Number(to), amount, key);
      toast(mode === 'deposit' ? `Deposited ${money(t.amount)} ${t.currency}` : `Sent ${money(t.amount)} ${t.currency}`);
      setKey(newIdempotencyKey());
      onMoneyMoved([t]);
      void reload();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  };

  const targets = accounts.filter((a) => a.id !== accountId && a.currency === account?.currency);
  const isFunding = account?.accountType === 'EXTERNAL';

  return (
    <Drawer title={account?.ownerName ?? 'Account'} onClose={onClose}>
      <div className="drawer-section">
        <div className="balance">
          {account ? money(account.balance) : '—'}
          <span className="unit">{account?.currency}</span>
        </div>
        <div className="small muted mono" style={{ marginTop: 10 }}>
          #{accountId}
          {isFunding && ' · funding account (goes negative by design)'}
        </div>
        {loadError && (
          <div style={{ marginTop: 16 }}>
            <ErrorLine error={loadError} />
          </div>
        )}
      </div>

      {!isFunding && account && (
        <form
          className="drawer-section form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
              setAmount(m === 'deposit' ? '100.00' : '10.00');
            }}
            options={[
              { value: 'deposit', label: 'Deposit' },
              { value: 'send', label: 'Send' },
            ]}
          />
          {mode === 'send' && <AccountSelect label="To" accounts={targets} value={to} onChange={setTo} />}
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
            </div>
          </details>
          <ErrorLine error={error} />
          <div>
            <button type="submit" className="btn btn-primary" disabled={busy || (mode === 'send' && to === '')}>
              {busy && <span className="spin" />} {mode === 'deposit' ? 'Deposit' : 'Send'}
            </button>
          </div>
        </form>
      )}

      <div className="drawer-section flush">
        <div className="section-label" style={{ padding: '20px 24px 0' }}>
          History{total > 0 && <span className="mono"> · {total}</span>}
        </div>
        {entries.length === 0 ? (
          <div className="empty">{account ? 'No activity yet.' : 'Loading…'}</div>
        ) : (
          <div>
            {entries.map((e) => (
              <div key={e.id} className="list-row">
                <div className="list-main">
                  <div className="list-title">{e.amount < 0 ? 'Sent' : 'Received'}</div>
                  <div className="list-sub mono">
                    Transfer #{e.transferId} · {utc(e.createdAt)}
                  </div>
                </div>
                <span className={'amount' + (e.amount < 0 ? ' soft' : '')}>{signedMoney(e.amount)}</span>
              </div>
            ))}
            {entries.length < total && (
              <div className="list-row" style={{ justifyContent: 'center' }}>
                <button type="button" className="link" onClick={() => void loadMore()}>
                  Show more
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Drawer>
  );
}
