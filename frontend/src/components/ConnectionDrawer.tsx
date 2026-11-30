import { useState } from 'react';
import { LIVE_DEMO_URL, setBaseUrl } from '../api';
import { Drawer, Field } from './ui';

const PRESETS = [
  { url: LIVE_DEMO_URL, label: 'Live demo' },
  { url: 'http://localhost:8080', label: 'Local' },
];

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

  const apply = (url: string) => {
    setBaseUrl(url);
    onChange(url.trim().replace(/\/+$/, ''));
    onClose();
  };

  return (
    <Drawer title="API connection" onClose={onClose}>
      <div className="drawer-section flush">
        {PRESETS.map((p) => (
          <button key={p.url} type="button" className="list-row" onClick={() => apply(p.url)}>
            <div className="list-main">
              <div className="list-title">{p.label}</div>
              <div className="list-sub mono">{p.url}</div>
            </div>
            {p.url === baseUrl && <span className="tag">Active</span>}
          </button>
        ))}
      </div>
      <form
        className="drawer-section form"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) apply(draft);
        }}
      >
        <Field label="Custom URL">
          <div className="input-group">
            <input className="input mono" value={draft} onChange={(e) => setDraft(e.target.value)} spellCheck={false} />
            <button type="submit" className="btn btn-primary">
              Connect
            </button>
          </div>
        </Field>
        <p className="small muted">
          The API must list this page's origin ({location.origin}) in CORS_ALLOWED_ORIGINS.
        </p>
      </form>
    </Drawer>
  );
}
