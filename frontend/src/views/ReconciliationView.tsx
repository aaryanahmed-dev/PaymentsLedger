import type { ApiError, ReconciliationReport } from '../api';
import { OutcomeView, SectionHead, money, pad, signedMoney, utc } from '../components/ui';

export function ReconciliationView({
  report,
  loading,
  error,
  onRun,
  onOpenAccount,
}: {
  report: ReconciliationReport | null;
  loading: boolean;
  error: ApiError | null;
  onRun: () => Promise<void>;
  onOpenAccount: (id: number) => void;
}) {
  return (
    <>
      <div className="section-intro">
        <div className="kicker">
          <span className="label">GET /admin/reconciliation</span>
        </div>
        <h1>{report ? (report.balanced ? 'The ledger balances.' : 'The ledger does not balance.') : 'Check the ledger.'}</h1>
        <p>
          Two checks: all ledger entries must sum to exactly zero, and every account balance must equal the sum of its
          own entries. The API also runs this check on a schedule.
        </p>
        <div className="form-row" style={{ marginTop: 24 }}>
          <button type="button" className="btn btn-solid" onClick={() => void onRun()} disabled={loading}>
            {loading ? (
              <>
                <span className="spin" /> Checking…
              </>
            ) : (
              'Run reconciliation →'
            )}
          </button>
        </div>
      </div>

      {error && (
        <div className="section-body">
          <OutcomeView outcome={{ kind: 'error', error }} />
        </div>
      )}

      {report && (
        <>
          <section className="section">
            <SectionHead title="01 — Report" badge={report.balanced ? 'Balanced' : 'Unbalanced'}>
              <span className="label tabular">CHECKED {utc(report.checkedAt)} UTC</span>
            </SectionHead>
            <div className="split">
              <div className="section-body">
                <div className="label" style={{ marginBottom: 10 }}>
                  Sum of all entries
                </div>
                <div className="big-number">{money(report.ledgerTotal)}</div>
                <p className="hint" style={{ marginTop: 10 }}>
                  Must be 0.00: every transfer writes −x and +x.
                </p>
              </div>
              <div className="section-body">
                <div className="kv">
                  <div>
                    <span className="label">Accounts checked</span>
                    <span className="v">{report.accountsChecked}</span>
                  </div>
                  <div>
                    <span className="label">Entries checked</span>
                    <span className="v">{report.entriesChecked}</span>
                  </div>
                  <div>
                    <span className="label">Mismatched accounts</span>
                    <span className="v">{report.mismatches.length}</span>
                  </div>
                  <div>
                    <span className="label">Status</span>
                    <span className={'marker ' + (report.balanced ? 'marker-solid' : 'marker-error')}>
                      {report.balanced ? 'BALANCED' : 'UNBALANCED'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section className="section">
            <SectionHead title="02 — Mismatches" badge={report.mismatches.length} />
            {report.mismatches.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th className="right">Stored balance</th>
                      <th className="right">Sum of entries</th>
                      <th className="right">Difference</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.mismatches.map((m) => (
                      <tr key={m.accountId} className="clickable" onClick={() => onOpenAccount(m.accountId)}>
                        <td className="id">ACC-{pad(m.accountId)}</td>
                        <td className="num">{money(m.balance)}</td>
                        <td className="num">{money(m.entriesSum)}</td>
                        <td className="num ink">{signedMoney(m.difference)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty">No mismatches: every balance equals the sum of its entries</div>
            )}
          </section>
        </>
      )}
    </>
  );
}
