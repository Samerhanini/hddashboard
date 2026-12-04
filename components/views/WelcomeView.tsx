'use client';

import { useMemo } from 'react';
import { useMyTasks, useTodaySchedule } from '@/lib/hooks';
import type { MyTaskRow } from '@/lib/types';

// Welcome screen (the home button): "Welcome to Hanini Group", the signed-in
// user's open Zoho tasks across all their projects, and today's schedule from
// their own Google Calendar. Clicking a task opens that project.

const TZ = 'America/New_York';

const nyDate = (d: Date | string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    new Date(d),
  );

const fmtTime = (iso: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

function fmtDue(iso: string | null, today: string): string {
  if (!iso) return 'No due date';
  const d = new Date(iso);
  if (nyDate(d) === today) return `Today ${fmtTime(iso)}`;
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    month: 'short',
    day: 'numeric',
    ...(thisYear ? {} : { year: 'numeric' }),
  }).format(d);
}

function dotColor(status: string): string {
  if (status === 'Open') return '#1e9e50';
  if (status === 'In Progress') return '#eab308';
  if (status === 'In Review') return '#d93025';
  return '#9aa0a6';
}

export default function WelcomeView({
  userName,
  onOpenProject,
}: {
  userName: string;
  onOpenProject: (projectId: string) => void;
}) {
  const tasks = useMyTasks();
  const schedule = useTodaySchedule();

  const today = nyDate(new Date());
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date()),
  );
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = userName.trim().split(/\s+/)[0] || 'there';
  const dateLine = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  }).format(new Date());

  const groups = useMemo(() => {
    const out: { project_id: string; project_name: string; tasks: MyTaskRow[] }[] = [];
    for (const t of tasks.data) {
      let g = out.find((x) => x.project_id === t.project_id);
      if (!g) {
        g = { project_id: t.project_id, project_name: t.project_name, tasks: [] };
        out.push(g);
      }
      g.tasks.push(t);
    }
    return out;
  }, [tasks.data]);

  const inProgress = tasks.data.filter((t) => t.status === 'In Progress').length;
  const dueToday = tasks.data.filter((t) => t.due && nyDate(t.due) === today).length;

  return (
    <div className="pt-welcome">
      <h1 className="pt-welcome-title">Welcome to Hanini Group</h1>
      <p className="pt-welcome-sub">
        {greeting}, {firstName} &middot; {dateLine}
      </p>
      <div className="pt-welcome-stats">
        <div className="pt-card">
          <div className="pt-tile-value">{tasks.status === 'ok' ? tasks.data.length : '—'}</div>
          <div className="pt-tile-label">open tasks assigned to you</div>
        </div>
        <div className="pt-card">
          <div className="pt-tile-value">{tasks.status === 'ok' ? inProgress : '—'}</div>
          <div className="pt-tile-label">in progress</div>
        </div>
        <div className="pt-card">
          <div className="pt-tile-value">{tasks.status === 'ok' ? dueToday : '—'}</div>
          <div className="pt-tile-label">due today</div>
        </div>
        <div className="pt-card">
          <div className="pt-tile-value">{schedule.status === 'ok' ? schedule.data.length : '—'}</div>
          <div className="pt-tile-label">events on your calendar today</div>
        </div>
      </div>
      <div className="pt-welcome-grid">
        <section>
          <h2 className="pt-h2">Your tasks</h2>
          {tasks.status === 'loading' && <p className="pt-empty">Loading your tasks…</p>}
          {tasks.status === 'error' && <p className="pt-empty">Couldn&rsquo;t load your tasks.</p>}
          {tasks.status === 'ok' && tasks.data.length === 0 && (
            <p className="pt-empty">
              {tasks.source === 'sample'
                ? 'Zoho isn’t connected, so there are no live tasks to show.'
                : 'No open tasks assigned to you.'}
            </p>
          )}
          {groups.map((g) => (
            <div key={g.project_id}>
              <div className="pt-welcome-group">
                {g.project_name} <span>&middot; {g.tasks.length}</span>
              </div>
              {g.tasks.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="pt-welcome-row pt-welcome-link"
                  onClick={() => onOpenProject(t.project_id)}
                  title={`Open ${g.project_name}`}
                >
                  <span className="pt-task-dot" style={{ background: dotColor(t.status) }} title={t.status} />
                  <span className="pt-welcome-name">{t.task}</span>
                  <span
                    className={
                      'pt-welcome-due' + (t.due && nyDate(t.due) === today ? ' pt-welcome-due-today' : '')
                    }
                  >
                    {t.status === 'In Progress' && !t.due ? 'In progress' : fmtDue(t.due, today)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </section>
        <section>
          <h2 className="pt-h2">Today&rsquo;s schedule</h2>
          {schedule.status === 'loading' && <p className="pt-empty">Loading today&rsquo;s schedule…</p>}
          {schedule.status === 'error' && <p className="pt-empty">Couldn&rsquo;t load your calendar.</p>}
          {schedule.status === 'ok' && schedule.source === 'unavailable' && (
            <p className="pt-empty">
              Your calendar isn&rsquo;t connected yet — sign out and sign back in once to connect it.
            </p>
          )}
          {schedule.status === 'ok' && schedule.source !== 'unavailable' && schedule.data.length === 0 && (
            <p className="pt-empty">Nothing on your calendar today.</p>
          )}
          {schedule.data.map((e) => (
            <div key={e.id} className="pt-welcome-row">
              <span className="pt-welcome-time">
                {e.allDay ? 'All day' : `${fmtTime(e.start)} – ${fmtTime(e.end)}`}
              </span>
              <span className="pt-welcome-name">
                {e.summary}
                {e.location ? <span className="pt-welcome-loc"> · {e.location}</span> : null}
              </span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
