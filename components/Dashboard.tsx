'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { canEditRole, canManageAccessRole, DEPTS, OP_HIDDEN_VIEWS, VIEWS, ADMIN_EMAIL, type AccessLevel, type AccessRule, type Feature, type FeatureRule, type Dept, type LegalDocId, type Page, type ProjectRow, type SkView, type View } from '@/lib/types';
import { bldgOf, PORTFOLIO_BUTTONS, portfolioMatches, deptFamilyProjects, firstFamilyProject, primaryDept, projectVisible, rowDept, sectionForDept, canSeeProperties as canSeePropertiesRule, SK_PORTFOLIO_BUTTONS, TIER1_SECTIONS, type SectionKey } from '@/lib/rules';
import { useDataset } from '@/lib/useDataset';
import { DashboardContext, type DashboardState } from './DashboardContext';
import ProjectBrowser from './ProjectBrowser';
import PropertyBrowser from './PropertyBrowser';
import TierNav from './TierNav';
import ThemeToggle from './ThemeToggle';
import ViewNav from './ViewNav';
import ViewSections from './ViewSections';
import SettingsView from './views/SettingsView';
import FormsView from './views/FormsView';
import WelcomeView from './views/WelcomeView';
import PropertiesView from './views/PropertiesView';
import SkPnLView from './views/SkPnLView';
import SkLeasingView from './views/SkLeasingView';
import SkWorkOrdersView from './views/SkWorkOrdersView';
import SkViewNav from './SkViewNav';
import PeopleView from './views/PeopleView';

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
  const [prevPage, setPrevPage] = useState<'home' | 'properties' | 'main' | 'people'>('main');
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
  const isAdmin = (userEmail || '').toLowerCase() === ADMIN_EMAIL;
  const myRule = useMemo(
    () => access.data.find((r) => r.email.toLowerCase() === (userEmail || '').toLowerCase()) || null,
    [access.data, userEmail],
  );
  // Access level (Dec 5, 2026): Samer is Super Admin by email; anyone else by
  // their Access row. No row means the old fail-open behaviour (sees
  // everything, can edit) until Samer gives them a level.
  const myRole: AccessLevel | null = isAdmin ? 'super-admin' : (myRule ? myRule.role : null);
  const canEdit = canEditRole(myRole);
  const canManageAccess = canManageAccessRole(myRole);
  // SK (Properties page) access (Dec 5, 2026): no rule, Super Admin / Admin,
  // or an SK tick on the Settings page. Samer is Super Admin, so always true for him.
  const canSeeProperties = isAdmin || canSeePropertiesRule(myRule);
  // Feature rollout (Dec 7, 2026): the Features tab switches each project view
  // on for everyone, selected people, or admins only. The server works out
  // `allowed` per feature. Until it answers (or if it fails) every feature
  // shows, matching the fail-open access model; the API routes enforce it too.
  const featureRules = useDataset<FeatureRule>('/api/features');
  const hasFeature = useCallback((f: Feature) => {
    if (featureRules.status !== 'ok') return true;
    const r = featureRules.data.find((x) => x.feature === f);
    return r ? r.allowed : true;
  }, [featureRules.status, featureRules.data]);
  const rows = useMemo(
    () => (isAdmin ? projects.data : projects.data.filter((p) => projectVisible(p, myRule))),
    [projects.data, myRule, isAdmin],
  );

  // ptKeepProjectInDept: keep the selected project inside the current section's
  // department family (and portfolio filter).
  useEffect(() => {
    if (projects.status !== 'ok') return;
    const list = deptFamilyProjects(rows, dept, hidden, 'all').filter((p) => portfolioMatches(p, portfolio));
    if (!list.length) { if (projectId !== null) setProjectId(null); return; }
    if (!projectId || !list.some((p) => p.id === projectId)) {
      const first = list.find((p) => !hidden.has(p.id)) || list[0];
      setProjectId(first.id);
    }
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

  // Tier 1: picking a section filters the projects to that section's
  // departments. Home is the welcome screen; Asset has no Zoho department —
  // it shows the AppFolio properties page.
  const selectSection = useCallback((key: SectionKey) => {
    // No SK tick means no Properties page — ignore the tap.
    if (key === 'asset' && !canSeeProperties) return;
    setSection(key);
    if (key === 'home') { setPage('home'); return; }
    if (key === 'asset') { setPage('properties'); return; }
    const primary = TIER1_SECTIONS.find((s) => s.key === key)!.depts[0];
    setDept(primary);
    setProjectId(firstFamilyProject(rows, primary, hidden));
    setShowHidden(false);
    history.replaceState(null, '', '#' + primary);
    window.scrollTo({ top: 0 });
    setPage('main');
  }, [rows, hidden, canSeeProperties]);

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
  const goProjects = useCallback(() => {
    if (section === 'asset') setPage('properties');
    else {
      if (section === 'home') setSection('dev');
      setPage('main');
    }
  }, [section]);
  const goHome = useCallback(() => setPage('home'), []);
  const goPeople = useCallback(() => setPage('people'), []);
  const goDocuments = useCallback(() => toggleAux('documents'), [toggleAux]);
  const goSettings = useCallback(() => toggleAux('settings'), [toggleAux]);

  // Legal document requested by the project Legal tab (Dec 5, 2026): the
  // master Legal page opens this document's form and clears the request.
  const [legalDocRequest, setLegalDocRequest] = useState<LegalDocId | null>(null);
  const openLegalDoc = useCallback((d: LegalDocId) => {
    setLegalDocRequest(d);
    openAux('documents');
  }, [openAux]);

  const selectView = useCallback((v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage blocked */ }
  }, []);

  const selectSkView = useCallback((v: SkView) => setSkView(v), []);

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
      const vis = deptFamilyProjects(rows, dept, nextHidden, 'visible').filter((p) => portfolioMatches(p, portfolio));
      if (vis.length) setProjectId(vis[0].id);
    }
  }, [rows, dept, projectId, hidden, portfolio]);

  const state: DashboardState = {
    dept, section, view, skView, projectId, project, projects: { ...projects, data: rows }, hidden, showHidden, portfolio, selectedProperty, isAdmin, role: myRole, canEdit, canManageAccess, canSeeProperties, hasFeature, page,
    bldg: project ? bldgOf(project.name) : null,
    selectSection, selectProject, selectProperty, selectView, selectSkView, setHidden, setPortfolio,
    toggleShowHidden: () => { setShowHidden((s) => !s); },
    goHome, goProjects, goDocuments, goSettings, goPeople,
    legalDocRequest, requestLegalDoc: setLegalDocRequest, openLegalDoc,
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
  const navToggle = (
    <button type="button" className="pt-nav-toggle" aria-label={navOpen ? 'Hide menu' : 'Show menu'} aria-expanded={navOpen} onClick={toggleNav}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
    </button>
  );

  return (
    <DashboardContext.Provider value={state}>
      <div className="pt-wrap">
        {navOpen && (
          <aside className="pt-sidebar">
            <TierNav />
            {page === 'main' && <ProjectBrowser />}
            {page === 'properties' && <PropertyBrowser />}
          </aside>
        )}
        <div className="pt-main">
          {(page === 'main' || page === 'home' || page === 'properties' || page === 'people') && (
            <div className="pt-topbar">
              {page === 'home' ? (
                <div className="pt-topbar-left">
                  <div className="pt-topbar-row">
                    {navToggle}
                    <ThemeToggle />
                    {userbar}
                  </div>
                  <p className="pt-topbar-greet">
                    {greeting}, {greetName} &middot; {greetDate}
                  </p>
                </div>
              ) : (
                <>
                  {navToggle}
                  <ThemeToggle />
                </>
              )}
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
              <ViewSections />
            </>
          ) : page === 'home' ? (
            <WelcomeView userName={userName} onOpenProject={selectProject} />
          ) : page === 'properties' ? (
            !canSeeProperties ? (
              <>
                <h2 className="pt-h2">Properties</h2>
                <p className="pt-empty">You don&rsquo;t have access to Properties. Ask Samer to tick SK for you on the Settings page.</p>
              </>
            ) : skView === 'pnl' ? <SkPnLView /> : skView === 'leasing' ? <SkLeasingView /> : skView === 'work-orders' ? <SkWorkOrdersView /> : <PropertiesView />
          ) : page === 'people' ? (
            <PeopleView />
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
