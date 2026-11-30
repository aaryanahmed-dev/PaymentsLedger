import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  api,
  getBaseUrl,
  newIdempotencyKey,
  requestLog,
  toApiError,
  type Account,
  type ApiError,
  type ReconciliationReport,
  type Transfer,
} from './api';
import { money } from './components/ui';
import { RequestLog } from './components/RequestLog';
import { ConnectionDrawer } from './components/ConnectionDrawer';
import { AccountDrawer } from './components/AccountDrawer';
import { AccountsView } from './views/AccountsView';
import { TransfersView } from './views/TransfersView';
import { ReconciliationView } from './views/ReconciliationView';
import { WebhooksView } from './views/WebhooksView';

type View = 'accounts' | 'transfers' | 'reconciliation' | 'webhooks';

const VIEWS: { id: View; label: string }[] = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'transfers', label: 'Transfers' },
  { id: 'reconciliation', label: 'Reconciliation' },
  { id: 'webhooks', label: 'Webhooks' },
];

export default function App() {
  const [view, setView] = useState<View>('accounts');
  const [theme, setTheme] = useState(() => document.documentElement.getAttribute('data-theme') ?? 'light');
  const [baseUrl, setBaseUrlState] = useState(getBaseUrl());
  const [connectionOpen, setConnectionOpen] = useState(false);

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState<ApiError | null>(null);

  const [report, setReport] = useState<ReconciliationReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<ApiError | null>(null);

  // The API has no "list transfers" endpoint, so transfers seen in this session are kept here.
  const [sessionTransfers, setSessionTransfers] = useState<Transfer[]>([]);
  const [openAccountId, setOpenAccountId] = useState<number | null>(null);
  const [transferLookup, setTransferLookup] = useState<{ id: number; nonce: number } | null>(null);

  const log = useSyncExternalStore(requestLog.subscribe, requestLog.getSnapshot);

  const loadAccounts = useCallback(async () => {
    setAccountsLoading(true);
    try {
      const list = await api.listAccounts();
      setAccounts(list.sort((a, b) => a.id - b.id));
      setAccountsError(null);
    } catch (e) {
      setAccountsError(toApiError(e));
    } finally {
      setAccountsLoading(false);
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

  const rememberTransfers = useCallback((transfers: Transfer[]) => {
    setSessionTransfers((prev) => {
      const byId = new Map(prev.map((t) => [t.id, t]));
      transfers.forEach((t) => byId.set(t.id, t));
      return [...byId.values()].sort((a, b) => b.id - a.id);
    });
  }, []);

  /** Called after anything that moves money: refresh balances and re-check the ledger. */
  const onMoneyMoved = useCallback(
    (transfers: Transfer[]) => {
      rememberTransfers(transfers);
      void loadAccounts();
      void runReconciliation();
    },
    [rememberTransfers, loadAccounts, runReconciliation],
  );

  // First load. The hosted demo API sleeps when idle, so the first request can take about a
  // minute or fail while it starts: show a notice after a few seconds and retry for a while.
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const notice = setTimeout(() => setWaking(true), 3000);
    (async () => {
      for (let attempt = 0; attempt < 12 && !cancelled; attempt++) {
        try {
          const list = await api.listAccounts();
          if (cancelled) return;
          setAccounts(list.sort((a, b) => a.id - b.id));
          setAccountsError(null);
          break;
        } catch (e) {
          const err = toApiError(e);
          if (cancelled) return;
          setAccountsError(err);
          if (err.status !== 0 && err.status < 500) break;
          setWaking(true);
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
      clearTimeout(notice);
      if (!cancelled) {
        setWaking(false);
        void runReconciliation();
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(notice);
    };
  }, [baseUrl, runReconciliation]);

  const [transferPreset, setTransferPreset] = useState<{ from: number; to: number } | null>(null);

  /** Quick start: two EUR accounts, 100.00 deposited into the first, then open Transfers. */
  const seedDemo = useCallback(async () => {
    const tag = new Date().toISOString().slice(11, 19);
    const alice = await api.createAccount(`Demo Alice ${tag}`, 'EUR');
    const bob = await api.createAccount(`Demo Bob ${tag}`, 'EUR');
    const deposit = await api.deposit(alice.id, '100.00', newIdempotencyKey());
    onMoneyMoved([deposit]);
    setTransferPreset({ from: alice.id, to: bob.id });
    setView('transfers');
    return { alice, bob };
  }, [onMoneyMoved]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ledger.theme', theme);
  }, [theme]);

  const openTransfer = useCallback((id: number) => {
    setOpenAccountId(null);
    setView('transfers');
    setTransferLookup({ id, nonce: Date.now() });
  }, []);

  // API status: the most recent request either got an HTTP response or it didn't.
  const last = log[0];
  const apiState: 'up' | 'down' | 'unknown' = !last ? 'unknown' : last.status === null ? 'down' : 'up';

  const customer = accounts.filter((a) => a.accountType === 'CUSTOMER');
  const totals = useMemo(() => {
    const m = new Map<string, number>();
    accounts
      .filter((a) => a.accountType === 'CUSTOMER')
      .forEach((a) => m.set(a.currency, (m.get(a.currency) ?? 0) + a.balance));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [accounts]);

  const host = baseUrl.replace(/^https?:\/\//, '');
  const avgMs = log.length ? log.slice(0, 20).reduce((s, e) => s + e.ms, 0) / Math.min(log.length, 20) : 0;

  return (
    <div className="app">
      {/* 1. Top bar */}
      <header className="topbar">
        <div className="container px topbar-inner">
          <div className="brand-group">
            <a className="brand" href="#" onClick={(e) => (e.preventDefault(), setView('accounts'))}>
              <span className="brand-mark" />
              <span className="brand-name">Ledger // Console</span>
            </a>
            <nav className="nav" aria-label="Sections">
              {VIEWS.map((v, i) => (
                <button
                  key={v.id}
                  type="button"
                  className={'nav-link' + (view === v.id ? ' is-active' : '')}
                  onClick={() => setView(v.id)}
                >
                  <span className="nav-index">0{i + 1}</span>
                  {v.label}
                </button>
              ))}
            </nav>
          </div>
          <div className="topbar-controls">
            <button
              type="button"
              className="btn btn-outline btn-mono btn-sm"
              onClick={() => setConnectionOpen(true)}
              title="Change API base URL"
            >
              <span
                className={
                  'marker ' + (apiState === 'up' ? 'marker-solid' : apiState === 'down' ? 'marker-error' : 'marker-dashed')
                }
              >
                <span className="hide-sm">{host}</span>
              </span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-mono btn-sm"
              onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
              aria-label="Toggle light and dark theme"
            >
              <span className="theme-dot" />
              {theme === 'light' ? 'Dark' : 'Light'}
            </button>
          </div>
        </div>
        <div className="mobile-nav px">
          <div className="tabs">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" className={view === v.id ? 'is-active' : ''} onClick={() => setView(v.id)}>
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* 2. Metrics strip */}
      <section className="metrics">
        <div className="container metrics-grid">
          <div className="metric">
            <div className="metric-head label">
              <span>Metric // 01</span>
              <span>Accounts</span>
            </div>
            <div className="metric-value">{accountsLoading && !accounts.length ? '—' : customer.length}</div>
            <div className="metric-sub">
              <span>CUSTOMER / EXTERNAL</span>
              <span className="ink">
                {customer.length} / {accounts.length - customer.length}
              </span>
            </div>
          </div>

          <div className="metric">
            <div className="metric-head label">
              <span>Metric // 02</span>
              <span>Customer funds</span>
            </div>
            <div className="metric-value">
              {totals.length ? (
                <>
                  {money(totals[0][1])}
                  <span className="mono ink-muted" style={{ fontSize: 13, marginLeft: 8, letterSpacing: '0.08em' }}>
                    {totals[0][0]}
                  </span>
                </>
              ) : (
                '0.00'
              )}
            </div>
            <div className="metric-sub">
              <span>OTHER</span>
              <span className="ink">
                {totals.length > 1
                  ? totals
                      .slice(1)
                      .map(([c, v]) => `${c} ${money(v)}`)
                      .join(' · ')
                  : '—'}
              </span>
            </div>
          </div>

          <button type="button" className="metric" style={{ textAlign: 'left' }} onClick={() => setView('reconciliation')}>
            <div className="metric-head label">
              <span>Metric // 03</span>
              <span>Ledger</span>
            </div>
            <div className="metric-value">
              {reportLoading && !report ? '—' : report ? (report.balanced ? 'Balanced' : 'Unbalanced') : 'Unknown'}
            </div>
            <div className="metric-sub">
              <span>SUM OF ENTRIES</span>
              <span className="ink">
                {report ? `${money(report.ledgerTotal)} / ${report.entriesChecked} rows` : reportError ? 'ERROR' : '—'}
              </span>
            </div>
          </button>

          <button type="button" className="metric" style={{ textAlign: 'left' }} onClick={() => setConnectionOpen(true)}>
            <div className="metric-head label">
              <span>Metric // 04</span>
              <span>API</span>
            </div>
            <div className="metric-value">
              {apiState === 'up' ? 'Online' : apiState === 'down' ? 'Offline' : 'Connecting'}
            </div>
            <div className="metric-sub">
              <span>REQUESTS / AVG</span>
              <span className="ink">
                {log.length} / {avgMs.toFixed(0)}MS
              </span>
            </div>
          </button>
        </div>
      </section>

      {waking && (
        <div className="notice">
          <div className="container px notice-inner">
            <span className="spin" />
            <span>
              <span className="label-strong">Waking up the API</span>
              <span className="ink-sec">
                {' '}
                — the live demo runs on free hosting and sleeps when idle. The first request can take about a minute;
                this page retries automatically.
              </span>
            </span>
          </div>
        </div>
      )}

      {/* 3. Workspace: active view (8) + request log (4) */}
      <main className="container workspace">
        <div className="workspace-main">
          {view === 'accounts' && (
            <AccountsView
              accounts={accounts}
              loading={accountsLoading}
              error={accountsError}
              onReload={loadAccounts}
              onOpen={setOpenAccountId}
              onQuickStart={seedDemo}
            />
          )}
          {view === 'transfers' && (
            <TransfersView
              preset={transferPreset}
              accounts={accounts}
              sessionTransfers={sessionTransfers}
              lookup={transferLookup}
              onMoneyMoved={onMoneyMoved}
              onSeen={rememberTransfers}
              onOpenAccount={setOpenAccountId}
            />
          )}
          {view === 'reconciliation' && (
            <ReconciliationView
              report={report}
              loading={reportLoading}
              error={reportError}
              onRun={runReconciliation}
              onOpenAccount={setOpenAccountId}
            />
          )}
          {view === 'webhooks' && <WebhooksView />}
        </div>
        <aside className="workspace-side">
          <RequestLog entries={log} />
        </aside>
      </main>

      {/* 4. Footer */}
      <footer>
        <div className="container px footer-inner">
          <div className="footer-left">
            <span
              className={
                'marker ' + (apiState === 'up' ? 'marker-solid' : apiState === 'down' ? 'marker-error' : 'marker-dashed')
              }
            >
              {apiState === 'up' ? 'API REACHABLE' : apiState === 'down' ? 'API UNREACHABLE' : 'CHECKING API'}
            </span>
            <span className="ink-muted hide-sm">|</span>
            <span className="ink-muted hide-sm">{baseUrl}</span>
          </div>
          <div className="footer-right">
            <a className="btn-link" href={`${baseUrl}/swagger-ui.html`} target="_blank" rel="noreferrer">
              Swagger UI ↗
            </a>
            <button type="button" className="btn-link" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
              TOP ↑
            </button>
          </div>
        </div>
      </footer>

      {openAccountId !== null && (
        <AccountDrawer
          key={openAccountId}
          accountId={openAccountId}
          accounts={accounts}
          onClose={() => setOpenAccountId(null)}
          onMoneyMoved={onMoneyMoved}
          onOpenTransfer={openTransfer}
        />
      )}

      {connectionOpen && (
        <ConnectionDrawer
          baseUrl={baseUrl}
          onClose={() => setConnectionOpen(false)}
          onChange={(url) => {
            setBaseUrlState(url);
            setSessionTransfers([]);
            setReport(null);
          }}
        />
      )}
    </div>
  );
}
