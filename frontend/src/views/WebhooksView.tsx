import { useCallback, useEffect, useState } from 'react';
import { api, toApiError, type ApiError, type WebhookEndpoint, type WebhookEndpointCreated } from '../api';
import { ErrorLine, Field, toast, utc } from '../components/ui';

export function WebhooksView() {
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[] | null>(null);
  const [url, setUrl] = useState('');
  const [error, setError] = useState<ApiError | null>(null);
  const [created, setCreated] = useState<WebhookEndpointCreated | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setEndpoints(await api.listWebhooks());
    } catch (e) {
      setError(toApiError(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const register = async () => {
    setBusy(true);
    try {
      setCreated(await api.createWebhook(url.trim()));
      setUrl('');
      setError(null);
      void load();
    } catch (e) {
      setError(toApiError(e));
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast('Secret copied');
    } catch {
      /* clipboard unavailable: the field is still selectable */
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1 className="page-title">Webhooks</h1>
          <p className="page-sub">Get a signed POST for every transfer. webhook.site is handy for watching them.</p>
        </div>
      </div>

      <div className="stack">
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void register();
          }}
        >
          <div className="card-body form">
            <Field label="Endpoint URL">
              <div className="input-group">
                <input
                  className="input mono"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://webhook.site/…"
                  spellCheck={false}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !url.trim()}>
                  Register
                </button>
              </div>
            </Field>
            <ErrorLine error={error} />
            {created && (
              <div className="form">
                <Field label="Signing secret (shown only once)">
                  <div className="input-group">
                    <input className="input mono" readOnly value={created.secret} onFocus={(e) => e.target.select()} />
                    <button type="button" className="btn btn-ghost" onClick={() => void copy(created.secret)}>
                      Copy
                    </button>
                  </div>
                </Field>
              </div>
            )}
          </div>
        </form>

        <div className="card">
          <div className="card-head">
            <span className="card-title">Endpoints</span>
          </div>
          {endpoints === null ? (
            <div className="empty">Loading…</div>
          ) : endpoints.length === 0 ? (
            <div className="empty">No endpoints yet.</div>
          ) : (
            <div>
              {endpoints.map((ep) => (
                <div key={ep.id} className="list-row">
                  <div className="list-main">
                    <div className="list-title mono small">{ep.url}</div>
                  </div>
                  <span className="mono small muted hide-sm">{utc(ep.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
