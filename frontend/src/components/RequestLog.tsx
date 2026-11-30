import { useState } from 'react';
import { requestLog, type LogEntry } from '../api';
import { StatusCode, utc } from './ui';

function pretty(text: string | undefined): string {
  if (!text) return '(empty)';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function RequestLog({ entries }: { entries: LogEntry[] }) {
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="side-sticky">
      <div className="log-head">
        <div className="section-title">
          <span className="label-strong">Request log</span>
          <span className="badge">{entries.length}</span>
        </div>
        <button
          type="button"
          className="btn btn-outline btn-mono btn-sm"
          onClick={requestLog.clear}
          disabled={!entries.length}
        >
          Clear
        </button>
      </div>
      <div className="log-list">
        {entries.length === 0 && <div className="empty">No requests yet</div>}
        {entries.map((e) => {
          const open = openId === e.id;
          return (
            <div key={e.id}>
              <button
                type="button"
                className={'log-row' + (open ? ' is-open' : '')}
                onClick={() => setOpenId(open ? null : e.id)}
                aria-expanded={open}
              >
                <span className="log-method">{e.method}</span>
                <span className="log-path" title={e.path}>
                  {e.path}
                </span>
                <StatusCode status={e.status} />
                <span className="log-ms">{e.ms.toFixed(0)}ms</span>
              </button>
              {open && (
                <div className="log-detail">
                  <div className="kv">
                    <div>
                      <span className="label">Sent (UTC)</span>
                      <span className="v">{utc(e.at)}</span>
                    </div>
                    <div>
                      <span className="label">Idempotency-Key</span>
                      <span className="v">{e.idempotencyKey ?? '—'}</span>
                    </div>
                  </div>
                  {e.requestBody !== undefined && (
                    <div>
                      <div className="label" style={{ marginBottom: 6 }}>
                        Request body
                      </div>
                      <pre className="code">{pretty(e.requestBody)}</pre>
                    </div>
                  )}
                  <div>
                    <div className="label" style={{ marginBottom: 6 }}>
                      Response {e.status ?? ''}
                    </div>
                    <pre className="code">{e.error ?? pretty(e.responseBody)}</pre>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
