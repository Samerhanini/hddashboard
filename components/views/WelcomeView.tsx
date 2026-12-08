'use client';

import { useMemo } from 'react';
import { useMySanadTasks, useMyTasks, useProjects } from '@/lib/hooks';
import { SANAD_DOT, ZOHO_DOT, sanadHubCode, sanadInProject } from '@/lib/rules';
import { useDashboard } from '../DashboardContext';

/** One task line on a Home card: a Zoho task, or a Sanad (Chat / meeting) action item. */
interface Item { id: string; sanad: boolean; task: string; status: string; due: string | null; source: string }
interface Group { key: string; project_id: string | null; project_name: string; items: Item[] }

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

export default function WelcomeView({
  userName,
  onOpenProject,
  onOpenTask,
}: {
  userName: string;
  onOpenProject: (projectId: string) => void;
  /** A Zoho task: open its project on Schedule with the task shown. */
  onOpenTask: (projectId: string, taskId: string) => void;
}) {
  // Preview as a level has no single person, so there is no task list to show.
  const { preview } = useDashboard();
  const levelPreview = preview?.kind === 'role';
  const tasks = useMyTasks(!levelPreview);
  const sanad = useMySanadTasks(!levelPreview);

  const today = nyDate(new Date());

  const projects = useProjects(!levelPreview && sanad.status === 'ok' && sanad.data.length > 0);

  // One card per project, holding both the Zoho tasks and the Sanad tasks
  // (Chat and meeting action items, read-only), Sanad first. A Sanad task joins
  // the Zoho project with the same building and department (sanadInProject),
  // preferring a project already on screen, then a "-Main" one. A Sanad task
  // with no matching project gets a card of its own (its Sanad project name).
  const groups = useMemo(() => {
    const out: Group[] = [];
    for (const t of tasks.data) {
      let g = out.find((x) => x.key === t.project_id);
      if (!g) {
        g = { key: t.project_id, project_id: t.project_id, project_name: t.project_name, items: [] };
        out.push(g);
      }
      g.items.push({ id: 'z' + t.id, sanad: false, task: t.task, status: t.status, due: t.due, source: '' });
    }
    const all = projects.status === 'ok' ? projects.data : [];
    const sanadItems: Item[] = [];
    const sanadGroups: Group[] = [];
    for (const t of sanad.data) {
      const item: Item = { id: 's' + t.id, sanad: true, task: t.task, status: t.status, due: t.due ? t.due + 'T12:00:00' : null, source: t.source };
      sanadItems.push(item);
      const cands = t.bldg ? all.filter((p) => sanadInProject(t, p)) : [];
      const pick =
        cands.find((p) => out.some((g) => g.project_id === p.id)) ||
        cands.find((p) => /-main$/i.test(p.name)) ||
        cands.sort((a, b) => a.name.localeCompare(b.name))[0];
      if (pick) {
        let g = out.find((x) => x.project_id === pick.id) || sanadGroups.find((x) => x.project_id === pick.id);
        if (!g) {
          g = { key: pick.id, project_id: pick.id, project_name: pick.name, items: [] };
          sanadGroups.push(g);
        }
        g.items.push(item);
      } else {
        const key = 'sanad:' + t.hub + '|' + t.project;
        let g = sanadGroups.find((x) => x.key === key);
        if (!g) {
          g = { key, project_id: null, project_name: t.project || `${sanadHubCode(t.hub)} (no project)`, items: [] };
          sanadGroups.push(g);
        }
        g.items.push(item);
      }
    }
    const all2 = [...out, ...sanadGroups];
    for (const g of all2) g.items.sort((a, b) => Number(b.sanad) - Number(a.sanad));
    return { groups: all2, count: tasks.data.length + sanadItems.length, items: [...tasks.data.map((t) => ({ status: t.status, due: t.due })), ...sanadItems] };
  }, [tasks.data, sanad.data, projects.status, projects.data]);

  const inProgress = groups.items.filter((t) => t.status.toLowerCase() === 'in progress').length;
  const dueToday = groups.items.filter((t) => t.due && nyDate(t.due) === today).length;
  const anyTasks = groups.count > 0;

  return (
    <div className="pt-welcome">
      <div className="pt-welcome-stats">
        <div className="pt-card">
          <div className="pt-tile-value">{tasks.status === 'ok' ? groups.count : '—'}</div>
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
        {sanad.status === 'error' && <p className="pt-empty">Couldn&rsquo;t load your Chat action items.</p>}
        {tasks.status === 'ok' && !anyTasks && (
          <p className="pt-empty">
            {tasks.source === 'sample'
              ? 'Zoho isn’t connected, so there are no live tasks to show.'
              : 'No open tasks assigned to you.'}
          </p>
        )}
        {anyTasks && (
          <p className="pt-dot-key">
            <span className="pt-task-dot" style={{ background: SANAD_DOT }} />Chat &amp; meeting action items <span className="pt-task-dot" style={{ background: ZOHO_DOT }} />Zoho tasks
          </p>
        )}
        <div className="pt-task-cards">
          {groups.groups.map((g) => (
            <article key={g.key} className="pt-task-card">
              <div className="pt-task-card-head">
                {g.project_id ? (
                  <button
                    type="button"
                    className="pt-task-card-title"
                    onClick={() => onOpenProject(g.project_id as string)}
                    title={`Open ${g.project_name}`}
                  >
                    {g.project_name}
                  </button>
                ) : (
                  <span className="pt-task-card-title" style={{ cursor: 'default' }}>{g.project_name}</span>
                )}
                <span className="pt-task-card-count" title={`${g.items.length} open tasks`}>
                  {g.items.length}
                </span>
              </div>
              <div className="pt-task-card-list">
                {g.items.map((t) => {
                  const body = (
                    <>
                      <span className="pt-task-dot" style={{ background: t.sanad ? SANAD_DOT : ZOHO_DOT }} title={t.status} />
                      <span className="pt-welcome-name">{t.task}</span>
                      <span className={'pt-welcome-due' + (t.due && nyDate(t.due) === today ? ' pt-welcome-due-today' : '')}>
                        {t.status.toLowerCase() === 'in progress' && !t.due ? 'In progress' : t.sanad && !t.due ? 'No due date' : fmtDue(t.due, today)}
                      </span>
                    </>
                  );
                  return g.project_id ? (
                    <button
                      key={t.id}
                      type="button"
                      className="pt-welcome-row pt-welcome-link"
                      onClick={() => (t.sanad ? onOpenProject(g.project_id as string) : onOpenTask(g.project_id as string, t.id.slice(1)))}
                      title={t.sanad ? `${t.source} · mark done in Chat with /mytasks` : `Show in ${g.project_name} schedule`}
                    >
                      {body}
                    </button>
                  ) : (
                    <div key={t.id} className="pt-welcome-row" title={`${t.source} · mark done in Chat with /mytasks`}>
                      {body}
                    </div>
                  );
                })}
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
