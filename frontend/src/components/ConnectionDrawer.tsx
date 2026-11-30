import { useState } from 'react';
import { DEFAULT_BASE_URL, LIVE_DEMO_URL, setBaseUrl } from '../api';
import { Drawer, Field } from './ui';

export function ConnectionDrawer({
  baseUrl,
  onClose,
  onChange,
}: {
  baseUrl: string;
  onClose: () => void;
  onChange: (url: string) => void;
}) {
  const [draft, setDraft] = useState(baseUrl);
  const presets = [...new Set(['http://localhost:8080', DEFAULT_BASE_URL, LIVE_DEMO_URL])];

  const apply = (url: string) => {
    setBaseUrl(url);
    onChange(url.trim().replace(/\/+$/, ''));
    onClose();
  };

  return (
    <Drawer title="Connection // API base URL" onClose={onClose}>
      <div className="section-body form">
        <p className="hint">
          Every request in this console goes to this URL. The API only accepts browser requests from origins listed
          in its <span className="mono ink">CORS_ALLOWED_ORIGINS</span> setting, which defaults to{' '}
          <span className="mono ink">http://localhost:5173</span> (this dev server).
        </p>
        <form
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) apply(draft);
          }}
        >
          <Field label="Base URL">
            <input className="input mono" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
          </Field>
          <button type="submit" className="btn btn-solid" style={{ height: 36 }}>
            Connect →
          </button>
        </form>
      </div>
      <div className="section">
        <div className="section-head">
          <span className="label-strong">Presets</span>
        </div>
        <div className="table-wrap">
          <table>
            <tbody>
              {presets.map((p) => (
                <tr key={p} className="clickable" onClick={() => apply(p)}>
                  <td className="mono small">{p}</td>
                  <td className="time">
                    {p === LIVE_DEMO_URL ? 'RENDER · LIVE DEMO' : 'LOCAL'}
                    {p === baseUrl ? '  · ACTIVE' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="section-body">
        <p className="hint">
          The live demo runs on free hosting and sleeps when idle, so the first request after a while can take about a
          minute. Anything you create there is visible to other visitors.
        </p>
      </div>
    </Drawer>
  );
}
