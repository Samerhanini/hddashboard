'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEPTS, VIEWS, ADMIN_EMAIL, type AccessRule, type Dept, type ProjectRow, type View } from '@/lib/types';
import { bldgOf, portfolioMatches, deptProjects, firstProject, projectVisible } from '@/lib/rules';
import { useDataset } from '@/lib/useDataset';
import { DashboardContext, type DashboardState } from './DashboardContext';
import DeptTabs from './DeptTabs';
import ProjectBrowser from './ProjectBrowser';
import ThemeToggle from './ThemeToggle';
import ViewNav from './ViewNav';
import ViewSections from './ViewSections';
import SettingsView from './views/SettingsView';
import FormsView from './views/FormsView';

// Per-browser settings, same keys as the original so the behaviour matches.
const HIDDEN_KEY = 'pt-hidden-projects';
const VIEW_KEY = 'pt-project-view';
const NAV_KEY = 'pt-nav-open';

function readNavOpen(): boolean {
  try { return localStorage.getItem(NAV_KEY) !== '0'; } catch { return true; }
}

function readHidden(): Set<string> {
  try { return new Set((JSON.parse(localStorage.getItem(HIDDEN_KEY) || '[]') as unknown[]).map(String)); } catch { return new Set(); }
}
function readView(): View {
  try { const v = localStorage.getItem(VIEW_KEY); if (v && (VIEWS as string[]).includes(v)) return v as View; } catch { /* storage blocked */ }
  return 'schedule';
}
function deptFromHash(): Dept | null {
  const h = String(location.hash || '').replace('#', '').toUpperCase();
  return (DEPTS as string[]).includes(h) ? (h as Dept) : null;
}

export default function Dashboard({ userbar, userEmail }: { userbar?: ReactNode; userEmail: string }) {
  const projects = useDataset<ProjectRow>('/api/projects');
  const [dept, setDept] = useState<Dept>('HD');
  const [view, setView] = useState<View>('schedule');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [hidden, setHiddenSet] = useState<Set<string>>(() => new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [portfolio, setPortfolio] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(true);
  const [page, setPage] = useState<'main' | 'settings' | 'forms'>('main');

  // Browser-only state is read after mount so the server render and first client render agree.
  useEffect(() => {
    setHiddenSet(readHidden());
    setNavOpen(readNavOpen());
    // The local "completed" marking was removed (Nov 27, 2026): status is set in Zoho now.
    try { localStorage.removeItem('pt-completed-projects'); } catch { /* storage blocked */ }
    setView(readView());
    const h = deptFromHash();
    if (h) setDept(h);
    const onHash = () => { const d = deptFromHash(); if (d) { setDept(d); setProjectId(null); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Access rules (Settings page): the signed-in user's own rule filters what they
  // see. No rule means everything (fail open); Samer always sees everything.
  const access = useDataset<AccessRule>('/api/access');
  const isAdmin = (userEmail || '').toLowerCase() === ADMIN_EMAIL;
  const myRule = useMemo(
    () => access.data.find((r) => r.email.toLowerCase() === (userEmail || '').toLowerCase()) || null,
    [access.data, userEmail],
  );
  const rows = useMemo(
    () => (isAdmin ? projects.data : projects.data.filter((p) => projectVisible(p, myRule))),
    [projects.data, myRule, isAdmin],
  );

  // ptKeepProjectInDept: keep the selected project inside the current department (and portfolio filter).
  useEffect(() => {
    if (projects.status !== 'ok') return;
    const list = deptProjects(rows, dept, hidden, 'all').filter((p) => portfolioMatches(p, portfolio));
    if (!list.length) { if (projectId !== null) setProjectId(null); return; }
    if (!projectId || !list.some((p) => p.id === projectId)) {
      const first = list.find((p) => !hidden.has(p.id)) || list[0];
      setProjectId(first.id);
    }
  }, [projects.status, rows, dept, hidden, projectId, portfolio]);

  const project = useMemo(() => rows.find((p) => p.id === projectId) || null, [rows, projectId]);

  const selectDept = useCallback((d: Dept) => {
    setDept(d);
    setProjectId(firstProject(rows, d, hidden));
    setShowHidden(false);
    history.replaceState(null, '', '#' + d);
    window.scrollTo({ top: 0 });
  }, [rows, hidden]);

  const selectProject = useCallback((id: string) => {
    setProjectId(id);
  }, []);

  const selectView = useCallback((v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ }
  }, []);

  const toggleNav = useCallback(() => {
    const next = !navOpen;
    setNavOpen(next);
    try { localStorage.setItem(NAV_KEY, next ? '1' : '0'); } catch { /* storage blocked */ }
  }, [navOpen]);

  // ptSetHidden: hiding the selected project moves the selection to the first visible one.
  const setHidden = useCallback((id: string, hide: boolean) => {
    const nextHidden = new Set(hidden);
    if (hide) nextHidden.add(id); else nextHidden.delete(id);
    setHiddenSet(nextHidden);
    try { localStorage.setItem(HIDDEN_KEY, JSON.stringify([...nextHidden])); } catch { /* storage blocked */ }
    if (hide && id === projectId) {
      const vis = deptProjects(rows, dept, nextHidden, 'visible').filter((p) => portfolioMatches(p, portfolio));
      if (vis.length) setProjectId(vis[0].id);
    }
  }, [rows, dept, projectId, hidden, portfolio]);

  const state: DashboardState = {
    dept, view, projectId, project, projects: { ...projects, data: rows }, hidden, showHidden, portfolio,
    bldg: project ? bldgOf(project.name) : null,
    selectDept, selectProject, selectView, setHidden, setPortfolio,
    toggleShowHidden: () => { setShowHidden((s) => !s); },
  };

  return (
    <DashboardContext.Provider value={state}>
      <div className="pt-wrap">
        {navOpen && (
          <aside className="pt-sidebar">
            <div className="pt-quick-links">
              <button type="button" className={'pt-square pt-square-home' + (page === 'main' ? ' pt-square-on' : '')} aria-label="Dashboard" title="Dashboard" onClick={() => setPage('main')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M9 22V12h6v10" /></svg>
              </button>
              {isAdmin && (
                <button type="button" className={'pt-square pt-square-settings' + (page === 'settings' ? ' pt-square-on' : '')} aria-label="Settings" title="Settings" onClick={() => setPage(page === 'settings' ? 'main' : 'settings')}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55h.01a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.55 1Z" /></svg>
                </button>
              )}
              <button type="button" className={'pt-square pt-square-forms' + (page === 'forms' ? ' pt-square-on' : '')} aria-label="Forms" title="Forms" onClick={() => setPage(page === 'forms' ? 'main' : 'forms')}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></svg>
              </button>
            </div>
            {userbar}
            <DeptTabs />
            <ProjectBrowser />
          </aside>
        )}
        <div className="pt-main">
          {page === 'main' ? (
            <>
              <div className="pt-topbar">
                <button type="button" className="pt-nav-toggle" aria-label={navOpen ? 'Hide menu' : 'Show menu'} aria-expanded={navOpen} onClick={toggleNav}>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
                </button>
                <ViewNav />
                <ThemeToggle />
              </div>
              {projects.source === 'sample' && (
                <p className="pt-notice">Showing sample data. Live Zoho projects appear once the Zoho credentials are set.</p>
              )}
              <ViewSections />
            </>
          ) : page === 'settings' ? (
            <SettingsView onBack={() => setPage('main')} />
          ) : (
            <FormsView onBack={() => setPage('main')} />
          )}
        </div>
      </div>
    </DashboardContext.Provider>
  );
}
