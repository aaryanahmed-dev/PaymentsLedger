import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import {
  api,
  getBaseUrl,
  isApiAlive,
  isStartingUp,
  newIdempotencyKey,
  readCachedAccounts,
  requestLog,
  toApiError,
  writeCachedAccounts,
  type Account,
  type ApiError,
  type ReconciliationReport,
  type Transfer,
} from './api';
import { Toasts } from './components/ui';
import { RequestLogDrawer } from './components/RequestLog';
import { ConnectionDrawer } from './components/ConnectionDrawer';
import { AccountDrawer } from './components/AccountDrawer';
import { AccountsView } from './views/AccountsView';
import { TransferView } from './views/TransferView';
import { TestsView } from './views/TestsView';
import { WebhooksView } from './views/WebhooksView';

/** How long to keep waiting for the hosted demo API to wake before offering a retry. */
const WAKE_LIMIT_MS = 3 * 60 * 1000;

type View = 'accounts' | 'transfer' | 'tests' | 'webhooks';

const VIEWS: { id: View; label: string }[] = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'tests', label: 'Tests' },
  { id: 'webhooks', label: 'Webhooks' },
];

export default function App() {
  const [view, setView] = useState<View>('accounts');
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') ?? 'light');
  const [baseUrl, setBaseUrlState] = useState(getBaseUrl());
  const [drawer, setDrawer] = useState<'log' | 'connection' | null>(null);
  const [openAccountId, setOpenAccountId] = useState<number | null>(null);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [accountsError, setAccountsError] = useState<ApiError | null>(null);
  const [wakeStart, setWakeStart] = useState<number | null>(null);
  const [wakeGaveUp, setWakeGaveUp] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<ApiError | null>(null);

  // The API has no "list transfers" endpoint, so transfers made in this session are kept here.
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [pair, setPair] = useState<{ from: number; to: number } | null>(null);

  const log = useSyncExternalStore(requestLog.subscribe, requestLog.getSnapshot);

  const loadAccounts = useCallback(async () => {
    try {
      const list = await api.listAccounts();
      setAccounts(list.sort((a, b) => a.id - b.id));
      setAccountsError(null);
    } catch (e) {
      setAccountsError(toApiError(e));
    }
  }, []);

  const runReconciliation = useCallback(async () => {
    setReportLoading(true);
    try {
      setReport(await api.reconcile());
      setReportError(null);
    } catch (e) {
      setReportError(toApiError(e));
    } finally {
      setReportLoading(false);
    }
  }, []);

  const rememberTransfers = useCallback((list: Transfer[]) => {
    setTransfers((prev) => {
      const byId = new Map(prev.map((t) => [t.id, t]));
      list.forEach((t) => byId.set(t.id, t));
      return [...byId.values()].sort((a, b) => b.id - a.id);
    });
  }, []);

  /** After anything that moves money: refresh balances and re-check the ledger. */
  const onMoneyMoved = useCallback(
    (list: Transfer[]) => {
      rememberTransfers(list);
      void loadAccounts();
      void runReconciliation();
    },
    [rememberTransfers, loadAccounts, runReconciliation],
  );

  // First load. The hosted demo API sleeps when idle and takes one to two minutes to wake, and
  // the host may answer 429 or 50x meanwhile. Show the accounts from the last visit straight away,
  // then poll the cheap liveness probe until the API is up and load the real list. Give up after
  // a few minutes with a Retry button rather than spinning for ever.
  useEffect(() => {
    let cancelled = false;
    const cached = readCachedAccounts();
    setAccounts(cached ?? []);
    setFromCache(cached !== null);
    setLoaded(cached !== null);
    setWakeGaveUp(false);
    const notice = setTimeout(() => setWakeStart((s) => s ?? Date.now()), 2000);
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const deadline = Date.now() + WAKE_LIMIT_MS;

    (async () => {
      while (!cancelled) {
        try {
          const list = await api.listAccounts(20000);
          if (cancelled) return;
          setAccounts(list.sort((a, b) => a.id - b.id));
          setFromCache(false);
          setAccountsError(null);
          break;
        } catch (e) {
          const err = toApiError(e);
          if (cancelled) return;
          if (!isStartingUp(err)) {
            setAccountsError(err);
            break;
          }
          setWakeStart((s) => s ?? Date.now());
          while (!cancelled && Date.now() < deadline && !(await isApiAlive())) await sleep(3000);
          if (cancelled) return;
          if (Date.now() >= deadline) {
            setAccountsError(err);
            setWakeGaveUp(true);
            break;
          }
          await sleep(1000);
        }
      }
      clearTimeout(notice);
      if (!cancelled) {
        setWakeStart(null);
        setLoaded(true);
        void runReconciliation();
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(notice);
    };
  }, [baseUrl, reloadKey, runReconciliation]);

  // Remember the latest list for the next visit.
  useEffect(() => {
    if (!fromCache && accounts.length > 0) writeCachedAccounts(accounts);
  }, [accounts, fromCache]);

  // Tick once a second while waking, for the elapsed time in the banner.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (wakeStart === null) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [wakeStart]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ledger.theme', theme);
  }, [theme]);

  /** Two EUR accounts with 100.00 in the first, then straight to Transfer. */
  const seedDemo = useCallback(async () => {
    const n = Math.floor(Math.random() * 900 + 100);
    const alice = await api.createAccount(`Alice ${n}`, 'EUR');
    const bob = await api.createAccount(`Bob ${n}`, 'EUR');
    const deposit = await api.deposit(alice.id, '100.00', newIdempotencyKey());
    onMoneyMoved([deposit]);
    setPair({ from: alice.id, to: bob.id });
    setView('transfer');
  }, [onMoneyMoved]);

  const last = log[0];
  const apiState: 'up' | 'down' | 'unknown' = !last ? 'unknown' : last.status === null ? 'down' : 'up';
  const host = baseUrl.replace(/^https?:\/\//, '').replace(/\.onrender\.com$/, '');

  const nav = () =>
    VIEWS.map((v) => (
      <button key={v.id} type="button" className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
        {v.label}
      </button>
    ));

  return (
    <div className="app">
      <header className="header">
        <div className="header-inner">
          <button type="button" className="brand" onClick={() => setView('accounts')}>
            <span className="brand-mark" />
            Ledger
          </button>
          <nav className="nav">{nav()}</nav>
          <div className="header-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDrawer('connection')}
              title={`API: ${baseUrl}`}
            >
              <span className={'dot' + (apiState === 'up' ? ' on' : '') + (apiState === 'unknown' ? ' pulse' : '')} />
              <span className="hide-sm">{host}</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDrawer('log')}>
              Log <span className="mono muted">{log.length}</span>
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label="Toggle theme"
              title="Toggle theme"
            >
              {theme === 'light' ? '◐' : '◑'}
            </button>
          </div>
        </div>
        <nav className="mobile-nav">{nav()}</nav>
      </header>

      {wakeStart !== null && (
        <div className="banner" role="status">
          <div className="banner-inner">
            <span className="spin" />
            <span>
              Waking up the demo API: the free host puts it to sleep when nobody uses it. Usually 1–2 minutes.{' '}
              <span className="mono muted">{Math.max(0, Math.round((now - wakeStart) / 1000))} s</span>
              {fromCache && <span className="muted"> · showing accounts from your last visit</span>}
            </span>
          </div>
        </div>
      )}
      {wakeGaveUp && (
        <div className="banner" role="alert">
          <div className="banner-inner">
            <span>The demo API did not come up within 3 minutes.</span>
            <button type="button" className="btn btn-sm" onClick={() => setReloadKey((k) => k + 1)}>
              Retry
            </button>
          </div>
        </div>
      )}

      <main className="page">
        {view === 'accounts' && (
          <AccountsView
            accounts={accounts}
            loaded={loaded}
            error={accountsError}
            report={report}
            onOpen={setOpenAccountId}
            onCreated={loadAccounts}
            onQuickStart={seedDemo}
            onShowTests={() => setView('tests')}
          />
        )}
        {view === 'transfer' && (
          <TransferView
            accounts={accounts}
            pair={pair}
            transfers={transfers}
            onMoneyMoved={onMoneyMoved}
            onSeen={rememberTransfers}
            onQuickStart={seedDemo}
          />
        )}
        {view === 'tests' && (
          <TestsView
            accounts={accounts}
            pair={pair}
            report={report}
            reportLoading={reportLoading}
            reportError={reportError}
            onRunReconciliation={runReconciliation}
            onMoneyMoved={onMoneyMoved}
            onQuickStart={seedDemo}
          />
        )}
        {view === 'webhooks' && <WebhooksView />}
      </main>

      {openAccountId !== null && (
        <AccountDrawer
          key={openAccountId}
          accountId={openAccountId}
          accounts={accounts}
          onClose={() => setOpenAccountId(null)}
          onMoneyMoved={onMoneyMoved}
        />
      )}
      {drawer === 'log' && <RequestLogDrawer entries={log} onClose={() => setDrawer(null)} />}
      {drawer === 'connection' && (
        <ConnectionDrawer
          baseUrl={baseUrl}
          onClose={() => setDrawer(null)}
          onChange={(url) => {
            setBaseUrlState(url);
            setTransfers([]);
            setReport(null);
            setPair(null);
          }}
        />
      )}
      <Toasts />
    </div>
  );
}
