// components/AlarmClassPicker.jsx — choose which of the three alarm classes a
// full-screen alarm belongs to. Each class is a separate Android notification
// channel, so the user can give each its own sound in Android settings. Used by
// every editor that sets a full-screen alarm (Alarms, Calendar entries, task
// events). The day-review checklist has its own fixed channel and no picker.
import { ALARM_CLASSES, alarmClass } from '../services/alarmClass.js';

export function AlarmClassPicker({ value, onChange, heading = true }) {
  const cur = alarmClass(value);
  return (
    <>
      {heading && <h3 className="section-h">Alarm class</h3>}
      <div className="card">
        <div className="chips class-chips" role="group" aria-label="Alarm class">
          {ALARM_CLASSES.map(c => (
            <button
              key={c}
              type="button"
              className={'chip' + (cur === c ? ' on' : '')}
              aria-pressed={cur === c}
              onClick={() => onChange(c)}
            >Class {c}</button>
          ))}
        </div>
        <p className="hint">
          Each class rings on its own Android channel — give them different sounds in
          Android notification settings (Cadence → Notification categories). The
          checklist reminder has its own class.
        </p>
      </div>
    </>
  );
}
