import { useState } from 'react';
import { requestLog, type LogEntry } from '../api';
import { Drawer, StatusCode, utc } from './ui';

function pretty(text: string | undefined): string {
  if (!text) return '(empty)';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export function RequestLogDrawer({ entries, onClose }: { entries: LogEntry[]; onClose: () => void }) {
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <Drawer
      title="Request log"
      onClose={onClose}
      actions={
        <button type="button" className="btn btn-ghost btn-sm" onClick={requestLog.clear} disabled={!entries.length}>
          Clear
        </button>
      }
    >
      {entries.length === 0 && <div className="empty">No requests yet.</div>}
      {entries.map((e) => {
        const open = openId === e.id;
        return (
          <div key={e.id}>
            <button
              type="button"
              className={'log-row' + (open ? ' open' : '')}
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
                <span className="small muted mono">
                  {utc(e.at, true)} UTC{e.idempotencyKey && ` · key ${e.idempotencyKey}`}
                </span>
                {e.requestBody !== undefined && <pre className="code">{pretty(e.requestBody)}</pre>}
                <pre className="code">{e.error ?? pretty(e.responseBody)}</pre>
              </div>
            )}
          </div>
        );
      })}
    </Drawer>
  );
}
