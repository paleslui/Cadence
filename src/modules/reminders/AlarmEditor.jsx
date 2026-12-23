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

export function AlarmEditor({ initial, initialImageUrl = null, onSave, onCancel, onDelete }) {
  const base = initial || newAlarm();
  const [label, setLabel] = useState(base.label || '');
  const [time, setTime] = useState(base.time || '09:00');
  const [mode, setMode] = useState(base.days && base.days.length ? 'repeat' : (base.date ? 'once' : 'repeat'));
  const [days, setDays] = useState(base.days && base.days.length ? [...base.days] : [1, 2, 3, 4, 5]);
  const [date, setDate] = useState(base.date || dateKey(new Date(Date.now() + 86400000)));

  const [imageUrl, setImageUrl] = useState(initialImageUrl);   // preview (data URL)
  const [imageData, setImageData] = useState(null);            // a freshly picked one
  const [imageName, setImageName] = useState(base.image || null); // the existing file
  const [removed, setRemoved] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const fileRef = useRef(null);

  const [vibName, setVibName] = useState(base.vibrationName || DEFAULT_LABEL);
  const [customPattern, setCustomPattern] = useState(
    base.vibrationName === 'Custom' && Array.isArray(base.vibration) ? base.vibration : null
  );
  const [recording, setRecording] = useState(false);
  const [recView, setRecView] = useState([]);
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
    image: removed ? null : (imageName || null),
    imageData: imageData || null,
    vibration: selectedPattern,
    vibrationName: vibName
  };
  const problem = alarmProblem(draft);

  function toggleDay(d) {
    setDays(prev => prev.includes(d) ? prev.filter(x => x !== d) : [...prev, d]);
  }
  const allOn = days.length === 7;

  async function onFile(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setImgBusy(true);
    try {
      const url = await downscale(file);
      setImageData(url);
      setImageUrl(url);
      setRemoved(false);
    } catch { /* ignore an unreadable image */ }
    setImgBusy(false);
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

  function removeImage() {
    setImageData(null);
    setImageUrl(null);
    setImageName(null);
    setRemoved(true);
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
        {imageUrl
          ? <div className="alarm-bg-preview" style={{ backgroundImage: `url(${imageUrl})` }} />
          : <div className="alarm-bg-preview empty">No image — the alarm uses the dark Cadence look.</div>}
        <div className="row-btns">
          <button className="btn ghost" disabled={imgBusy} onClick={() => fileRef.current?.click()}>
            {imgBusy ? 'Loading…' : (imageUrl ? 'Change image' : 'Choose from gallery')}
          </button>
          {imageUrl && <button className="btn ghost danger" onClick={removeImage}>Remove</button>}
        </div>
        <p className="hint">Shown behind this alarm, frosted like glass. Stays on this phone.</p>
        <input ref={fileRef} type="file" accept="image/*" onChange={onFile} style={{ display: 'none' }} />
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
