// modules/planner/DayPlan.jsx — the plan for ONE day. Used for today and, via the
// calendar, for any other day: the same Ivy Lee / 1-3-5 picker, date-parameterised.
import { useMemo, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import {
  METHODS, SLOTS, accentFor, areaOf, byPriority, byTime, canPlan, dateKey, dayLabel,
  dueStatus, fixedItems, fromKey, isDone, isFixed, itemsOnDate, planCounts,
  sortPlan, subLabel, unfinishedBefore
} from './model.js';

function DueBadge({ item, planKey }) {
  const status = dueStatus(item, planKey);
  if (!status) return null;
  return (
    <span className={'due ' + status}>
      {status === 'overdue' ? 'was due ' : 'due '}{dayLabel(item.date)}
    </span>
  );
}

function Row({ item, done, planKey, onToggle, onOpen, right, showDue }) {
  const area = areaOf(item.area);
  const sub = subLabel(item.area, item.sub);
  return (
    <li className={'task' + (done ? ' done' : '')} style={{ '--accent': isFixed(item) ? '#C4785C' : accentFor(item) }}>
      <button className="tick" onClick={onToggle} aria-label={done ? 'Mark undone' : 'Mark done'}>
        {done ? '✓' : ''}
      </button>
      <button className="task-body" onClick={onOpen}>
        <span className="task-title">{item.title}</span>
        <span className="task-sub">
          {!isFixed(item) && <span className="pill">{item.priority}</span>}
          {isFixed(item) ? 'daily' : (sub ? `${area.label} · ${sub}` : area.label)}
          {item.start && <> · {item.start}</>}
          {item.notes && <span className="note-dot" title="Has notes">✎</span>}
          {showDue && <DueBadge item={item} planKey={planKey} />}
        </span>
      </button>
      {right}
    </li>
  );
}

export function DayPlan({ ctx, planner, checks, planKey, onEdit, onAdd, onMutate }) {
  const { items, settings, toggle, plan, unplan, setMethod } = planner;
  const day = fromKey(planKey);
  const isToday = planKey === dateKey();
  const [picking, setPicking] = useState(null);
  const [filter, setFilter] = useState('all');   // 'all' | 'A'..'E'
  const [carryNote, setCarryNote] = useState('');
  const [menuFor, setMenuFor] = useState(null);   // item whose ⋯ menu is open

  const fixed = useMemo(() => fixedItems(items), [items]);
  const leftovers = useMemo(() => unfinishedBefore(items, planKey), [items, planKey]);
  const planned = useMemo(
    () => sortPlan(items.filter(i => i.planned === planKey), settings.method),
    [items, planKey, settings.method]
  );
  const counts = planCounts(items, planKey);

  // Other things landing on this day that aren't on the plan.
  const scheduled = useMemo(
    () => itemsOnDate(items, day).filter(i => i.planned !== planKey).sort(byTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, planKey]
  );

  // Candidates for the plan — nothing that's already shown above. 'all' hides
  // E (eliminate) since it's meant to be dropped; picking E explicitly shows it.
  const candidates = useMemo(() => {
    const shown = new Set(scheduled.map(i => i.id));
    return items
      .filter(i => !isFixed(i) && i.planned !== planKey && !isDone(i, planKey) && !shown.has(i.id))
      .filter(i => (filter === 'all' ? i.priority !== 'E' : i.priority === filter))
      .sort((a, b) => {
        // Overdue relative to this day floats to the top — it's the most likely pick.
        const da = dueStatus(a, planKey) === 'overdue' ? 0 : 1;
        const db = dueStatus(b, planKey) === 'overdue' ? 0 : 1;
        return da - db || byPriority(a, b);
      });
  }, [items, planKey, scheduled, filter]);

  // In 1-3-5 the plan has three slots (big 1 / medium 3 / small 5). A task goes
  // into the slot you've tapped in the chip row; if you haven't tapped one, we
  // fall back to the first slot that still has room, so the add button always
  // does something sensible rather than sitting dead.
  const firstOpenSlot = () =>
    Object.keys(SLOTS).find(s => canPlan(items, planKey, '135', s)) || null;

  async function addToPlan(item) {
    if (settings.method === 'ivy') {
      await plan(item.id, planKey, { rank: counts.total + 1 });
    } else {
      const slot = (picking && canPlan(items, planKey, '135', picking))
        ? picking
        : firstOpenSlot();
      if (!slot) return;              // every slot full — nothing to do
      await plan(item.id, planKey, { slot });
    }
    setPicking(null);
  }

  // Whether the add buttons are live. Ivy: any room in the six. 1-3-5: room in
  // the slot you've picked, or — when you haven't picked one — room in ANY slot
  // (the button then picks the slot for you). This is what makes "pick slot"
  // clickable; gating it on a slot already being picked was the deadlock.
  const allowed = settings.method === 'ivy'
    ? canPlan(items, planKey, 'ivy')
    : (picking ? canPlan(items, planKey, '135', picking) : !!firstOpenSlot());

  return (
    <div className="today">
      <div className="method-row">
        {METHODS.map(m => (
          <button
            key={m.id}
            className={'seg' + (settings.method === m.id ? ' on' : '')}
            onClick={() => setMethod(m.id)}
          >{m.label}</button>
        ))}
      </div>
      <p className="hint">{METHODS.find(m => m.id === settings.method)?.hint}</p>

      {settings.method === 'ivy' ? (
        <div className="meter">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className={'pip' + (i < counts.total ? ' on' : '')} />
          ))}
          <span className="meter-label">{counts.total}/6 chosen</span>
        </div>
      ) : (
        <div className="meter-set">
          {Object.entries(SLOTS).map(([slot, max]) => (
            <div key={slot} className="meter">
              <span className="slot-name">{slot}</span>
              {Array.from({ length: max }, (_, i) => (
                <span key={i} className={'pip' + (i < counts[slot] ? ' on' : '')} />
              ))}
            </div>
          ))}
        </div>
      )}

      {/* Every day: your fixed dailies and any module-provided ones, one list */}
      {(fixed.length > 0 || (isToday && checks.length > 0)) && (
        <>
          <h3 className="section-h">Every day</h3>
          <ul className="list fixed-block">
            {fixed.map(it => (
              <Row
                key={it.id} item={it} planKey={planKey} done={isDone(it, planKey)}
                onToggle={() => toggle(it.id, planKey)}
                onOpen={() => onEdit(it)}
              />
            ))}
            {isToday && checks.map(c => (
              <li key={c.moduleId + ':' + c.id}
                  className={'task check' + (c.done ? ' done' : '')}
                  style={{ '--accent': c.accent }}>
                {c.toggle ? (
                  <button className="tick" onClick={async () => { await c.toggle(ctx); ctx.refresh(); }}
                    aria-label={c.done ? 'Mark undone' : 'Mark done'}>{c.done ? '✓' : ''}</button>
                ) : (
                  <span className={'tick static' + (c.done ? ' on' : '')}>{c.done ? '✓' : ''}</span>
                )}
                <button className="task-body" onClick={() => ctx.navigate(c.moduleId)}>
                  <span className="task-title">{c.label}</span>
                  <span className="task-sub">{c.moduleTitle} · tap to open</span>
                </button>
                <span className="chev">›</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {leftovers.length > 0 && (
        <div className="alert-strip inline">
          <span>{leftovers.length} unfinished from earlier</span>
          <button
            className="btn tiny"
            onClick={async () => {
              const res = await planner.carryOver(planKey);
              setCarryNote(res.moved
                ? `Moved ${res.moved}${res.skipped ? ` — ${res.skipped} didn’t fit` : ''}.`
                : 'Plan is already full.');
            }}
          >Carry over</button>
        </div>
      )}
      {carryNote && <p className="statusline">{carryNote}</p>}

      <h3 className="section-h">{isToday ? 'Today’s plan' : `Plan for ${dayLabel(planKey)}`}</h3>
      {planned.length === 0 && <p className="empty">Nothing chosen yet — pick from below.</p>}
      <ul className="list">
        {planned.map((it, i) => (
          <Row
            key={it.id} item={it} planKey={planKey} done={isDone(it, planKey)} showDue
            onToggle={() => toggle(it.id, planKey)}
            onOpen={() => onEdit(it)}
            right={
              <span className="task-right">
                {settings.method === 'ivy' && <span className="rank">{i + 1}</span>}
                {settings.method === '135' && <span className="rank slot">{it.slot?.[0]?.toUpperCase()}</span>}
                <button className="btn tiny menu-btn" onClick={() => setMenuFor(it)} aria-label="More">⋯</button>
              </span>
            }
          />
        ))}
      </ul>

      {scheduled.length > 0 && (
        <>
          <h3 className="section-h">Also {isToday ? 'today' : 'this day'}</h3>
          <ul className="list">
            {scheduled.map(it => (
              <Row
                key={it.id} item={it} planKey={planKey} done={isDone(it, planKey)}
                onToggle={() => toggle(it.id, planKey)}
                onOpen={() => onEdit(it)}
                right={!isDone(it, planKey) && (
                  <button className="btn tiny" disabled={!allowed} onClick={() => addToPlan(it)}
                    title="Add to this day’s plan">+</button>
                )}
              />
            ))}
          </ul>
        </>
      )}

      <h3 className="section-h">Add to plan</h3>
      <div className="chips filter-chips">
        {['all', 'A', 'B', 'C', 'D', 'E'].map(f => {
          const n = f === 'all'
            ? items.filter(i => !isFixed(i) && i.planned !== planKey && !isDone(i, planKey) && i.priority !== 'E').length
            : items.filter(i => !isFixed(i) && i.planned !== planKey && !isDone(i, planKey) && i.priority === f).length;
          return (
            <button
              key={f}
              className={'chip' + (filter === f ? ' on' : '')}
              onClick={() => setFilter(f)}
            >{f === 'all' ? 'All' : f} <span className="chip-count">{n}</span></button>
          );
        })}
      </div>
      {settings.method === '135' && (
        <div className="chips">
          {Object.keys(SLOTS).map(slot => (
            <button
              key={slot}
              className={'chip' + (picking === slot ? ' on' : '')}
              disabled={!canPlan(items, planKey, '135', slot)}
              onClick={() => setPicking(picking === slot ? null : slot)}
            >{slot} {counts[slot]}/{SLOTS[slot]}</button>
          ))}
        </div>
      )}
      {candidates.length === 0 && (
        <p className="empty">
          {filter === 'all' ? 'No open tasks. Add some in Lists.' : `Nothing in ${filter} right now.`}
        </p>
      )}
      <ul className="list compact">
        {candidates.map(it => (
          <Row
            key={it.id} item={it} planKey={planKey} done={false} showDue
            onToggle={() => toggle(it.id, planKey)}
            onOpen={() => onEdit(it)}
            right={
              <button className="btn tiny" disabled={!allowed} onClick={() => addToPlan(it)}
                title={settings.method === '135' && !picking
                  ? `Add to the ${firstOpenSlot() || ''} slot`
                  : 'Add to plan'}>
                {settings.method === '135' && !picking ? `+ ${firstOpenSlot() || ''}` : '+'}
              </button>
            }
          />
        ))}
      </ul>

      <button className="btn primary wide" onClick={() => onAdd({ date: planKey })}>
        + New task on {isToday ? 'today' : dayLabel(planKey)}
      </button>

      {menuFor && (
        <ActionSheet
          title={menuFor.title}
          subtitle={areaOf(menuFor.area).label}
          onClose={() => setMenuFor(null)}
          actions={[
            {
              id: 'finish', label: 'Finish',
              hint: 'Mark it done and clear it from the plan',
              run: () => planner.finish(menuFor.id, planKey)
            },
            {
              id: 'mutate', label: 'Finish and carry on',
              hint: 'Close this one, start its follow-up with the same details',
              run: async () => {
                const draft = await planner.mutate(menuFor.id, planKey);
                if (draft) onMutate(draft);
              }
            },
            {
              id: 'unplan', label: 'Take off the plan',
              hint: 'Keep the task, just not for this day',
              run: () => planner.unplan(menuFor.id)
            },
            {
              id: 'edit', label: 'Edit',
              run: async () => onEdit(menuFor)
            },
            {
              id: 'delete', label: 'Delete', danger: true,
              hint: 'Removes it everywhere, on both devices',
              run: () => planner.remove(menuFor.id)
            }
          ]}
        />
      )}
    </div>
  );
}
