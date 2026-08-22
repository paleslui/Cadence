import { useEffect } from 'react';

// A bottom sheet of choices for one item. Used wherever a row needs more than a
// single tap: the planner's day view and the dashboard both hand it the same
// shape, so an action behaves identically in either place.
//
// A sheet rather than a dropdown: no positioning maths, a big touch target, and
// it reads the same on a phone and a laptop.
export function ActionSheet({ title, subtitle, actions, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="sheet-head">
          <div className="sheet-title">{title}</div>
          {subtitle && <div className="sheet-sub">{subtitle}</div>}
        </div>
        <ul className="sheet-actions">
          {actions.map(a => (
            <li key={a.id}>
              <button
                className={'sheet-action' + (a.danger ? ' danger' : '')}
                disabled={a.disabled}
                onClick={async () => { if (a.disabled) return; onClose(); await a.run(); }}
              >
                <span className="sheet-label">{a.label}</span>
                {a.hint && <span className="sheet-hint">{a.hint}</span>}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn ghost wide" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
