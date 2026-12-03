// modules/planner/DayPlan.jsx — the plan for ONE day. Used for today and, via the
// calendar, for any other day: the same Ivy Lee / 1-3-5 picker, date-parameterised.
import { useMemo, useRef, useState } from 'react';
import { ActionSheet } from '../../components/ActionSheet.jsx';
import { SwitchFlow } from './SwitchFlow.jsx';
import {
  AREAS, METHODS, SLOTS, accentFor, activeMethod, areaOf, byPriority, byTime,
  canPlan, dateKey, dayLabel, dueStatus, filterCandidates, fixedItems, fromKey,
  isDone, isFixed, itemsOnDate, planCounts, slotLetter, sortPlan, subLabel,
  todayKey, unfinishedBefore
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

// A check offered by another module for today's PLAN (group 'plan'). Daily
// contributions are no longer shown in the planner — the daily block is the
// user's own — so this renders only plan-group checks: its tick, its `meta`
// badge, and the tap-through to the module that owns it.
//
// `onChanged` is not optional in spirit: a check's `done` comes from a snapshot
// the planner screen took, and toggling it writes to the OTHER module's storage,
// which nothing here observes. ctx.refresh() alone bumps a counter no module
// screen ever sees, so without a re-read the tick would flip in storage and
// stay put on screen — and the obvious retry would silently undo the write.
function CheckRow({ ctx, check, onChanged }) {
  return (
    <li className={'task check' + (check.done ? ' done' : '')} style={{ '--accent': check.accent }}>
      {check.toggle ? (
        <button className="tick"
          onClick={async () => { await check.toggle(ctx); await onChanged?.(); ctx.refresh(); }}
          aria-label={check.done ? 'Mark undone' : 'Mark done'}>{check.done ? '✓' : ''}</button>
      ) : (
        <span className={'tick static' + (check.done ? ' on' : '')}>{check.done ? '✓' : ''}</span>
      )}
      <button className="task-body" onClick={() => ctx.navigate(check.moduleId)}>
        <span className="task-title">{check.label}</span>
        <span className="task-sub">{check.moduleTitle} · tap to open</span>
      </button>
      {check.meta && <span className="rank">{check.meta}</span>}
      <span className="chev">›</span>
    </li>
  );
}

export function DayPlan({ ctx, planner, checks, planKey, onEdit, onAdd, onMutate, onChecksChanged }) {
  const { items, settings, toggle, plan, unplan, setMethod } = planner;
  const day = fromKey(planKey);
  // "Today" for the plan is the checklist's logical today (day-start setting),
  // not midnight — so between midnight and the start, the day you're still up
  // for stays "today" here too.
  const isToday = planKey === todayKey(settings);
  const [slotFor, setSlotFor] = useState(null);   // 1-3-5: task awaiting a slot choice
  const [areaFilter, setAreaFilter] = useState('all'); // 'all' | an area id
  const [query, setQuery] = useState('');         // candidate search
  const [carryNote, setCarryNote] = useState('');
  const [menuFor, setMenuFor] = useState(null);   // item whose ⋯ menu is open
  const [switching, setSwitching] = useState(null); // guided method-switch flow state

  // The day's method comes from its tasks; the setting only decides what an
  // EMPTY day starts in. Two devices can therefore never disagree about a
  // planned day, whatever their local settings say.
  const active = activeMethod(items, planKey);
  const method = active ?? (settings.method || 'ivy');

  const fixed = useMemo(() => fixedItems(items), [items]);
  const leftovers = useMemo(() => unfinishedBefore(items, planKey), [items, planKey]);
  const planned = useMemo(
    () => sortPlan(items.filter(i => i.planned === planKey), method),
    [items, planKey, method]
  );
  const counts = planCounts(items, planKey);

  // Other modules' checks for today's PLAN (group 'plan') sit with the tasks
  // picked for today. The daily block is the user's own fixed dailies only —
  // modules no longer inject 'daily' rows (Lexicon's word of the day lived
  // here; it's on its own screen and dashboard glance now). Only on today — a
  // check is about the day you're in, not one you're planning.
  const planChecks = isToday ? checks.filter(c => c.group === 'plan') : [];

  // Other things landing on this day that aren't on the plan.
  const scheduled = useMemo(
    () => itemsOnDate(items, day).filter(i => i.planned !== planKey).sort(byTime),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, planKey]
  );

  // The pickable pool — nothing that's already shown above, and E (eliminate)
  // stays hidden: it's meant to be dropped, and Lists is where it's managed.
  const pool = useMemo(() => {
    const shown = new Set(scheduled.map(i => i.id));
    return items.filter(i =>
      !isFixed(i) && i.planned !== planKey && !isDone(i, planKey)
      && !shown.has(i.id) && i.priority !== 'E');
  }, [items, planKey, scheduled]);

  // Search narrows first, then the area chip; the chips count the searched
  // pool, so a chip always says how many rows picking it would show.
  const searched = useMemo(() => filterCandidates(pool, { query }), [pool, query]);
  const candidates = useMemo(
    () => filterCandidates(searched, { area: areaFilter }).sort((a, b) => {
      // Overdue relative to this day floats to the top — it's the most likely pick.
      const da = dueStatus(a, planKey) === 'overdue' ? 0 : 1;
      const db = dueStatus(b, planKey) === 'overdue' ? 0 : 1;
      return da - db || byPriority(a, b);
    }),
    [searched, areaFilter, planKey]
  );

  // In 1-3-5 the plan has three slots (big 1 / medium 3 / small 5). Tapping +
  // on a task opens a chooser so you place it in whichever slot you want — no
  // forced big→medium→small order. `slotFor` holds the task being placed.
  const slotOpen = slot => canPlan(items, planKey, '135', slot);
  const anySlotOpen = Object.keys(SLOTS).some(slotOpen);

  async function addToPlan(item, slot) {
    if (method === 'ivy') {
      await plan(item.id, planKey, { rank: counts.total + 1 });
    } else {
      if (!slot || !slotOpen(slot)) return;
      await plan(item.id, planKey, { slot });
    }
  }

  // Add buttons are live when there's room: any of the six in Ivy, any slot in
  // 1-3-5 (the chooser then handles which).
  const allowed = method === 'ivy'
    ? canPlan(items, planKey, 'ivy')
    : anySlotOpen;

  // On a touch app a double-tap is routine, and between two flow steps the
  // same button position belongs to the NEXT task — one echo tap could slot a
  // task unseen or even commit the whole conversion. Every step transition
  // arms this stamp, and taps (or the cancel the sheet fires before an action
  // runs) inside the window are swallowed.
  const switchGuard = useRef(0);
  function armGuard() { switchGuard.current = Date.now(); }
  function guardTap() {
    if (Date.now() - switchGuard.current < 300) return false;
    armGuard();
    return true;
  }
  function cancelSwitch() {
    if (Date.now() - switchGuard.current < 300) return; // a double-tap's echo
    setSwitching(null);
  }

  // Tapping the active method does nothing. Tapping the other one switches
  // instantly while the plan is empty; with tasks on it, it starts the guided
  // conversion — every OPEN task re-placed by hand, nothing silent, nothing
  // lost. Finished tasks convert automatically and stay on the day (the week
  // review counts them by `planned`), so the flow never asks about them.
  async function tapMethod(id) {
    if (id === method) return;
    if (active == null) { await setMethod(id); return; }
    const open = planned.filter(t => !isDone(t, planKey));
    if (id === '135') {
      if (!open.length) {
        await planner.convert(planKey, '135');
        await setMethod('135');
        return;
      }
      armGuard();
      setSwitching({ to: '135', tasks: sortPlan(open, 'ivy'), idx: 0, choices: {} });
    } else {
      const ordered = sortPlan(open, '135');
      if (ordered.length <= 6) {
        // Six or fewer convert straight over, slot order becoming the ranking.
        await planner.convert(planKey, 'ivy', ordered.map(t => t.id));
        await setMethod('ivy');
      } else {
        armGuard();
        setSwitching({ to: 'ivy', tasks: ordered, keep: ordered.slice(0, 6).map(t => t.id) });
      }
    }
  }

  async function chooseSlot(taskId, slot) {
    const s = switching;
    if (!s || !guardTap()) return;
    const choices = { ...s.choices, [taskId]: slot };
    if (s.idx + 1 < s.tasks.length) {
      setSwitching({ ...s, idx: s.idx + 1, choices });
    } else {
      setSwitching(null);
      await planner.convert(planKey, '135', choices);
      await setMethod('135');
    }
  }

  function toggleKeep(taskId) {
    const s = switching;
    if (!s) return;
    const keep = s.keep.includes(taskId) ? s.keep.filter(k => k !== taskId) : [...s.keep, taskId];
    setSwitching({ ...s, keep });
  }

  async function confirmKeep() {
    const s = switching;
    if (!s || !guardTap()) return;
    setSwitching(null);
    // Ranks follow the slot order however the six were tapped together.
    await planner.convert(planKey, 'ivy', s.tasks.filter(t => s.keep.includes(t.id)).map(t => t.id));
    await setMethod('ivy');
  }

  return (
    <div className="today">
      <div className="method-row">
        {METHODS.map(m => (
          <button
            key={m.id}
            className={'seg' + (method === m.id ? ' on' : '') + (active != null && active !== m.id ? ' locked' : '')}
            onClick={() => tapMethod(m.id)}
          >{m.label}</button>
        ))}
      </div>
      <p className="hint">
        {METHODS.find(m => m.id === method)?.hint}
        {active != null && ` — tap ${METHODS.find(m => m.id !== method)?.label} to convert the plan`}
      </p>

      {method === 'ivy' ? (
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

      {/* Every day: your fixed dailies — your own, nothing injected */}
      {fixed.length > 0 && (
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
              // Skipped = the other method's leftovers, sent back to Lists;
              // same-method ones always land (overflowing rather than dropping).
              setCarryNote(res.moved
                ? `Moved ${res.moved}${res.skipped ? ` — ${res.skipped} from the other method went back to Lists` : ''}.`
                : res.skipped
                  ? `${res.skipped} from the other method went back to Lists.`
                  : 'Nothing to carry over.');
            }}
          >Carry over</button>
        </div>
      )}
      {carryNote && <p className="statusline">{carryNote}</p>}

      <h3 className="section-h">{isToday ? 'Today’s plan' : `Plan for ${dayLabel(planKey)}`}</h3>
      {planned.length === 0 && planChecks.length === 0 && (
        <p className="empty">Nothing chosen yet — pick from below.</p>
      )}
      <ul className="list">
        {planChecks.map(c => (
          <CheckRow key={c.moduleId + ':' + c.id} ctx={ctx} check={c} onChanged={onChecksChanged} />
        ))}
        {planned.map((it, i) => (
          <Row
            key={it.id} item={it} planKey={planKey} done={isDone(it, planKey)} showDue
            onToggle={() => toggle(it.id, planKey)}
            onOpen={() => onEdit(it)}
            right={
              <span className="task-right">
                {method === 'ivy' && <span className="rank">{i + 1}</span>}
                {method === '135' && <span className="rank slot">{slotLetter(it)}</span>}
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
                  <button className="btn tiny" disabled={!allowed}
                    onClick={() => method === '135' ? setSlotFor(it) : addToPlan(it)}
                    title="Add to this day’s plan">+</button>
                )}
              />
            ))}
          </ul>
        </>
      )}

      <h3 className="section-h">Add to plan</h3>
      <input
        className="search"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search tasks…"
        autoCapitalize="off"
      />
      <div className="chips filter-chips">
        {[{ id: 'all', label: 'All' }, ...AREAS].map(a => {
          const n = a.id === 'all' ? searched.length : searched.filter(i => i.area === a.id).length;
          return (
            <button
              key={a.id}
              className={'chip' + (areaFilter === a.id ? ' on' : '')}
              style={a.accent ? { '--chip': a.accent } : undefined}
              onClick={() => setAreaFilter(a.id)}
            >{a.label} <span className="chip-count">{n}</span></button>
          );
        })}
      </div>
      {candidates.length === 0 && (
        <p className="empty">
          {areaFilter !== 'all' && searched.length > 0
            // The area chip is what emptied the list — the counts above show
            // other areas still match, so don't blame the search.
            ? `Nothing in ${areaOf(areaFilter).label}${query.trim() ? ' matches' : ' right now'}.`
            : query.trim()
              ? 'Nothing matches your search.'
              : 'No open tasks. Add some in Lists.'}
        </p>
      )}
      <ul className="list compact">
        {candidates.map(it => (
          <Row
            key={it.id} item={it} planKey={planKey} done={false} showDue
            onToggle={() => toggle(it.id, planKey)}
            onOpen={() => onEdit(it)}
            right={
              <button className="btn tiny" disabled={!allowed}
                onClick={() => method === '135' ? setSlotFor(it) : addToPlan(it)}
                title={method === '135' ? 'Choose a slot' : 'Add to plan'}>+</button>
            }
          />
        ))}
      </ul>

      <button className="btn primary wide" onClick={() => onAdd({ date: planKey })}>
        + New task on {isToday ? 'today' : dayLabel(planKey)}
      </button>

      {switching && (
        <SwitchFlow
          flow={switching}
          onChoose={chooseSlot}
          onKeep={toggleKeep}
          onConfirm={confirmKeep}
          onCancel={cancelSwitch}
        />
      )}

      {slotFor && (
        <ActionSheet
          title={slotFor.title}
          subtitle="Which slot?"
          onClose={() => setSlotFor(null)}
          actions={Object.keys(SLOTS).map(slot => {
            const open = slotOpen(slot);
            return {
              id: slot,
              label: slot.charAt(0).toUpperCase() + slot.slice(1),
              hint: open ? `${counts[slot]}/${SLOTS[slot]} used` : `full · ${SLOTS[slot]}/${SLOTS[slot]}`,
              disabled: !open,
              run: async () => { if (open) await addToPlan(slotFor, slot); }
            };
          })}
        />
      )}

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
