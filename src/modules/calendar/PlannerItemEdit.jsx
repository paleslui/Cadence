// modules/calendar/PlannerItemEdit.jsx — a planner task, edited from the
// calendar.
//
// The calendar implements none of this: the form is the planner's own
// ItemEditor, and what it saves goes through the planner's own store (the
// usePlanner hook's update / remove, with their touch stamps and reminder
// alarms) — the calendar only hands them over. What it adds is the frame that
// says WHAT is being edited: a planner task, the same record the planner's
// Lists show, in its area's colour and with the planner's dot — so it is never
// mistaken for one of the calendar's own entries (a rose square) beside it.
import { ItemEditor } from '../planner/ItemEditor.jsx';
import { accentFor, areaOf, dayLabel, subLabel } from '../planner/model.js';

export function PlannerItemEdit({ item, day, onSave, onDelete, onCancel, onOpenPlanner = null, refused = false }) {
  const area = areaOf(item.area);
  const sub = subLabel(item.area, item.sub);
  const repeats = item.repeat && item.repeat !== 'none';
  return (
    <section className="cal-edit is-task" style={{ '--task': accentFor(item) }}>
      <div className="cal-edit-h" tabIndex={-1}>
        <span className="cal-edit-kind"><span className="cal-dot" aria-hidden="true" />Planner task</span>
        <span className="cal-edit-where">{sub ? `${area.label} · ${sub}` : area.label}</span>
      </div>
      <p className="hint cal-edit-what">
        The same task as in the planner — what you change here changes it there.
        {repeats && ' It repeats, so this edits every day it lands on.'}
      </p>
      <ItemEditor initial={item} onSave={onSave} onCancel={onCancel} onDelete={onDelete} />
      {/* always there: a live region is only announced when its text changes */}
      <p className="hint warn cal-edit-note" role="status">{refused ? 'That didn’t save — nothing was changed. Try again.' : ''}</p>
      {onOpenPlanner && day && (
        <button className="btn tiny cal-edit-open" onClick={() => onOpenPlanner(day)}>
          Open {dayLabel(day)} in the planner
        </button>
      )}
    </section>
  );
}
