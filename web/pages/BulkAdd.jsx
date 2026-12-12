import { useState } from 'react';
import { Modal } from '../components.jsx';
import { api } from '../lib.js';

export default function BulkAdd({ data, base, reload, onClose, onDone }) {
  const [text, setText] = useState('');
  const [preview, setPreview] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const occupied = new Set(data.squares.map(({ idx }) => idx));
  const open = Array.from({ length: data.pool.slotCount }, (_, idx) => idx).filter((idx) => !occupied.has(idx));
  const conflicts = preview.some(({ idx }) => occupied.has(idx));

  const makePreview = () => {
    setError('');
    setPreview([]);
    const names = text.split(/\r?\n/).map((name) => name.trim()).filter(Boolean);
    if (!names.length) return setError('Enter at least one name.');
    if (names.some((name) => name.length > 40 || /[\u0000-\u001f]/.test(name))) return setError('Use plain names of up to 40 characters.');
    if (names.length > open.length) return setError(`Only ${open.length} open spots are available.`);
    setPreview(names.map((name, i) => ({ idx: open[i], name })));
  };

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const { assigned } = await api(`${base}/squares/bulk`, { method: 'POST', body: { assignments: preview } });
      await reload();
      onDone(assigned);
    } catch (err) {
      setError(err.message);
      if (err.status === 409) await reload();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={saving ? undefined : onClose}>
      <h2>Bulk add players</h2>
      <p className="small muted" style={{ margin: 0 }}>
        Enter one name per spot. Repeat a name to give that player more spots. Use a last initial for different people with the same name. The preview skips occupied spots.
      </p>
      <label className="field">
        Player names
        <textarea
          autoFocus
          value={text}
          disabled={saving}
          maxLength={4200}
          onChange={(e) => { setText(e.target.value); setPreview([]); setError(''); }}
          placeholder={'Alex Kim\nSam Lee\nSam Lee'}
        />
      </label>
      {!!preview.length && (
        <div className="table-scroll bulk-preview">
          <table>
            <thead><tr><th>Player</th><th>Spot</th><th>Status</th></tr></thead>
            <tbody>
              {preview.map(({ idx, name }) => (
                <tr key={idx}>
                  <td>{name}</td>
                  <td className="num">{idx}</td>
                  <td>{occupied.has(idx) ? <span className="pill red">Occupied</span> : <span className="small muted">Open</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {error && <div className="error" role="alert">{error}</div>}
      {conflicts && !error && <div className="error" role="alert">Some spots in this preview were claimed. Preview again for updated assignments.</div>}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn ghost" onClick={onClose} disabled={saving}>Cancel</button>
        <button className={`btn ${preview.length ? '' : 'primary'}`} onClick={makePreview} disabled={!text.trim() || saving}>Preview</button>
        {!!preview.length && (
          <button className="btn primary" onClick={save} disabled={saving || conflicts}>
            {saving ? 'Adding…' : `Add ${preview.length} spot${preview.length === 1 ? '' : 's'}`}
          </button>
        )}
      </div>
    </Modal>
  );
}
