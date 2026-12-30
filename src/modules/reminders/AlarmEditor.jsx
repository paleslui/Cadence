// modules/reminders/AlarmEditor.jsx — add or edit one alarm reminder.
//
// Presentational: it holds the draft (time, label, how it repeats, its
// wallpaper) and hands a finished alarm back on save. Repeat is a set of
// weekdays (tap chips; "Every day" fills all seven); Once is a single date,
// after which the alarm disables itself. The background is a gallery photo,
// downscaled here before it's handed up to be saved to the phone's files.
import { useRef, useState } from 'react';
import { DOW, WEEK_ORDER, alarmProblem, dateKey, newAlarm } from './model.js';
import { PATTERNS, DEFAULT_LABEL, previewVibration } from './vibrations.js';
import { AlarmClassPicker } from '../../components/AlarmClassPicker.jsx';
import { alarmClass } from '../../services/alarmClass.js';

const PROBLEMS = {
  time: 'Pick a time.',
  when: 'Pick at least one weekday, or a date.',
  past: 'That date and time have already passed.'
};

// A picked File → a downscaled JPEG data URL (keeps the saved file small).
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

export function AlarmEditor({ initial, initialImages = [], folders = [], onApplyFolder, onSaveFolder, onDeleteFolder, onSave, onCancel, onDelete }) {
  const base = initial || newAlarm();
  const [label, setLabel] = useState(base.label || '');
  const [time, setTime] = useState(base.time || '09:00');
  const [mode, setMode] = useState(base.days && base.days.length ? 'repeat' : (base.date ? 'once' : 'repeat'));
  const [days, setDays] = useState(base.days && base.days.length ? [...base.days] : [1, 2, 3, 4, 5]);
  const [date, setDate] = useState(base.date || dateKey(new Date(Date.now() + 86400000)));

  const [images, setImages] = useState(initialImages || []);   // the whole set, as data URLs
  const [imgBusy, setImgBusy] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [saveFolderOpen, setSaveFolderOpen] = useState(false);
  const [manage, setManage] = useState(false);
  const fileRef = useRef(null);

  const [vibName, setVibName] = useState(base.vibrationName || DEFAULT_LABEL);
  const [customPattern, setCustomPattern] = useState(
    base.vibrationName === 'Custom' && Array.isArray(base.vibration) ? base.vibration : null
  );
  const [recording, setRecording] = useState(false);
  const [recView, setRecView] = useState([]);
  const [cls, setCls] = useState(alarmClass(base.cls));
  const rec = useRef({ segs: [], downAt: 0, lastUp: 0 });
  const selectedPattern = vibName === 'Custom'
    ? (customPattern || [700, 700])
    : (PATTERNS.find(x => x.label === vibName)?.pattern || PATTERNS[0].pattern);


  const draft = {
    ...base,
    label: label.trim() || 'Reminder',
    time,
    days: mode === 'repeat' ? days : [],
    date: mode === 'once' ? date : null,
    images,
    vibration: selectedPattern,
    vibrationName: vibName,
    cls
  };
  const problem = alarmProblem(draft);

  function toggleDay(d) {
    setDays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]);
  }
  const allOn = days.length === 7;

  async function onFile(e) {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    setImgBusy(true);
    try {
      for (const file of files) {
        try {
          const url = await downscale(file);
          setImages(prev => (prev.length >= 20 ? prev : [...prev, url]));
        } catch { /* skip an unreadable image */ }
      }
    } finally { setImgBusy(false); }
  }

  function removeAt(i) { setImages(prev => prev.filter((_, idx) => idx !== i)); }

  async function pickFolder(id) {
    const urls = await (onApplyFolder ? onApplyFolder(id) : Promise.resolve([]));
    if (urls && urls.length) setImages(urls);
  }

  async function doSaveFolder() {
    const name = folderName.trim();
    if (!name || !images.length) return;
    await (onSaveFolder ? onSaveFolder(name, images) : Promise.resolve());
    setFolderName('');
    setSaveFolderOpen(false);
  }

  function startRecording() { rec.current = { segs: [], downAt: 0, lastUp: 0 }; setRecView([]); setRecording(true); }
  function resetRecording() { rec.current = { segs: [], downAt: 0, lastUp: 0 }; setRecView([]); }
  function padDown() {
    const t = performance.now(); const r = rec.current;
    if (r.segs.length && r.lastUp) r.segs.push(Math.min(3000, Math.max(20, Math.round(t - r.lastUp))));
    r.downAt = t;
  }
  function padUp() {
    const r = rec.current; if (!r.downAt) return;
    const dur = Math.min(2000, Math.max(20, Math.round(performance.now() - r.downAt)));
    r.segs.push(dur); r.lastUp = performance.now(); r.downAt = 0;
    setRecView([...r.segs]); previewVibration([dur]);
  }
  function useRecording() {
    if (!recView.length) return;
    setCustomPattern([...recView]); setVibName('Custom'); setRecording(false); previewVibration(recView);
  }

  return (
    <div className="module">
      <div className="eyebrow cal-edit-h" tabIndex={-1}>{initial ? 'Edit alarm' : 'New alarm'}</div>

      <div className="card">
        <label className="field">
          <span>Time</span>
          <input type="time" value={time} onChange={e => setTime(e.target.value)} />
        </label>
        <label className="field">
          <span>Label</span>
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Measure customers" />
        </label>
      </div>

      <div className="seg-row">
        <button className={'seg' + (mode === 'repeat' ? ' on' : '')} onClick={() => setMode('repeat')}>Repeat</button>
        <button className={'seg' + (mode === 'once' ? ' on' : '')} onClick={() => setMode('once')}>Once</button>
      </div>

      {mode === 'repeat' ? (
        <div className="card">
          <div className="chips day-chips">
            {WEEK_ORDER.map(d => (
              <button key={d} className={'chip' + (days.includes(d) ? ' on' : '')} onClick={() => toggleDay(d)}>
                {DOW[d]}
              </button>
            ))}
          </div>
          <button className="btn ghost wide" onClick={() => setDays(allOn ? [] : [0, 1, 2, 3, 4, 5, 6])}>
            {allOn ? 'Clear all' : 'Every day'}
          </button>
        </div>
      ) : (
        <div className="card">
          <label className="field">
            <span>Date</span>
            <input type="date" value={date} min={dateKey()} onChange={e => setDate(e.target.value)} />
          </label>
          <p className="hint">Fires once, then turns itself off.</p>
        </div>
      )}

      <h3 className="section-h">Background</h3>
      <div className="card alarm-bg-card">
        {images.length > 0 ? (
          <div className="bg-grid">
            {images.map((url, i) => (
              <div key={i} className="bg-thumb" style={{ backgroundImage: `url(${url})` }}>
                <button type="button" className="bg-thumb-x" onClick={() => removeAt(i)} aria-label="Remove">×</button>
              </div>
            ))}
            {images.length < 20 && (
              <button type="button" className="bg-thumb add" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
                {imgBusy ? '…' : '+'}
              </button>
            )}
          </div>
        ) : (
          <div className="alarm-bg-preview empty">No image — the alarm uses the dark Cadence look.</div>
        )}

        {images.length === 0 && (
          <div className="row-btns">
            <button className="btn ghost" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
              {imgBusy ? 'Loading…' : 'Choose from gallery'}
            </button>
          </div>
        )}

        <p className="hint">
          {images.length > 1
            ? 'A recurring alarm shows a random one of these each time it rings. Stays on this phone.'
            : 'Shown behind this alarm, frosted like glass. Add more for a random pick each time. Stays on this phone.'}
        </p>

        <div className="bg-folders">
          {folders.length > 0 && (
            <>
              <div className="bg-folders-head">
                <span className="mini-label">Folders</span>
                <button type="button" className="link-btn" onClick={() => setManage(m => !m)}>
                  {manage ? 'Done' : 'Manage'}
                </button>
              </div>
              <div className="chips">
                {folders.map(f => (
                  <span key={f.id} className={'chip folder-chip' + (manage ? ' manage' : '')}>
                    <button type="button" className="folder-chip-main" onClick={() => !manage && pickFolder(f.id)}>
                      {f.name} <span className="folder-count">{(f.images || []).length}</span>
                    </button>
                    {manage && (
                      <button type="button" className="folder-chip-x" onClick={() => onDeleteFolder?.(f.id)} aria-label="Delete folder">×</button>
                    )}
                  </span>
                ))}
              </div>
            </>
          )}

          {saveFolderOpen ? (
            <div className="row-btns folder-save">
              <input className="text-input" placeholder="Folder name" value={folderName}
                onChange={e => setFolderName(e.target.value)} maxLength={40} autoFocus />
              <button className="btn primary" disabled={!folderName.trim() || !images.length} onClick={doSaveFolder}>Save</button>
              <button className="btn ghost" onClick={() => { setSaveFolderOpen(false); setFolderName(''); }}>Cancel</button>
            </div>
          ) : (
            images.length > 0 && (
              <button type="button" className="link-btn" onClick={() => setSaveFolderOpen(true)}>
                Save these as a folder…
              </button>
            )
          )}
        </div>

        <input ref={fileRef} type="file" accept="image/*" multiple onChange={onFile} style={{ display: 'none' }} />
      </div>

      <h3 className="section-h">Vibration</h3>
      <div className="card">
        <div className="chips vib-chips">
          {PATTERNS.map(pat => (
            <button key={pat.id}
              className={'chip' + (vibName === pat.label && !recording ? ' on' : '')}
              onClick={() => { setRecording(false); setVibName(pat.label); previewVibration(pat.pattern); }}>
              {pat.label}
            </button>
          ))}
          {customPattern && (
            <button
              className={'chip' + (vibName === 'Custom' && !recording ? ' on' : '')}
              onClick={() => { setRecording(false); setVibName('Custom'); previewVibration(customPattern); }}>
              Custom
            </button>
          )}
        </div>
        <p className="hint">Tap a pattern to feel it. It plays when the alarm fires, looping until you answer.</p>
        {!recording ? (
          <button className="btn ghost wide" onClick={startRecording}>Record your own</button>
        ) : (
          <div className="vib-rec">
            <button className="vib-pad" type="button"
              onPointerDown={padDown} onPointerUp={padUp} onPointerLeave={padUp} onPointerCancel={padUp}>
              Hold to buzz
            </button>
            <p className="hint">Tap and hold in a rhythm — each hold is a buzz, the gaps are pauses.</p>
            <div className="row-btns">
              <button className="btn ghost" disabled={!recView.length} onClick={() => previewVibration(recView)}>Preview</button>
              <button className="btn ghost" onClick={resetRecording}>Clear</button>
              <button className="btn primary" disabled={!recView.length} onClick={useRecording}>Use this</button>
            </div>
          </div>
        )}
      </div>

      <AlarmClassPicker value={cls} onChange={setCls} />

      {problem && <p className="hint warn">{PROBLEMS[problem] || 'That doesn’t work.'}</p>}

      <div className="row-btns">
        <button className="btn primary" disabled={!!problem} onClick={() => onSave(draft)}>Save</button>
        <button className="btn ghost" onClick={onCancel}>Cancel</button>
      </div>
      {onDelete && (
        <button className="btn ghost danger wide" style={{ marginTop: 10 }} onClick={onDelete}>Delete alarm</button>
      )}
    </div>
  );
}
