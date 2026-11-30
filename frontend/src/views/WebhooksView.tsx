import { useCallback, useEffect, useState } from 'react';
import { api, toApiError, type ApiError, type WebhookEndpoint, type WebhookEndpointCreated } from '../api';
import { Field, OutcomeView, SectionHead, pad, utc, type Outcome } from '../components/ui';

export function WebhooksView() {
  const [endpoints, setEndpoints] = useState<WebhookEndpoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [url, setUrl] = useState('');
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [created, setCreated] = useState<WebhookEndpointCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setEndpoints(await api.listWebhooks());
      setLoadError(null);
    } catch (e) {
      setLoadError(toApiError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const register = async () => {
    setBusy(true);
    setCopied(false);
    try {
      const ep = await api.createWebhook(url.trim());
      setCreated(ep);
      setOutcome(null);
      setUrl('');
      void load();
    } catch (e) {
      setCreated(null);
      setOutcome({ kind: 'error', error: toApiError(e) });
    } finally {
      setBusy(false);
    }
  };

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable: the secret is still selectable */
    }
  };

  return (
    <>
      <div className="section-intro">
        <div className="kicker">
          <span className="label">Transactional outbox</span>
        </div>
        <h1>Get notified when money moves.</h1>
        <p>
          Every transfer writes an event in the same transaction. A dispatcher posts it to each registered URL, signed
          with HMAC-SHA256, and retries with backoff (2s, 4s, 8s, 16s) before marking it failed.
        </p>
      </div>

      <section className="section">
        <SectionHead title="01 — Register endpoint" badge="POST /webhook-endpoints" />
        <form
          className="section-body form"
          onSubmit={(e) => {
            e.preventDefault();
            void register();
          }}
        >
          <div className="form-row">
            <Field label="URL">
              <input
                className="input mono"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://webhook.site/your-id"
                spellCheck={false}
              />
            </Field>
            <button type="submit" className="btn btn-solid" style={{ height: 36 }} disabled={busy}>
              Register →
            </button>
          </div>
          <p className="hint">
            Use a request inspector such as webhook.site to watch the deliveries arrive after you make a transfer.
          </p>
          <OutcomeView outcome={outcome} />
          {created && (
            <div className="outcome" style={{ gap: 10 }}>
              <div className="outcome-head" style={{ justifyContent: 'space-between' }}>
                <span className="marker marker-solid">201 · Endpoint #{created.id} registered</span>
                <span className="badge badge-inverse">Secret shown once</span>
              </div>
              <div className="label">Signing secret</div>
              <div className="input-group">
                <input className="input mono" readOnly value={created.secret} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn btn-solid btn-mono" onClick={() => void copy(created.secret)}>
                  {copied ? 'Copied ✓' : 'Copy'}
                </button>
              </div>
              <p className="hint">
                The list endpoint never returns it again. Use it to verify each delivery's HMAC-SHA256 signature.
              </p>
            </div>
          )}
        </form>
      </section>

      <section className="section">
        <SectionHead title="02 — Endpoints" badge={`${endpoints.length} ${endpoints.length === 1 ? 'item' : 'items'}`}>
          <button type="button" className="btn btn-outline btn-mono btn-sm" onClick={() => void load()} disabled={loading}>
            {loading ? <span className="spin" /> : '↻'} Refresh
          </button>
        </SectionHead>
        {loadError && (
          <div className="section-body">
            <OutcomeView outcome={{ kind: 'error', error: loadError }} />
          </div>
        )}
        {endpoints.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>URL</th>
                  <th className="right">Created (UTC)</th>
                </tr>
              </thead>
              <tbody>
                {endpoints.map((ep) => (
                  <tr key={ep.id}>
                    <td className="id">WH-{pad(ep.id)}</td>
                    <td className="mono small" style={{ wordBreak: 'break-all' }}>
                      {ep.url}
                    </td>
                    <td className="time">{utc(ep.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          !loadError && <div className="empty">{loading ? 'Loading…' : 'No endpoints registered'}</div>
        )}
      </section>
    </>
  );
}
