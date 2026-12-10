'use client';

import { useMemo, useState } from 'react';
import { bldgOf, sanadInProject } from '@/lib/rules';
import { tier1Of } from '@/lib/departments';
import { useMeetings, useMyMeetings, useSanadTasks } from '@/lib/hooks';
import type { Dept, MeetingRow, MyMeetingEvent, ProjectRow, SanadTaskRow } from '@/lib/types';
import { meetForDept } from './MeetingsView';

// The Meetings tab inside a project's Agenda (Dec 10, 2026, Aldeeri: "add meetings tab inside a
// project agenda, which shows meetings associated with that project"). One list, built from:
//  - meeting notes (Gemini notes in Drive) whose title names the project's building,
//  - the meetings Sanad's tasks for this project came from (Source "Meeting: title, date"),
//  - your Google Calendar from 3 weeks back to 3 weeks ahead, meetings whose title names the building
//    or the project.
// The same meeting from several sources is shown once (same title words on the same day).

const DAY = 864e5;
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const normT = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const parseSrc = (source: string): { title: string; date: string | null } => {
  const m = String(source || '').match(/^\s*meeting:\s*(.*?),\s*(\d{4}-\d{2}-\d{2})\s*$/i);
  return m ? { title: m[1].trim(), date: m[2] } : { title: '', date: null };
};
const fmtDay = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return isNaN(+d) ? iso : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
};
const fmtTime = (ev: MyMeetingEvent) => (ev.allDay ? 'All day' : new Date(ev.start).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));

type Mtg = {
  key: string;
  title: string;
  date: string;
  ev?: MyMeetingEvent;
  note?: MeetingRow;
  tasks: SanadTaskRow[];
};

export default function ProjectMeetings({ project, dept }: { project: ProjectRow; dept: string | null }) {
  const bldg = bldgOf(project.name);
  const hasBldg = !!bldg && bldg !== 'none';
  const notes = useMeetings(hasBldg ? bldg : null);
  const sn = useSanadTasks(true);
  const from = useMemo(() => isoDay(new Date(Date.now() - 21 * DAY)), []);
  const cal = useMyMeetings(from, 42);
  const [open, setOpen] = useState<string | null>(null);
  const today = isoDay(new Date());

  const { upcoming, past } = useMemo(() => {
    const byKey = new Map<string, Mtg>();
    const find = (title: string, date: string) => {
      const t = normT(title);
      for (const m of byKey.values()) {
        if (m.date !== date) continue;
        const u = normT(m.title);
        if (u === t || (t && u && (u.includes(t) || t.includes(u)))) return m;
      }
      return null;
    };
    const add = (title: string, date: string): Mtg => {
      const hit = find(title, date);
      if (hit) return hit;
      const m: Mtg = { key: `${date}|${normT(title)}`, title, date, tasks: [] };
      byKey.set(m.key, m);
      return m;
    };
    const names = [bldg, project.name].filter((s) => s && s !== 'none').map((s) => normT(s));
    const namesIt = (title: string) => {
      const t = ` ${normT(title)} `;
      return names.some((n) => n && t.includes(` ${n} `));
    };

    if (cal.status === 'ok') {
      for (const ev of cal.data) {
        if (ev.kind || !namesIt(ev.summary)) continue;
        add(ev.summary, (ev.start || '').slice(0, 10)).ev = ev;
      }
    }
    if (notes.status === 'ok') {
      const t1 = tier1Of(dept) as Dept | null;
      const rows = t1 === 'HD' || t1 === 'BS' || t1 === 'UC' ? meetForDept(notes.data, t1) : notes.data;
      for (const n of rows) {
        const d = (n.date || '').slice(0, 10);
        if (!d) continue;
        add(n.meeting, d).note = n;
      }
    }
    if (sn.status === 'ok') {
      for (const t of sn.data) {
        if (!sanadInProject(t, project)) continue;
        const s = parseSrc(t.source);
        if (!s.title || !s.date) continue;
        add(s.title, s.date).tasks.push(t);
      }
    }
    const all = [...byKey.values()];
    return {
      upcoming: all.filter((m) => m.date >= today).sort((a, b) => a.date.localeCompare(b.date) || (a.ev?.start || '').localeCompare(b.ev?.start || '')),
      past: all.filter((m) => m.date < today).sort((a, b) => b.date.localeCompare(a.date)),
    };
  }, [cal.status, cal.data, notes.status, notes.data, sn.status, sn.data, project, dept, bldg, today]);

  const loading = cal.status === 'loading' || notes.status === 'loading' || sn.status === 'loading';
  const card = (m: Mtg) => {
    const steps = m.note?.next_steps ? m.note.next_steps.split('\n').filter(Boolean) : [];
    const isOpen = open === m.key;
    const link = m.note?.url && /^https?:\/\//.test(m.note.url) ? m.note.url : m.ev?.htmlLink || '';
    return (
      <div key={m.key} className={'pt-pm-row' + (isOpen ? ' pt-pm-open' : '')}>
        <button type="button" className="pt-pm-head" aria-expanded={isOpen} onClick={() => setOpen((o) => (o === m.key ? null : m.key))}>
          <span className="pt-pm-date">{fmtDay(m.date)}{m.ev ? ` · ${fmtTime(m.ev)}` : ''}</span>
          <span className="pt-pm-title">{m.title}</span>
          <span className="pt-pm-tags">
            {m.note && <span className="pt-pm-tag">Notes</span>}
            {m.tasks.length > 0 && <span className="pt-pm-tag pt-pm-tag-sn">{m.tasks.length} task{m.tasks.length === 1 ? '' : 's'}</span>}
            {m.ev && <span className="pt-pm-tag pt-pm-tag-cal">Calendar</span>}
          </span>
        </button>
        {isOpen && (
          <div className="pt-pm-body">
            {m.note?.summary && <p className="pt-pm-sum">{m.note.summary}</p>}
            {steps.length > 0 && (
              <>
                <div className="pt-pm-sub">Next steps from the notes</div>
                <ul className="pt-pm-list">{steps.map((x, i) => <li key={i}>{x}</li>)}</ul>
              </>
            )}
            {m.tasks.length > 0 && (
              <>
                <div className="pt-pm-sub">Tasks from this meeting</div>
                <ul className="pt-pm-list">
                  {m.tasks.map((t, i) => (
                    <li key={i}>{t.task}<span className="pt-pm-meta">{[t.owner, t.due ? `due ${fmtDay(t.due)}` : '', t.status].filter(Boolean).join(' · ')}</span></li>
                  ))}
                </ul>
              </>
            )}
            {!m.note && !m.tasks.length && <p className="pt-pm-sum pt-pm-quiet">No notes for this meeting yet.</p>}
            <div className="pt-pm-links">
              {link && <a href={link} target="_blank" rel="noopener">{m.note ? 'Open the notes' : 'Open in Google Calendar'}</a>}
              {m.ev?.meetUrl && <a href={m.ev.meetUrl} target="_blank" rel="noopener">Join the call</a>}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="pt-pm">
      <p className="pt-pm-hint">Meetings about {hasBldg ? `“${bldg}”` : project.name}: meeting notes, the meetings Sanad&rsquo;s tasks came from, and your calendar from 3 weeks back to 3 weeks ahead. Click a meeting to see its notes and tasks.</p>
      {cal.status === 'error' && <p className="pt-pm-hint pt-pm-quiet">Your calendar couldn&rsquo;t be read, so only notes and tasks are listed. Signing out and in again usually fixes it.</p>}
      <h3 className="pt-pm-h">Coming up</h3>
      {upcoming.length ? <div className="pt-pm-rows">{upcoming.map(card)}</div>
        : <p className="pt-pm-quiet">{loading ? 'Loading…' : 'No meetings about this project in the next 3 weeks.'}</p>}
      <h3 className="pt-pm-h">Past meetings</h3>
      {past.length ? <div className="pt-pm-rows">{past.map(card)}</div>
        : <p className="pt-pm-quiet">{loading ? 'Loading…' : 'No past meetings found for this project.'}</p>}
    </div>
  );
}
