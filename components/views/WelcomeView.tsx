'use client';

import { useMemo } from 'react';
import { useMySanadTasks, useMyTasks } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';
import type { MyTaskRow, SanadTaskRow } from '@/lib/types';

// Welcome screen (the home button): "Welcome" and the signed-in user's open
// Zoho tasks across all their projects, one card per project. (The greeting
// line — Good evening + date — and the greeting in Spanish, Turkish, Hindi
// and Arabic both live in the topbar now.)
// Clicking a task (or a card title) opens that project.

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
  // Preview as a level has no single person, so there is no task list to show.
  const { preview } = useDashboard();
  const levelPreview = preview?.kind === 'role';
  const tasks = useMyTasks(!levelPreview);
  const sanad = useMySanadTasks(!levelPreview);

  const today = nyDate(new Date());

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

  // Sanad (Google Chat task bot) tasks, read-only: one card per Sanad project
  // (or per hub, for tasks with no project).
  const sanadGroups = useMemo(() => {
    const out: { key: string; title: string; tasks: SanadTaskRow[] }[] = [];
    for (const t of sanad.data) {
      const key = t.project ? `${t.hub}|${t.project}` : t.hub;
      let g = out.find((x) => x.key === key);
      if (!g) {
        g = { key, title: t.project ? t.project : `${t.hub} (no project)`, tasks: [] };
        out.push(g);
      }
      g.tasks.push(t);
    }
    return out;
  }, [sanad.data]);

  const inProgress = tasks.data.filter((t) => t.status === 'In Progress').length;
  const dueToday = tasks.data.filter((t) => t.due && nyDate(t.due) === today).length;

  return (
    <div className="pt-welcome">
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
      </div>
      <section>
        <h2 className="pt-h2">Your tasks</h2>
        {levelPreview && <p className="pt-empty">A level preview has no task list. Preview a person to see their tasks.</p>}
        {tasks.status === 'loading' && <p className="pt-empty">Loading your tasks…</p>}
        {tasks.status === 'error' && <p className="pt-empty">Couldn&rsquo;t load your tasks.</p>}
        {tasks.status === 'ok' && tasks.data.length === 0 && (
          <p className="pt-empty">
            {tasks.source === 'sample'
              ? 'Zoho isn’t connected, so there are no live tasks to show.'
              : 'No open tasks assigned to you.'}
          </p>
        )}
        <div className="pt-task-cards">
          {groups.map((g) => (
            <article key={g.project_id} className="pt-task-card">
              <div className="pt-task-card-head">
                <button
                  type="button"
                  className="pt-task-card-title"
                  onClick={() => onOpenProject(g.project_id)}
                  title={`Open ${g.project_name}`}
                >
                  {g.project_name}
                </button>
                <span className="pt-task-card-count" title={`${g.tasks.length} open tasks`}>
                  {g.tasks.length}
                </span>
              </div>
              <div className="pt-task-card-list">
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
            </article>
          ))}
        </div>
      </section>
      {sanad.status !== 'idle' && (
        <section>
          <h2 className="pt-h2">Your tasks in Sanad</h2>
          <p className="pt-sub">From Google Chat (/add and approved meeting notes). Read-only here: mark them done in Chat with /mytasks.</p>
          {sanad.status === 'loading' && <p className="pt-empty">Loading your Sanad tasks…</p>}
          {sanad.status === 'error' && <p className="pt-empty">Couldn&rsquo;t read Sanad&rsquo;s sheet.</p>}
          {sanad.status === 'ok' && sanad.data.length === 0 && <p className="pt-empty">No open Sanad tasks assigned to you.</p>}
          <div className="pt-task-cards">
            {sanadGroups.map((g) => (
              <article key={g.key} className="pt-task-card">
                <div className="pt-task-card-head">
                  <span className="pt-task-card-title" style={{ cursor: 'default' }} title={g.tasks[0]?.hub}>{g.title}</span>
                  <span className="pt-task-card-count" title={`${g.tasks.length} open tasks`}>{g.tasks.length}</span>
                </div>
                <div className="pt-task-card-list">
                  {g.tasks.map((t) => (
                    <div key={t.id} className="pt-welcome-row" title={t.source}>
                      <span className="pt-task-dot" style={{ background: t.status.toLowerCase() === 'in progress' ? '#eab308' : '#1e9e50' }} title={t.status} />
                      <span className="pt-welcome-name">{t.task}</span>
                      <span className={'pt-welcome-due' + (t.due && t.due === today ? ' pt-welcome-due-today' : '')}>
                        {t.due ? fmtDue(t.due + 'T12:00:00', today) : 'No due date'}
                      </span>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
