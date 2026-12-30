import { useEffect, useRef, useState } from 'react';

// A crop modal: the image, a draggable rectangle with corner handles, and a
// dimmed surround. Works with touch and mouse (pointer events). On apply it
// hands back the crop in the image's OWN pixels, so the editor can re-encode a
// genuinely smaller image rather than just hiding part of a big one.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const MIN = 28;   // smallest crop side, in displayed px

export function ImageCropper({ src, onApply, onCancel }) {
  const imgRef = useRef(null);
  const [disp, setDisp] = useState(null);   // displayed image size { w, h }
  const [rect, setRect] = useState(null);    // crop in displayed px { x, y, w, h }
  const drag = useRef(null);                  // { mode, startX, startY, start }

  function onImgLoad() {
    const el = imgRef.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight;
    const m = Math.round(Math.min(w, h) * 0.08);
    setDisp({ w, h });
    setRect({ x: m, y: m, w: w - 2 * m, h: h - 2 * m });
  }

  useEffect(() => {
    function move(e) {
      const d = drag.current;
      if (!d || !disp) return;
      const dx = e.clientX - d.startX, dy = e.clientY - d.startY;
      const s = d.start;
      let x = s.x, y = s.y, w = s.w, h = s.h;
      if (d.mode === 'move') {
        x = clamp(s.x + dx, 0, disp.w - s.w);
        y = clamp(s.y + dy, 0, disp.h - s.h);
      } else {
        let left = s.x, top = s.y, right = s.x + s.w, bottom = s.y + s.h;
        if (d.mode.indexOf('w') >= 0) left = clamp(s.x + dx, 0, right - MIN);
        if (d.mode.indexOf('e') >= 0) right = clamp(s.x + s.w + dx, left + MIN, disp.w);
        if (d.mode.indexOf('n') >= 0) top = clamp(s.y + dy, 0, bottom - MIN);
        if (d.mode.indexOf('s') >= 0) bottom = clamp(s.y + s.h + dy, top + MIN, disp.h);
        x = left; y = top; w = right - left; h = bottom - top;
      }
      setRect({ x, y, w, h });
      e.preventDefault();
    }
    function up() { drag.current = null; }
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [disp]);

  function start(mode, e) {
    if (!rect) return;
    drag.current = { mode, startX: e.clientX, startY: e.clientY, start: { ...rect } };
    e.preventDefault();
    e.stopPropagation();
  }

  function apply() {
    const el = imgRef.current;
    if (!rect || !disp || !el) return;
    const scale = (el.naturalWidth || disp.w) / disp.w;
    onApply({
      x: Math.round(rect.x * scale),
      y: Math.round(rect.y * scale),
      w: Math.round(rect.w * scale),
      h: Math.round(rect.h * scale)
    });
  }

  return (
    <div className="crop-backdrop" onClick={e => { if (e.target === e.currentTarget) onCancel(); }}>
      <div className="crop-modal" role="dialog" aria-label="Crop image">
        <div className="crop-stage">
          <img ref={imgRef} src={src} alt="" className="crop-img" onLoad={onImgLoad} draggable={false} />
          {rect && (
            <div
              className="crop-rect"
              style={{ left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }}
              onPointerDown={e => start('move', e)}
            >
              {['nw', 'ne', 'sw', 'se'].map(c => (
                <span key={c} className={'crop-handle ' + c} onPointerDown={e => start(c, e)} />
              ))}
            </div>
          )}
        </div>
        <div className="crop-actions">
          <button className="btn ghost" onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={apply}>Crop</button>
        </div>
      </div>
    </div>
  );
}
