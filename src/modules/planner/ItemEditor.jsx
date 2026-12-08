// modules/planner/ItemEditor.jsx — one form for creating and editing.
// Fixed dailies use a trimmed version of it: they have no area, priority or
// date, since they simply happen every day.
import { useEffect, useRef, useState } from 'react';
import { readAlarmImage } from '../../services/alarmImages.js';
import { AREAS, PRIORITIES, canRemind, subsOf } from './model.js';

// A picked gallery File → a downscaled JPEG data URL (keeps the saved file small).
function downscale(file, max = 1280, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h);
      try { resolve(c.toDataURL('image/jpeg', quality)); } catch (e) { reject(e); }
    };
    img.onerror = reject;
    img.src = url;
  });
}

export function ItemEditor({ initial, onSave, onCancel, onDelete }) {
  const [f, setF] = useState({
    title: '', kind: 'task', area: 'private', sub: null, priority: 'B', notes: '',
    date: null, start: null, remind: false, fullscreen: false, image: null, repeat: 'none',
    ...initial
  });
  const set = (k, v) => setF(prev => ({ ...prev, [k]: v }));
  const subs = subsOf(f.area);
  const isFixed = f.kind === 'fixed';
  const remindable = canRemind(f);

  // The full-screen alarm's wallpaper: preview loaded from the saved file; a new
  // pick / a removal ride on the form as imageData / imageRemoved.
  const [imageUrl, setImageUrl] = useState(null);
  const [imgBusy, setImgBusy] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => {
    let alive = true;
    if (initial && initial.image) {
      readAlarmImage(initial.image).then(u => { if (alive && u) setImageUrl(u); }).catch(() => {});
    }
    return () => { alive = false; };
  }, [initial]);

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const url = await downscale(file);
      setImageUrl(url);
      setF(prev => ({ ...prev, imageData: url, imageRemoved: false }));
    } catch { /* ignore an unreadable image */ }
    setImgBusy(false);
  }
  function removeImage() {
    setImageUrl(null);
    setF(prev => ({ ...prev, imageData: null, imageRemoved: true }));
  }

  return (
    <div className="editor">
      <label className="field">
        <span>{isFixed ? 'Daily task' : 'Task'}</span>
        <input
          autoFocus value={f.title}
          onChange={e => set('title', e.target.value)}
          placeholder="What needs doing?"
        />
      </label>

      {!isFixed && (
        <>
          <div className="field">
            <span>Area</span>
            <div className="chips">
              {AREAS.map(a => (
                <button
                  key={a.id} type="button"
                  className={'chip' + (f.area === a.id ? ' on' : '')}
                  style={{ '--chip': a.accent }}
                  onClick={() => { set('area', a.id); set('sub', null); }}
                >{a.label}</button>
              ))}
            </div>
          </div>

          {subs.length > 0 && (
            <div className="field">
              <span>Sub-list</span>
              <div className="chips">
                {subs.map(s => (
                  <button
                    key={s.id} type="button"
                    className={'chip' + (f.sub === s.id ? ' on' : '')}
                    style={{ '--chip': s.accent || AREAS.find(a => a.id === f.area)?.accent }}
                    onClick={() => set('sub', f.sub === s.id ? null : s.id)}
                  >{s.label}</button>
                ))}
              </div>
            </div>
          )}

          <div className="field">
            <span>Priority (ABCDE)</span>
            <div className="chips">
              {PRIORITIES.map(p => (
                <button
                  key={p.id} type="button"
                  className={'chip prio' + (f.priority === p.id ? ' on' : '')}
                  onClick={() => set('priority', p.id)}
                  title={`${p.label} — ${p.hint}`}
                >{p.id}</button>
              ))}
            </div>
            <p className="hint">
              {PRIORITIES.find(p => p.id === f.priority)?.label} —{' '}
              {PRIORITIES.find(p => p.id === f.priority)?.hint}
            </p>
          </div>
        </>
      )}

      {isFixed ? (
        <label className="field">
          <span>Time</span>
          <input type="time" value={f.start || ''} onChange={e => set('start', e.target.value || null)} />
        </label>
      ) : (
        <div className="grid2">
          <label className="field">
            <span>Date</span>
            <input type="date" value={f.date || ''} onChange={e => set('date', e.target.value || null)} />
          </label>
          <label className="field">
            <span>Time</span>
            <input type="time" value={f.start || ''} onChange={e => set('start', e.target.value || null)} />
          </label>
        </div>
      )}

      {!isFixed && (
        <label className="field">
          <span>Repeat</span>
          <select value={f.repeat} onChange={e => set('repeat', e.target.value)}>
            <option value="none">Once</option>
            <option value="daily">Every day</option>
            <option value="weekdays">Weekdays</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
      )}

      <label className="check-row">
        <input
          type="checkbox" checked={!!f.remind && remindable}
          onChange={e => set('remind', e.target.checked)}
          disabled={!remindable}
        />
        <span>
          Remind me{' '}
          {!remindable && (
            <em className="hint-inline">
              {f.repeat && f.repeat !== 'none'
                ? '(needs a time)'
                : isFixed ? '(needs a time)' : '(needs a date and time)'}
            </em>
          )}
        </span>
      </label>
      {f.remind && remindable && (f.repeat !== 'none' || isFixed) && (
        <p className="hint">Alerts are scheduled a couple of weeks ahead and refill when you open the app.</p>
      )}

      {f.remind && remindable && (
        <>
          <label className="check-row">
            <input type="checkbox" checked={!!f.fullscreen}
              onChange={e => set('fullscreen', e.target.checked)} />
            <span>
              Full-screen alarm{' '}
              <em className="hint-inline">takes over the screen — swipe to answer</em>
            </span>
          </label>
          {f.fullscreen && (
            <div className="card alarm-bg-card">
              {imageUrl
                ? <div className="alarm-bg-preview" style={{ backgroundImage: `url(${imageUrl})` }} />
                : <div className="alarm-bg-preview empty">No image — the alarm uses the dark Cadence look.</div>}
              <div className="row-btns">
                <button type="button" className="btn ghost" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
                  {imgBusy ? 'Loading…' : (imageUrl ? 'Change image' : 'Choose from gallery')}
                </button>
                {imageUrl && <button type="button" className="btn ghost danger" onClick={removeImage}>Remove</button>}
              </div>
              <p className="hint">A background for this alarm, frosted like glass. Stays on this phone.</p>
              <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{ display: 'none' }} />
            </div>
          )}
        </>
      )}

      <label className="field">
        <span>Notes</span>
        <textarea
          className="notes"
          value={f.notes}
          onChange={e => set('notes', e.target.value)}
          rows={4}
          placeholder={'Optional — press Enter for a new line.\n\nDetails, links, sub-steps…'}
        />
      </label>

      <div className="row-btns">
        <button className="btn primary" onClick={() => f.title.trim() && onSave(f)}>Save</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
        {onDelete && <button className="btn tiny danger" onClick={onDelete}>Delete</button>}
      </div>
    </div>
  );
}
