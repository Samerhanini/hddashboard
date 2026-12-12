'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSWRConfig } from 'swr';
import { ACCESS_LEVELS, canEditRole, canManageAccessRole, DEPTS, featureAllowed, OP_HIDDEN_VIEWS, VIEWS, ADMIN_EMAIL, type AccessLevel, type AccessRule, type Feature, type PreviewAs, type FeatureRule, type Dept, type LegalDocId, type Page, type ProjectRow, type SkView, type View } from '@/lib/types';
import { bldgOf, PORTFOLIO_BUTTONS, portfolioMatches, deptFamilyProjects, primaryDept, projectVisible, rowDept, sectionForDept, canSeeProperties as canSeePropertiesRule, SK_PORTFOLIO_BUTTONS, TIER1_SECTIONS, type SectionKey } from '@/lib/rules';
import { useDataset } from '@/lib/useDataset';
import { tier1Of } from '@/lib/departments';
import { DashboardContext, type DashboardState } from './DashboardContext';
import ProjectBrowser from './ProjectBrowser';
import PropertyBrowser from './PropertyBrowser';
import TierNav from './TierNav';
import ThemeToggle from './ThemeToggle';
import ViewNav from './ViewNav';
import ViewSections from './ViewSections';
import ProjectsWelcome from './views/ProjectsWelcome';
import SettingsView from './views/SettingsView';
import FormsView from './views/FormsView';
import WelcomeView from './views/WelcomeView';
import SanadView from './views/SanadView';
import TimesheetsView from './views/TimesheetsView';
import DeptMeetingsView from './views/DeptMeetingsView';
import PropertiesView from './views/PropertiesView';
import SkPnLView from './views/SkPnLView';
import SkLeasingView from './views/SkLeasingView';
import SkWorkOrdersView from './views/SkWorkOrdersView';
import SkViewNav from './SkViewNav';
import PeopleView from './views/PeopleView';
import ComplianceView from './views/ComplianceView';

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

export default function Dashboard({ userbar, userEmail, userName }: { userbar?: ReactNode; userEmail: string; userName: string }) {
  const projects = useDataset<ProjectRow>('/api/projects');
  const [dept, setDept] = useState<Dept>('HD');
  // The Tier 1 section (access tier) the sidebar is showing. The department is
  // the section's primary department; Dev shows HD + HDO, Design shows
  // BS + BSO (see deptFamily in lib/rules.ts). Home and Asset have no department.
  const [section, setSection] = useState<SectionKey>('home');
  const [view, setView] = useState<View>('schedule');
  // The SK view on the Properties page: Overview, P&L, Leasing, Work Orders.
  const [skView, setSkView] = useState<SkView>('overview');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [hidden, setHiddenSet] = useState<Set<string>>(() => new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [portfolio, setPortfolio] = useState<string | null>(null);
  const [selectedProperty, setSelectedProperty] = useState<string | null>(null);
  const [navOpen, setNavOpen] = useState(true);
  const [page, setPage] = useState<Page>('home');
  // Where Documents/Settings return to (home, properties, main or people).
  const [prevPage, setPrevPage] = useState<'home' | 'properties' | 'main' | 'people' | 'compliance' | 'sanad' | 'timesheets' | 'meetings'>('main');
  const openAux = useCallback((p: 'documents' | 'settings') => {
    setPrevPage((cur) => (page === 'documents' || page === 'settings' ? cur : page));
    setPage(p);
  }, [page]);
  const closeAux = useCallback(() => setPage(prevPage), [prevPage]);
  const toggleAux = useCallback((p: 'documents' | 'settings') => {
    if (page === p) setPage(prevPage);
    else openAux(p);
  }, [page, prevPage, openAux]);

  // Browser-only state is read after mount so the server render and first client render agree.
  useEffect(() => {
    setHiddenSet(readHidden());
    setNavOpen(readNavOpen());
    // The local "completed" marking was removed (Nov 27, 2026): status is set in Zoho now.
    try { localStorage.removeItem('pt-completed-projects'); } catch { /* storage blocked */ }
    setView(readView());
    // Starting the page always lands on Home + All (Dec 6, 2026): a stale
    // #HD-style hash from a previous session must not pull the sidebar back
    // into a department. The hash is cleared so a reload stays on Home too.
    setSection('home');
    setPortfolio(null);
    setPage('home');
    if (window.location.hash) history.replaceState(null, '', window.location.pathname + window.location.search);
    const onHash = () => { const d = deptFromHash(); if (d) { setDept(d); setSection(sectionForDept(d)); setProjectId(null); } };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Access rules (Settings page): the signed-in user's own rule filters what they
  // see. No rule means everything (fail open); Samer always sees everything.
  const access = useDataset<AccessRule>('/api/access');
  const realIsAdmin = (userEmail || '').toLowerCase() === ADMIN_EMAIL;
  const realRule = useMemo(
    () => access.data.find((r) => r.email.toLowerCase() === (userEmail || '').toLowerCase()) || null,
    [access.data, userEmail],
  );
  // Access level (Dec 5, 2026): Samer is Super Admin by email; anyone else by
  // their Access row. No row means the old fail-open behaviour (sees
  // everything, can edit) until Samer gives them a level.
  const realRole: AccessLevel | null = realIsAdmin ? 'super-admin' : (realRule ? realRule.role : null);
  const realCanManage = canManageAccessRole(realRole);

  // Preview as (Dec 7, 2026): a Super Admin or Admin can view the dashboard as
  // one person on the access list, or as an access level, from Settings. It is
  // client-side only, built from the access and feature rules the server
  // already sends to admins (non-admins only ever receive their own row and no
  // People lists, so they have nothing to preview with). Preview is view-only:
  // canEdit is off, Settings is hidden, and writes are refused. Person
  // previews also send their email on reads (see the fetch wrapper below) so
  // the server answers as them where the answer depends on who asks.
  const [preview, setPreview] = useState<PreviewAs | null>(null);
  const { mutate: mutateAll } = useSWRConfig();
  const previewOn = realCanManage ? preview : null;
  const myEmail = previewOn ? (previewOn.kind === 'person' ? previewOn.email : '') : userEmail;
  const isAdmin = previewOn ? (previewOn.kind === 'person' && previewOn.email.toLowerCase() === ADMIN_EMAIL) : realIsAdmin;
  const myRule: AccessRule | null = useMemo(() => {
    if (!previewOn) return realRule;
    if (previewOn.kind === 'person') return access.data.find((r) => r.email.toLowerCase() === previewOn.email.toLowerCase()) || null;
    // A level on its own has no departments, so a level preview opens every
    // department and project and shows that level's features and limits.
    return { id: 'preview', email: '', name: '', departments: 'All', projects: 'All', role: previewOn.role };
  }, [previewOn, realRule, access.data]);
  const myRole: AccessLevel | null = isAdmin ? 'super-admin' : (myRule ? myRule.role : null);
  const canEdit = previewOn ? false : canEditRole(myRole);
  const canManageAccess = previewOn ? false : realCanManage;
  // SK (Properties page) access (Dec 5, 2026): no rule, Super Admin / Admin,
  // or an SK tick on the Settings page. Samer is Super Admin, so always true for him.
  const canSeeProperties = isAdmin || canSeePropertiesRule(myRule);
  // Feature rollout (Dec 7, 2026): the Features tab switches each project view
  // on for everyone, selected people, or admins only. The server works out
  // `allowed` per feature. Until it answers (or if it fails) every feature
  // shows, matching the fail-open access model; the API routes enforce it too.
  // In a preview it's worked out here from the rules (admins get People lists).
  const featureRules = useDataset<FeatureRule>('/api/features');
  const hasFeature = useCallback((f: Feature) => {
    // Sanad is off until the rules say otherwise (admins-only by default).
    if (featureRules.status !== 'ok') return f !== 'sanad' && f !== 'timesheets' && f !== 'dept-meetings';
    const r = featureRules.data.find((x) => x.feature === f);
    if (!r) return true;
    return previewOn ? featureAllowed(r.access, r.people, myEmail, myRole) : r.allowed;
  }, [featureRules.status, featureRules.data, previewOn, myEmail, myRole]);
  const rows = useMemo(
    () => (isAdmin ? projects.data : projects.data.filter((p) => projectVisible(p, myRule))),
    [projects.data, myRule, isAdmin],
  );

  // ptKeepProjectInDept: a selected project that falls outside the current
  // section's department family (or portfolio filter) is cleared. Since Dec 8,
  // 2026 nothing is picked automatically: with no project chosen the Projects
  // page shows its welcome page (ProjectsWelcome) until a tile is clicked.
  useEffect(() => {
    if (projects.status !== 'ok' || !projectId) return;
    const list = deptFamilyProjects(rows, dept, hidden, 'all').filter((p) => portfolioMatches(p, portfolio));
    if (!list.some((p) => p.id === projectId)) setProjectId(null);
  }, [projects.status, rows, dept, hidden, projectId, portfolio]);

  // A portfolio picked in one context is meaningless in the other: AX (Axria)
  // would filter every property out on the Properties page, and 3D would filter
  // every project out on the Projects page. Clear it on switching contexts.
  useEffect(() => {
    if (!portfolio) return;
    const sk = section === 'asset' || page === 'properties';
    const valid = sk
      ? SK_PORTFOLIO_BUTTONS.some((b) => b.key === portfolio)
      : PORTFOLIO_BUTTONS.some((b) => b.key === portfolio);
    if (!valid) setPortfolio(null);
  }, [section, page, portfolio]);

  // OP projects have no People / Agenda / Schedule / Proforma views (Dec 5, 2026):
  // if the current view is one of those (e.g. restored from storage), fall back to Finance.
  useEffect(() => {
    if (dept === 'OP' && OP_HIDDEN_VIEWS.includes(view)) selectView('finance');
  }, [dept, view]);

  // Feature rollout: if the current view isn't switched on for this person
  // (e.g. restored from storage), move to the first bar view they do have.
  useEffect(() => {
    if (featureRules.status !== 'ok' || hasFeature(view)) return;
    const order: View[] = ['overview', 'agenda', 'schedule', 'finance', 'proforma', 'legal', 'media'];
    const next = order.find((v) => hasFeature(v) && !(dept === 'OP' && OP_HIDDEN_VIEWS.includes(v)));
    if (next) selectView(next);
  }, [featureRules.status, hasFeature, view, dept]);

  const project = useMemo(() => rows.find((p) => p.id === projectId) || null, [rows, projectId]);

  // Tier 1 squares this person may open (Dec 10, 2026): only the departments
  // they have access to show in the sidebar, with no blank tiles. Home always;
  // SK with Properties access; a project department when it is ticked for them
  // on Settings > People (not for Interns, whose ticks open nothing) or when
  // one of the projects they can see belongs to it. No access row, "All", or
  // Admin and up = every department, as before.
  const canSeeSection = useCallback((key: SectionKey): boolean => {
    if (key === 'home') return true;
    if (key === 'asset') return canSeeProperties;
    if (isAdmin || !myRule || myRule.role === 'super-admin' || myRule.role === 'admin') return true;
    const split = (v: string) => String(v || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
    const depts = split(myRule.departments);
    if (depts.includes('ALL') || split(myRule.projects).includes('ALL')) return true;
    const sec = TIER1_SECTIONS.find((s) => s.key === key);
    if (!sec || !sec.depts.length) return false;
    if (myRule.role !== 'intern' && depts.some((d) => tier1Of(d) === sec.label)) return true;
    return deptFamilyProjects(rows, sec.depts[0], hidden, 'all').length > 0;
  }, [canSeeProperties, isAdmin, myRule, rows, hidden]);

  // Tier 1: picking a section filters the projects to that section's
  // departments. Home is the welcome screen; Asset has no Zoho department —
  // it shows the AppFolio properties page.
  const selectSection = useCallback((key: SectionKey) => {
    // No SK tick means no Properties page — ignore the tap.
    if (key === 'asset' && !canSeeProperties) return;
    if (!canSeeSection(key)) return;
    setSection(key);
    if (key === 'home') { setPage('home'); return; }
    if (key === 'asset') { setPage('properties'); return; }
    const primary = TIER1_SECTIONS.find((s) => s.key === key)!.depts[0];
    setDept(primary);
    setProjectId(null);
    setShowHidden(false);
    history.replaceState(null, '', '#' + primary);
    window.scrollTo({ top: 0 });
    // The Tier 3 Meetings page is a department dashboard: switching department keeps it open.
    setPage((p) => (p === 'meetings' ? 'meetings' : 'main'));
  }, [canSeeProperties, canSeeSection]);

  // A section that isn't theirs (e.g. restored from a link) falls back to Home.
  useEffect(() => {
    if (access.status !== 'ok' || projects.status !== 'ok') return;
    if (!canSeeSection(section)) { setSection('home'); setPage('home'); }
  }, [access.status, projects.status, canSeeSection, section]);

  // Opening a project (e.g. from a task card on Home) also moves the sidebar
  // to that project's Tier 1 section, so the selection is never yanked away.
  const selectProject = useCallback((id: string) => {
    const row = rows.find((p) => p.id === id);
    const d = row ? rowDept(row) : null;
    if (d) { setDept(primaryDept(d)); setSection(sectionForDept(d)); }
    setProjectId(id);
    setPage('main');
  }, [rows]);

  // Picking a property in the sidebar T4 list filters the Properties page to it.
  const selectProperty = useCallback((name: string | null) => setSelectedProperty(name), []);

  // Tier 3 Projects: the Properties page when in Asset, else the Projects workspace.
  // From Home it also moves the sidebar into Dev (the default department).
  // Since Dec 8, 2026 it opens the Projects welcome page (no project picked)
  // instead of jumping into the first project.
  const goProjects = useCallback(() => {
    if (section === 'asset') setPage('properties');
    else {
      if (section === 'home') {
        // The first department this person can open (HD for most people).
        const first = TIER1_SECTIONS.find((s) => s.depts.length > 0 && canSeeSection(s.key));
        if (first) { setSection(first.key); setDept(first.depts[0]); }
      }
      setProjectId(null);
      setPage('main');
    }
  }, [section, canSeeSection]);
  const goHome = useCallback(() => setPage('home'), []);
  const goPeople = useCallback(() => setPage('people'), []);
  const goCompliance = useCallback(() => { if (canManageAccess) setPage('compliance'); }, [canManageAccess]);
  const goSanad = useCallback(() => setPage('sanad'), []);
  const goTimesheets = useCallback(() => setPage('timesheets'), []);
  // Tier 3 Meetings (Dec 9, 2026): the department dashboard. From Home or SK it opens on Development.
  const goMeetings = useCallback(() => {
    if (section === 'home' || section === 'asset') { setSection('dev'); setDept('HD'); }
    setPage('meetings');
  }, [section]);
  const goDocuments = useCallback(() => toggleAux('documents'), [toggleAux]);
  const goSettings = useCallback(() => toggleAux('settings'), [toggleAux]);

  // Legal document requested by the project Legal tab (Dec 5, 2026): the
  // master Legal page opens this document's form and clears the request.
  const [legalDocRequest, setLegalDocRequest] = useState<LegalDocId | null>(null);
  const openLegalDoc = useCallback((d: LegalDocId) => {
    setLegalDocRequest(d);
    openAux('documents');
  }, [openAux]);

  // Preview is view only: while it's on, any write to our own API (anything
  // but GET) is refused in the browser before it leaves, so nothing is saved
  // as the admin while they look around as someone else (Agenda notes, People
  // edits, Proforma scenario switches, Save to Drive, Settings).
  useEffect(() => {
    if (!previewOn) return;
    const orig = window.fetch;
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const ours = url.startsWith('/api/') || url.startsWith(window.location.origin + '/api/');
      if (ours && method !== 'GET' && method !== 'HEAD') {
        return Promise.resolve(new Response(JSON.stringify({ error: 'preview', message: 'Preview is view only. Exit preview to make changes.' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
      }
      if (!ours) return orig(input, init);
      // Reads during a person preview carry their email, so the server
      // answers as them (Home tasks, feature checks) after checking we're an
      // admin. Never from the browser cache: the same URL answers differently.
      const h = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
      if (previewOn.kind === 'person') h.set('x-preview-as', previewOn.email);
      return orig(input, { ...init, headers: h, cache: 'no-store' });
    };
    // Everything on screen was loaded as the admin: reload it for the preview.
    void mutateAll(() => true);
    return () => {
      window.fetch = orig;
      void mutateAll(() => true);
    };
  }, [previewOn, mutateAll]);

  // Preview as: start from Settings (lands on Home as that person), Exit
  // returns to Settings.
  const startPreview = useCallback((p: PreviewAs) => {
    setPreview(p);
    setSection('home');
    setPortfolio(null);
    setPage('home');
  }, []);
  const exitPreview = useCallback(() => {
    setPreview(null);
    setPage('settings');
  }, []);
  const previewLabel = previewOn
    ? previewOn.kind === 'person'
      ? `${previewOn.name || previewOn.email}${myRule ? ` (${ACCESS_LEVELS.find((l) => l.value === myRule.role)?.label || ''})` : ' (no access row: sees everything)'}`
      : `any ${ACCESS_LEVELS.find((l) => l.value === previewOn.role)?.label || previewOn.role}`
    : '';

  const selectView = useCallback((v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ }
  }, []);

  const selectSkView = useCallback((v: SkView) => setSkView(v), []);

  // Clicking a Zoho task on Home (Dec 8, 2026): open its project on Schedule
  // with the task's phase expanded and the task highlighted. Without the
  // Schedule feature it just opens the project.
  const [taskFocus, setTaskFocus] = useState<{ projectId: string; taskId: string } | null>(null);
  const openTask = useCallback((pid: string, taskId: string) => {
    selectProject(pid);
    if (hasFeature('schedule')) {
      selectView('schedule');
      setTaskFocus({ projectId: pid, taskId });
    }
  }, [selectProject, selectView, hasFeature]);
  const clearTaskFocus = useCallback(() => setTaskFocus(null), []);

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
    if (hide && id === projectId) setProjectId(null);
  }, [projectId, hidden]);

  const state: DashboardState = {
    dept, section, view, skView, projectId, project, projects: { ...projects, data: rows }, hidden, showHidden, portfolio, selectedProperty, isAdmin, role: myRole, myEmail, canEdit, canManageAccess, canSeeProperties, canSeeSection, hasFeature, preview: previewOn, startPreview, exitPreview, page,
    bldg: project ? bldgOf(project.name) : null,
    selectSection, selectProject, selectProperty, selectView, selectSkView, setHidden, setPortfolio,
    toggleShowHidden: () => { setShowHidden((s) => !s); },
    goHome, goProjects, goDocuments, goSettings, goPeople, goCompliance, goSanad, goTimesheets, goMeetings,
    legalDocRequest, requestLegalDoc: setLegalDocRequest, openLegalDoc,
    taskFocus, openTask, clearTaskFocus,
  };

  // Home greeting under the burger (Dec 6, 2026): the Good morning/afternoon/evening + date line WelcomeView used to show under the heading.
  const greetHour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false }).format(new Date()),
  );
  const greeting = greetHour < 12 ? 'Good morning' : greetHour < 17 ? 'Good afternoon' : 'Good evening';
  const greetName = userName.trim().split(/\s+/)[0] || 'there';
  const greetDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  }).format(new Date());
  // Sidebar hide/show (Dec 8, 2026): a small chevron built into the sidebar's
  // right edge replaces the 48px burger in the topbar, so it takes no space.
  // Hidden, the sidebar leaves a thin strip at the page's left edge with a
  // chevron to bring it back.
  const navHandle = (
    <button type="button" className={'pt-nav-handle' + (navOpen ? '' : ' pt-nav-handle-closed')}
      aria-label={navOpen ? 'Hide menu' : 'Show menu'} title={navOpen ? 'Hide menu' : 'Show menu'}
      aria-expanded={navOpen} onClick={toggleNav}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={navOpen ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
      </svg>
    </button>
  );

  return (
    <DashboardContext.Provider value={state}>
      <div className="pt-wrap">
        {navOpen ? (
          <div className="pt-sidebar-shell">
            <aside className="pt-sidebar">
              <TierNav />
              {page === 'main' && <ProjectBrowser />}
              {page === 'properties' && <PropertyBrowser />}
            </aside>
            {navHandle}
          </div>
        ) : navHandle}
        <div className="pt-main">
          {previewOn && (
            <div className="pt-preview-bar" role="status">
              <span>Previewing as <strong>{previewLabel}</strong>. View only: nothing can be edited or saved.</span>
              <button type="button" className="pt-print-btn" onClick={exitPreview}>Exit preview</button>
            </div>
          )}
          {(page === 'home' || (page === 'main' && project) || page === 'properties') && (
            <div className="pt-topbar">
              {page === 'home' ? (
                <div className="pt-topbar-left">
                  <div className="pt-topbar-row">
                    <ThemeToggle />
                    {userbar}
                  </div>
                  <p className="pt-topbar-greet">
                    {greeting}, {greetName} &middot; {greetDate}
                  </p>
                </div>
              ) : null}
              {page === 'main' && <ViewNav />}
              {page === 'properties' && <SkViewNav />}
              {page === 'home' && (
                <div className="pt-topbar-langs" aria-label="Welcome in English, Spanish, Portuguese, Turkish, Hindi and Arabic">
                  <span lang="en">Welcome</span>
                  <span lang="es">Bienvenido</span>
                  <span lang="pt">Bem-vindo</span>
                  <span lang="tr">Hoş geldiniz</span>
                  <span lang="hi">स्वागत है</span>
                  <span lang="ar" dir="rtl">أهلاً وسهلاً</span>
                </div>
              )}
              {page === 'home' && <img src="/hub-logo.png" alt="Hanini Hub" className="pt-hub-logo pt-hub-logo-light" width={100} height={100} />}
              {page === 'home' && <img src="/hub-logo-dark.png" alt="" aria-hidden="true" className="pt-hub-logo pt-hub-logo-dark" width={100} height={100} />}
            </div>
          )}
          {page === 'main' ? (
            <>
              {projects.source === 'sample' && (
                <p className="pt-notice">Showing sample data. Live Zoho projects appear once the Zoho credentials are set.</p>
              )}
              {project ? <ViewSections /> : <ProjectsWelcome />}
            </>
          ) : page === 'home' ? (
            <WelcomeView userName={userName} onOpenProject={selectProject} onOpenTask={openTask} />
          ) : page === 'properties' ? (
            !canSeeProperties ? (
              <>
                <h2 className="pt-h2">Properties</h2>
                <p className="pt-empty">You don&rsquo;t have access to Properties. Ask Samer to tick SK for you on the Settings page.</p>
              </>
            ) : skView === 'pnl' ? <SkPnLView /> : skView === 'leasing' ? <SkLeasingView /> : skView === 'work-orders' ? <SkWorkOrdersView /> : <PropertiesView />
          ) : page === 'people' ? (
            <PeopleView />
          ) : page === 'compliance' ? (
            canManageAccess ? <ComplianceView /> : <p className="pt-empty">Compliance is for Admins only.</p>
          ) : page === 'sanad' ? (
            hasFeature('sanad') ? <SanadView /> : <p className="pt-empty">The Meetings page isn&rsquo;t switched on for you yet.</p>
          ) : page === 'timesheets' ? (
            hasFeature('timesheets') ? <TimesheetsView /> : <p className="pt-empty">Timesheets aren&rsquo;t switched on for you yet.</p>
          ) : page === 'meetings' ? (
            hasFeature('dept-meetings') ? <DeptMeetingsView /> : <p className="pt-empty">The Agenda page isn&rsquo;t switched on for you yet.</p>
          ) : page === 'settings' ? (
            <SettingsView onBack={closeAux} />
          ) : (
            <FormsView onBack={closeAux} />
          )}
        </div>
      </div>
    </DashboardContext.Provider>
  );
}
