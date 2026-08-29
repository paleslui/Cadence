// modules/planner/SwitchFlow.jsx — the guided Ivy ↔ 1-3-5 switch. Stateless on
// purpose: DayPlan owns the flow object and the store call, this only renders
// the current step and reports choices — so a cancelled flow applies nothing
// and the component can be verified by rendering alone.
import { useEffect } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { SLOTS } from './model.js';

// 135 -> ivy with more than six open tasks: choose the six that stay. Ranks
// follow the slot order (DayPlan re-orders on confirm), not tap order. A
// component of its own so it can close on Escape like every other sheet.
function KeepPicker({ tasks, keep, onKeep, onConfirm, onCancel }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet" onClick={e => e.stopPropagation()} role="dialog" aria-label="Ivy Lee takes six">
        <div className="sheet-head">
          <div className="sheet-title">Ivy Lee takes six</div>
          <div className="sheet-sub">{keep.length}/6 kept — the rest go back to Lists</div>
        </div>
        <ul className="sheet-actions">
          {tasks.map(t => {
            const on = keep.includes(t.id);
            return (
              <li key={t.id}>
                <button
                  className={'sheet-action' + (on ? ' picked' : '')}
                  disabled={!on && keep.length >= 6}
                  onClick={() => onKeep(t.id)}
                >
                  <span className="sheet-label">{on ? '✓ ' : ''}{t.title}</span>
                  <span className="sheet-hint">{t.slot || '·'} · {t.priority}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <button className="btn primary wide" disabled={!keep.length} onClick={onConfirm}>
          Keep these {keep.length}
        </button>
        <button className="btn ghost wide" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  );
}

// flow, ivy -> 135: { to: '135', tasks, idx, choices } — one sheet per task,
//   walking the old ranking; slots fill up as they're chosen, and a task that
//   no longer fits can always go back to Lists instead.
// flow, 135 -> ivy: { to: 'ivy', tasks, keep } — pick which six survive.
export function SwitchFlow({ flow, onChoose, onKeep, onConfirm, onCancel }) {
  if (!flow) return null;

  if (flow.to === '135') {
    const task = flow.tasks[flow.idx];
    const used = { big: 0, medium: 0, small: 0 };
    Object.values(flow.choices).forEach(s => { if (used[s] != null) used[s]++; });
    return (
      <ActionSheet
        title={task.title}
        subtitle={`Task ${flow.idx + 1} of ${flow.tasks.length} — which slot?`}
        onClose={onCancel}
        actions={[
          ...Object.keys(SLOTS).map(slot => {
            const open = used[slot] < SLOTS[slot];
            return {
              id: slot,
              label: slot.charAt(0).toUpperCase() + slot.slice(1),
              hint: open ? `${used[slot]}/${SLOTS[slot]} used` : `full — ${SLOTS[slot]}/${SLOTS[slot]}`,
              disabled: !open,
              run: () => onChoose(task.id, slot)
            };
          }),
          {
            id: 'lists',
            label: 'Back to Lists',
            hint: 'Keep the task, just not on this plan',
            run: () => onChoose(task.id, 'lists')
          }
        ]}
      />
    );
  }

  return (
    <KeepPicker
      tasks={flow.tasks} keep={flow.keep}
      onKeep={onKeep} onConfirm={onConfirm} onCancel={onCancel}
    />
  );
}
