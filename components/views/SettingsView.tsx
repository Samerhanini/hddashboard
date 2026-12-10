'use client';

import { TIER1_CODES, TIER1_DEPTS, tier1Of, type Tier1Code } from '@/lib/departments';
import { legalDeptForProject } from '@/lib/rules';
import { AGENDA_DEFAULTS, agendaSettingsFor, type AgendaSettingsRow } from '@/lib/agendaSettings';
import { useEffect, useRef, useState } from 'react';
import { ACCESS_LEVELS, FEATURE_ACCESS, FEATURES, featurePeople, type AccessLevel, type AccessRule, type Feature, type FeatureAccess, type FeatureRule, type ProjectRow } from '@/lib/types';
import { useDataset } from '@/lib/useDataset';
import { useDashboard } from '../DashboardContext';
import Avatar from '../Avatar';

type Draft = { email: string; name: string; depts: Set<string>; projects: string; role: AccessLevel };

const toDraft = (r: AccessRule): Draft => ({
  email: r.email,
  name: r.name,
  // Older rows may hold Zoho codes (HDO, BSO, HC): they show and save as their Tier 1 department.
  depts: new Set(r.departments.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean).map((d) => tier1Of(d) || d)),
  projects: r.projects,
  role: r.role,
});

type SettingsTab = 'people' | 'departments' | 'features' | 'agenda' | 'connections' | 'activity';
const TABS: { value: SettingsTab; label: string }[] = [
  { value: 'people', label: 'People' },
  { value: 'departments', label: 'Departments' },
  { value: 'features', label: 'Features' },
  { value: 'agenda', label: 'Agenda' },
  { value: 'connections', label: 'Connections' },
  { value: 'activity', label: 'Activity' },
];
const TAB_KEY = 'pt-settings-tab';

const isAdminRole = (r: AccessLevel) => r === 'super-admin' || r === 'admin';
const ROLE_RANK: Record<string, number> = Object.fromEntries(ACCESS_LEVELS.map((l, i) => [l.value, i]));

/**
 * The People tab's group for a row (Dec 10, 2026): Admins first (they see
 * everything), then "All departments", then the first ticked Tier 1
 * department in HD BS UC SK VN OP order, else "No department".
 */
function groupOf(d: Draft): string {
  if (isAdminRole(d.role)) return 'ADMINS';
  if (d.depts.has('ALL')) return 'ALL';
  return TIER1_CODES.find((c) => d.depts.has(c)) || 'NONE';
}
const GROUPS: { key: string; title: string; color?: string }[] = [
  { key: 'ADMINS', title: 'Admins — see everything' },
  { key: 'ALL', title: 'All departments' },
  ...TIER1_DEPTS.map((t) => ({ key: t.code, title: `${t.code} · ${t.name}`, color: t.color })),
  { key: 'NONE', title: 'No department — listed projects only' },
];

/** Settings — who can see which departments and projects. Super Admin and Admin only. */
export default function SettingsView({ onBack }: { onBack: () => void }) {
  const acc = useDataset<AccessRule>('/api/access');
  const { projects, isAdmin, startPreview } = useDashboard();
  const [previewRole, setPreviewRole] = useState<AccessLevel>('manager');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newRole, setNewRole] = useState<AccessLevel>('manager');
  // Auto-save (Dec 8, 2026): every change saves on its own — the level and
  // department ticks at once, the Projects box 800 ms after typing stops (or
  // when it loses focus). Each row shows Saving… / Saved / the error.
  const [status, setStatus] = useState<Record<string, { state: 'saving' | 'saved' | 'error'; message?: string }>>({});
  const [err, setErr] = useState('');
  const [tab, setTabState] = useState<SettingsTab>(() => {
    if (typeof window === 'undefined') return 'people';
    const t = window.sessionStorage.getItem(TAB_KEY);
    return TABS.some((x) => x.value === t) ? (t as SettingsTab) : 'people';
  });
  const setTab = (t: SettingsTab) => { setTabState(t); try { window.sessionStorage.setItem(TAB_KEY, t); } catch { /* ignore */ } };
  // Each person's group is fixed when Settings opens (and when they're added),
  // so ticking a department doesn't make the row jump to another group mid-edit.
  const [groups, setGroups] = useState<Record<string, string>>({});
  const draftsRef = useRef<Draft[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chains = useRef(new Map<string, Promise<void>>());
  // Only the Super Admin (Samer) can touch a Super Admin's row or hand out
  // Admin. An Admin viewer sees those rows locked and can't pick Admin (or
  // Super Admin) in the dropdowns; the server enforces the same rules.
  const viewerIsSuperAdmin = isAdmin;

  useEffect(() => {
    if (acc.status === 'ok' && !loaded) {
      const ds = acc.data.map(toDraft);
      setDrafts(ds);
      setGroups(Object.fromEntries(ds.map((d) => [d.email.toLowerCase(), groupOf(d)])));
      setLoaded(true);
    }
  }, [acc.status, acc.data, loaded]);

  const projectNames = [...new Set(projects.data.map((p) => p.name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  // Leaving Settings with a Projects edit still waiting: save it now rather than drop it.
  useEffect(() => () => {
    for (const [k, t] of timers.current) { clearTimeout(t); saveNow(k); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const keyOf = (email: string) => email.toLowerCase();

  /** Save the row's latest draft; saves for one person run one after another. */
  const saveNow = (email: string) => {
    const k = keyOf(email);
    timers.current.delete(k);
    const run = async () => {
      const d = draftsRef.current.find((x) => keyOf(x.email) === k);
      if (!d) return;
      setStatus((st) => ({ ...st, [k]: { state: 'saving' } }));
      try {
        await save(d);
        setStatus((st) => ({ ...st, [k]: { state: 'saved' } }));
      } catch (e) {
        setStatus((st) => ({ ...st, [k]: { state: 'error', message: e instanceof Error ? e.message : 'Couldn’t save.' } }));
      }
    };
    const next = (chains.current.get(k) || Promise.resolve()).then(run);
    chains.current.set(k, next);
  };

  /** Change a row and schedule its save (0 = right away). */
  const edit = (i: number, change: (d: Draft) => Draft, delay = 0) => {
    const cur = draftsRef.current[i];
    if (!cur) return;
    const updated = change(cur);
    const nextDrafts = draftsRef.current.map((x, j) => (j === i ? updated : x));
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
    const k = keyOf(updated.email);
    const t = timers.current.get(k);
    if (t) clearTimeout(t);
    if (delay > 0) timers.current.set(k, setTimeout(() => saveNow(updated.email), delay));
    else saveNow(updated.email);
  };
  const flush = (email: string) => { if (timers.current.has(keyOf(email))) saveNow(email); };

  const toggleDept = (i: number, d: string) => edit(i, (x) => {
    const next = new Set(x.depts);
    if (next.has(d)) next.delete(d); else next.add(d);
    return { ...x, depts: next };
  });

  const save = async (d: Draft) => {
    setErr('');
    const res = await fetch('/api/access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: d.email,
        name: d.name,
        departments: [...d.depts].join(', '),
        projects: d.projects.trim(),
        role: d.role,
      }),
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error((b as { message?: string }).message || 'Couldn’t save.');
    }
    acc.refresh();
  };

  const addPerson = () => {
    const email = newEmail.trim();
    if (!email.includes('@')) { setErr('Enter an email address.'); return; }
    if (drafts.some((d) => d.email.toLowerCase() === email.toLowerCase())) { setErr('That person is already listed.'); return; }
    const added: Draft = { email, name: newName.trim(), depts: new Set(), projects: '', role: newRole };
    draftsRef.current = [...draftsRef.current, added];
    setDrafts(draftsRef.current);
    setGroups((g) => ({ ...g, [email.toLowerCase()]: groupOf(added) }));
    saveNow(email);
    setNewEmail('');
    setNewName('');
    setNewRole('manager');
    setErr('');
  };

  // Card style (Dec 10, 2026, Mohammad: "use cards style"): one card per person.
  const personCard = (d: Draft) => {
    const i = drafts.indexOf(d);
    const rowLocked = !viewerIsSuperAdmin && d.role === 'super-admin';
    const st = status[keyOf(d.email)];
    const saved = acc.data.some((r) => r.email.toLowerCase() === d.email.toLowerCase());
    return (
      <div key={d.email} className="pt-set-card">
        <div className="pt-set-card-head">
          <Avatar email={d.email} name={d.name} size={36} />
          <div className="pt-set-card-title">
            <div className="pt-acc-name">{d.name || d.email}</div>
            <div className="pt-feat-note">{d.email}</div>
          </div>
          <select className="pt-acc-input pt-acc-select" value={d.role} aria-label={`Access level for ${d.name || d.email}`}
            disabled={rowLocked}
            onChange={(e) => { const role = e.target.value as AccessLevel; edit(i, (x) => ({ ...x, role })); }}>
            {ACCESS_LEVELS.map((l) => (
              <option key={l.value} value={l.value}
                disabled={!viewerIsSuperAdmin && (l.value === 'super-admin' || (l.value === 'admin' && d.role !== 'admin'))}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="pt-set-field">
          <span className="pt-set-label">Departments</span>
          <div className="pt-set-chips">
            {TIER1_DEPTS.map((t) => {
              const on = d.depts.has(t.code);
              return (
                <button key={t.code} type="button" className={'pt-set-chip' + (on ? ' pt-set-chip-on' : '')} aria-pressed={on}
                  disabled={rowLocked} title={t.name} style={on ? { background: t.color, borderColor: t.color } : undefined}
                  onClick={() => toggleDept(i, t.code)}>{t.code}</button>
              );
            })}
          </div>
        </div>
        <div className="pt-set-field">
          <span className="pt-set-label">Extra projects</span>
          <input className="pt-acc-input" value={d.projects} list="pt-project-names"
            placeholder="None — type project names" aria-label={`Projects for ${d.name || d.email}`} disabled={rowLocked}
            onChange={(e) => { const projects = e.target.value; edit(i, (x) => ({ ...x, projects }), 800); }}
            onBlur={() => flush(d.email)} />
        </div>
        <div className="pt-set-card-foot">
          {st && st.state === 'error' ? (
            <span className="pt-acc-status pt-acc-status-err" title={st.message}>
              Not saved · <button type="button" className="pt-acc-retry" onClick={() => saveNow(d.email)}>Retry</button>
            </span>
          ) : <span />}
          {saved && (
            <button type="button" className="pt-set-link" title="See the dashboard as this person sees it"
              onClick={() => startPreview({ kind: 'person', email: d.email, name: d.name })}>
              See what they see →
            </button>
          )}
        </div>
      </div>
    );
  };

  const byName = (a: Draft, b: Draft) =>
    (ROLE_RANK[a.role] ?? 9) - (ROLE_RANK[b.role] ?? 9) || (a.name || a.email).localeCompare(b.name || b.email);
  const grouped = GROUPS.map((g) => ({
    ...g,
    rows: drafts.filter((d) => (groups[d.email.toLowerCase()] || groupOf(d)) === g.key).sort(byName),
  })).filter((g) => g.rows.length);

  const peopleTab = (
    <>
      <div className="pt-set-intro">
        <p className="pt-subpage-note">
          Choose what each person can see: tick their departments and add any extra projects. Changes save on their own.
          Someone who isn’t listed here sees everything.
        </p>
        <details className="pt-set-help">
          <summary>What each access level means</summary>
          <div className="pt-set-levels">
            {ACCESS_LEVELS.map((l) => (
              <div key={l.value} className="pt-set-level"><strong>{l.label}</strong><span>{l.description}</span></div>
            ))}
          </div>
        </details>
        <div className="pt-preview-pick">
          <span>See the dashboard as any</span>
          <select className="pt-acc-input pt-acc-select" value={previewRole} aria-label="Preview as access level"
            onChange={(e) => setPreviewRole(e.target.value as AccessLevel)}>
            {ACCESS_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
          </select>
          <button type="button" className="pt-acc-save" onClick={() => startPreview({ kind: 'role', role: previewRole })}>Preview</button>
        </div>
      </div>
      {acc.status === 'error' && <p className="pt-subpage-err">Couldn’t load access rules: {acc.message}</p>}
      {acc.status !== 'ok' ? (
        <p className="pt-subpage-note">Loading…</p>
      ) : (
        <>
          {grouped.map((g) => (
            <section key={g.key} className="pt-set-group">
              <h3 className="pt-set-group-title">
                {g.color && <span className="pt-acc-group-dot" style={{ background: g.color }} />}
                {g.title} <span className="pt-acc-group-count">{g.rows.length}</span>
              </h3>
              <div className="pt-set-grid">{g.rows.map(personCard)}</div>
            </section>
          ))}
          {drafts.length === 0 && (
            <p className="pt-acc-empty">Nobody is listed yet, so everyone sees everything. Add a person below to start.</p>
          )}
          <datalist id="pt-project-names">
            {projectNames.map((n) => <option key={n} value={n} />)}
          </datalist>
          <div className="pt-set-card pt-acc-add">
            <span className="pt-set-label">Add a person</span>
            <input className="pt-acc-input" value={newEmail} placeholder="Email — e.g. name@hanini.com" aria-label="New person email"
              onChange={(e) => setNewEmail(e.target.value)} />
            <input className="pt-acc-input" value={newName} placeholder="Name" aria-label="New person name"
              onChange={(e) => setNewName(e.target.value)} />
            <select className="pt-acc-input pt-acc-select" value={newRole} aria-label="New person access level"
              onChange={(e) => setNewRole(e.target.value as AccessLevel)}>
              {ACCESS_LEVELS.map((l) => (
                <option key={l.value} value={l.value}
                  disabled={!viewerIsSuperAdmin && (l.value === 'super-admin' || l.value === 'admin')}>
                  {l.label}
                </option>
              ))}
            </select>
            <button type="button" className="pt-acc-save" onClick={addPerson}>Add person</button>
          </div>
          {err && <p className="pt-subpage-err">{err}</p>}
        </>
      )}
    </>
  );

  return (
    <div className="pt-subpage">
      <button type="button" className="pt-back" onClick={onBack}>← Dashboard</button>
      <h2 className="pt-subpage-title">Settings</h2>
      <div className="pt-tabs pt-settings-tabs" role="tablist" aria-label="Settings">
        {TABS.map((t) => (
          <button key={t.value} type="button" role="tab" aria-selected={tab === t.value}
            className={'pt-tab' + (tab === t.value ? ' pt-tab-on' : '')} onClick={() => setTab(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'people' && peopleTab}
      {tab === 'departments' && (
        <DepartmentsPanel drafts={drafts} loading={acc.status !== 'ok'}
          projects={projects.data} onEditPeople={() => setTab('people')} />
      )}
      {tab === 'features' && <FeaturesPanel people={acc.status === 'ok' ? acc.data : []} />}
      {tab === 'agenda' && <AgendaPanel />}
      {tab === 'connections' && <ConnectionsPanel />}
      {tab === 'activity' && <ActivityPanel people={acc.status === 'ok' ? acc.data : []} />}
    </div>
  );
}

/**
 * Settings — Departments (Dec 10, 2026): the six Tier 1 departments, what
 * each covers, how many active projects it has and who has it ticked.
 * Read-only: access is changed on the People tab.
 */
function DepartmentsPanel({ drafts, loading, projects, onEditPeople }: {
  drafts: Draft[];
  loading: boolean;
  projects: ProjectRow[];
  onEditPeople: () => void;
}) {
  const active = projects.filter((p) => p.status !== 'Completed' && p.status !== 'Cancelled');
  const projectCount = (c: Tier1Code) => new Set(
    active.filter((p) => tier1Of(legalDeptForProject(p)) === c).map((p) => p.name),
  ).size;
  const admins = drafts.filter((d) => isAdminRole(d.role)).length;
  const everyDept = drafts.filter((d) => !isAdminRole(d.role) && d.depts.has('ALL'));
  return (
    <>
      <p className="pt-subpage-note">
        The six departments the dashboard shows, in sidebar order. Zoho’s own codes fold into them. People listed
        under a department have it ticked on the People tab; {admins ? `the ${admins} Admin${admins === 1 ? '' : 's'} and ` : ''}anyone
        without a row see every department. <button type="button" className="pt-acc-retry" onClick={onEditPeople}>Change access on the People tab</button>.
      </p>
      {loading ? <p className="pt-subpage-note">Loading…</p> : (
        <div className="pt-dept-cards">
          {TIER1_DEPTS.map((t) => {
            const people = drafts
              .filter((d) => !isAdminRole(d.role) && d.depts.has(t.code))
              .sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email));
            const n = t.code === 'SK' ? null : projectCount(t.code);
            return (
              <section key={t.code} className="pt-dept-card">
                <header className="pt-dept-card-head">
                  <span className="pt-dept-card-code" style={{ background: t.color }}>{t.code}</span>
                  <div>
                    <div className="pt-acc-name">{t.name}</div>
                    <div className="pt-feat-note">
                      {t.code === 'SK'
                        ? 'Opens the Properties page (AppFolio)'
                        : `${n} active project${n === 1 ? '' : 's'}${t.zoho.length > 1 || t.zoho[0] !== t.code ? ` · Zoho ${t.zoho.join(', ')}` : ''}`}
                    </div>
                  </div>
                </header>
                {people.length ? (
                  <ul className="pt-dept-people">
                    {people.map((p) => (
                      <li key={p.email}>
                        <Avatar email={p.email} name={p.name} size={20} />
                        <span>{p.name || p.email}</span>
                        <span className="pt-feat-note">{ACCESS_LEVELS.find((l) => l.value === p.role)?.label}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="pt-acc-empty pt-dept-none">Nobody ticked yet</p>}
              </section>
            );
          })}
        </div>
      )}
      {!loading && everyDept.length > 0 && (
        <p className="pt-subpage-note">Also in every department (“All”): {everyDept.map((d) => d.name || d.email).join(', ')}.</p>
      )}
    </>
  );
}

type FeatureDraft = { access: FeatureAccess; people: Set<string> };

/**
 * Settings — Features (Dec 7, 2026): roll each project view out on its own.
 * Everyone / Selected people / Admins only, saved to the Features tab of the
 * Roles Matrix sheet. Super Admins and Admins always see every feature.
 */
function FeaturesPanel({ people }: { people: AccessRule[] }) {
  const fr = useDataset<FeatureRule>('/api/features');
  const [drafts, setDrafts] = useState<Partial<Record<Feature, FeatureDraft>>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState('');
  const draftsRef = useRef<Partial<Record<Feature, FeatureDraft>>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    if (fr.status === 'ok' && !loaded) {
      const ds = Object.fromEntries(fr.data.map((r) => [r.feature, { access: r.access, people: new Set(featurePeople(r.people)) }]));
      draftsRef.current = ds;
      setDrafts(ds);
      setLoaded(true);
    }
  }, [fr.status, fr.data, loaded]);

  // People who can be picked: everyone on the access list who isn't an admin
  // (admins see every feature anyway), plus anyone already picked.
  const pickable = people
    .filter((p) => p.role !== 'super-admin' && p.role !== 'admin')
    .map((p) => ({ email: p.email.toLowerCase(), name: p.name || p.email }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const draftOf = (f: Feature, ds = drafts): FeatureDraft => ds[f] || { access: 'everyone', people: new Set() };

  // Auto-save (Dec 10, 2026; replaces #126's Save button): every change writes
  // the whole table in one Sheets update, 600 ms after the last click so a run
  // of people ticks becomes one write. Saves run one after another.
  const saveNow = () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const ds = draftsRef.current;
    chain.current = chain.current.then(async () => {
      try {
        const res = await fetch('/api/features', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            features: FEATURES.map(({ value: f }) => {
              const d = draftOf(f, ds);
              return { feature: f, access: d.access, people: [...d.people].join(', ') };
            }),
          }),
        });
        if (!res.ok) {
          const b = await res.json().catch(() => ({}));
          throw new Error((b as { message?: string }).message || 'Couldn’t save.');
        }
        setErr('');
        fr.refresh();
      } catch (e) {
        setErr(e instanceof Error ? e.message : 'Couldn’t save.');
      }
    });
  };
  // Leaving the tab with a save still waiting: send it now.
  useEffect(() => () => { if (timer.current) saveNow(); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  []);

  const update = (f: Feature, next: Partial<FeatureDraft>) => {
    const ds = { ...draftsRef.current, [f]: { ...draftOf(f, draftsRef.current), ...next } };
    draftsRef.current = ds;
    setDrafts(ds);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(saveNow, 600);
  };
  const togglePerson = (f: Feature, email: string) => {
    const next = new Set(draftOf(f, draftsRef.current).people);
    if (next.has(email)) next.delete(email); else next.add(email);
    update(f, { people: next });
  };

  return (
    <>
      <p className="pt-subpage-note">
        Turn each part of the dashboard on for everyone, for the people you pick, or for Admins only while it’s
        being built. Admins always see everything. Changes save on their own and show when people reload.
      </p>
      {fr.status === 'error' && <p className="pt-subpage-err">Couldn’t load features: {fr.message}</p>}
      {fr.status !== 'ok' ? (
        <p className="pt-subpage-note">Loading…</p>
      ) : (
        <div className="pt-set-grid">
          {FEATURES.map(({ value: f, label, note }) => {
            const d = draftOf(f);
            const extra = [...d.people].filter((e) => !pickable.some((p) => p.email === e));
            return (
              <div key={f} className={'pt-set-card pt-feat-' + d.access}>
                <div className="pt-set-card-head">
                  <div className="pt-set-card-title">
                    <div className="pt-acc-name">{label}</div>
                    {note && <div className="pt-feat-note">{note}</div>}
                  </div>
                </div>
                <div className="pt-set-seg" role="radiogroup" aria-label={`Who sees ${label}`}>
                  {FEATURE_ACCESS.map((a) => (
                    <button key={a.value} type="button" role="radio" aria-checked={d.access === a.value}
                      className={'pt-set-seg-btn' + (d.access === a.value ? ' pt-set-seg-on' : '')}
                      onClick={() => update(f, { access: a.value })}>{a.label}</button>
                  ))}
                </div>
                {d.access === 'selected' && (
                  <div className="pt-set-people">
                    {pickable.map((p) => {
                      const on = d.people.has(p.email);
                      return (
                        <button key={p.email} type="button" className={'pt-set-person' + (on ? ' pt-set-person-on' : '')} aria-pressed={on}
                          onClick={() => togglePerson(f, p.email)}>
                          <Avatar email={p.email} name={p.name} size={20} /> {p.name}
                        </button>
                      );
                    })}
                    {extra.map((e) => (
                      <button key={e} type="button" className="pt-set-person pt-set-person-on" aria-pressed onClick={() => togglePerson(f, e)}>{e}</button>
                    ))}
                    {!pickable.length && !extra.length && <span className="pt-acc-empty">Add people on the People tab first.</span>}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {err && (
        <p className="pt-subpage-err">
          Not saved: {err} · <button type="button" className="pt-acc-retry" onClick={saveNow}>Retry</button>
        </p>
      )}
    </>
  );
}

type Connection = { id: string; name: string; uses: string; state: 'ok' | 'error' | 'off' | 'sample'; detail: string; ms?: number; why?: string };
const CONN_LABEL: Record<Connection['state'], string> = { ok: 'Working', error: 'Not working', off: 'Not set up', sample: 'Not live' };

/**
 * Settings — Connections (Dec 10, 2026): whether each outside service is
 * answering right now (one tiny read each; checks are cached 2 minutes on the
 * server so opening the tab often doesn't add Zoho calls).
 */
function ConnectionsPanel() {
  const cs = useDataset<Connection>('/api/connections');
  const bad = cs.data.filter((c) => c.state === 'error').length;
  return (
    <>
      <p className="pt-subpage-note">
        Is everything the dashboard reads from working right now? Green is good; red needs a look.
        Nothing here changes anything.{' '}
        <button type="button" className="pt-acc-retry" onClick={() => cs.refresh()}>Check again</button>
      </p>
      {cs.status === 'error' && <p className="pt-subpage-err">{cs.message}</p>}
      {cs.status !== 'ok' ? (cs.status !== 'error' && <p className="pt-subpage-note">Checking…</p>) : (
        <>
          {bad > 0 && <p className="pt-subpage-err">{bad} connection{bad === 1 ? ' is' : 's are'} not working.</p>}
          <div className="pt-set-grid">
            {cs.data.map((c) => (
              <div key={c.id} className={'pt-set-card pt-conn-card-' + c.state}>
                <div className="pt-set-card-head">
                  <div className="pt-set-card-title">
                    <div className="pt-acc-name">{c.name}</div>
                    <div className="pt-feat-note">{c.uses}</div>
                  </div>
                  <span className={'pt-conn-pill pt-conn-' + c.state}>{CONN_LABEL[c.state]}</span>
                </div>
                <div className="pt-set-card-body" title={c.why}>{c.detail}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

type AgendaDraft = Pick<AgendaSettingsRow, 'dept' | 'days' | 'per_card' | 'starred_only' | 'hide' | 'first'>;
const AGENDA_ROWS: { dept: string; label: string; color?: string }[] = [
  { dept: 'ALL', label: 'All departments (default)' },
  ...TIER1_DEPTS.map((t) => ({ dept: t.code, label: `${t.code} · ${t.name}`, color: t.color })),
];
const blankAgenda = (dept: string): AgendaDraft => ({ dept, days: '', per_card: '', starred_only: '', hide: '', first: '' });

/**
 * Settings — Agenda (Dec 10, 2026): how the Agenda board looks for each
 * department. The first row is the default; a blank cell on a department row
 * uses it. Saved as you type to the "Agenda Settings" tab of the Roles Matrix.
 */
function AgendaPanel() {
  const ag = useDataset<AgendaSettingsRow>('/api/agenda-settings');
  const [drafts, setDrafts] = useState<Record<string, AgendaDraft>>({});
  const [loaded, setLoaded] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const ref = useRef<Record<string, AgendaDraft>>({});
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  useEffect(() => {
    if (ag.status === 'ok' && !loaded) {
      const ds = Object.fromEntries(AGENDA_ROWS.map(({ dept }) => {
        const r = ag.data.find((x) => x.dept === dept);
        return [dept, r ? { dept, days: r.days, per_card: r.per_card, starred_only: r.starred_only, hide: r.hide, first: r.first } : blankAgenda(dept)];
      }));
      ref.current = ds;
      setDrafts(ds);
      setLoaded(true);
    }
  }, [ag.status, ag.data, loaded]);

  const saveNow = async (dept: string) => {
    timers.current.delete(dept);
    const d = ref.current[dept];
    if (!d) return;
    try {
      const res = await fetch('/api/agenda-settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error((b as { message?: string }).message || 'Couldn’t save.');
      }
      setErrs((e) => { const n = { ...e }; delete n[dept]; return n; });
    } catch (e) {
      setErrs((x) => ({ ...x, [dept]: e instanceof Error ? e.message : 'Couldn’t save.' }));
    }
  };
  useEffect(() => () => { for (const [k, t] of timers.current) { clearTimeout(t); void saveNow(k); } },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  []);

  const edit = (dept: string, change: Partial<AgendaDraft>, delay = 0) => {
    const next = { ...(ref.current[dept] || blankAgenda(dept)), ...change };
    ref.current = { ...ref.current, [dept]: next };
    setDrafts(ref.current);
    const t = timers.current.get(dept);
    if (t) clearTimeout(t);
    if (delay) timers.current.set(dept, setTimeout(() => void saveNow(dept), delay));
    else void saveNow(dept);
  };
  const flush = (dept: string) => { if (timers.current.has(dept)) { clearTimeout(timers.current.get(dept)!); void saveNow(dept); } };

  // What the default row resolves to, shown as the placeholder on department rows.
  const def = agendaSettingsFor(Object.values(drafts).filter((d) => d.dept === 'ALL') as AgendaSettingsRow[], null);

  return (
    <>
      <p className="pt-subpage-note">
        How each department’s Agenda looks: how far ahead it shows tasks, how many tasks fit on a card, and which
        task lists to hide or put first. Leave a box blank to use the usual setting. Changes save on their own.
      </p>
      {ag.status === 'error' && <p className="pt-subpage-err">Couldn’t load agenda settings: {ag.message}</p>}
      {ag.status !== 'ok' ? (ag.status !== 'error' && <p className="pt-subpage-note">Loading…</p>) : (
        <div className="pt-set-grid">
          {AGENDA_ROWS.map(({ dept, label, color }) => {
            const d = drafts[dept] || blankAgenda(dept);
            const isAll = dept === 'ALL';
            return (
              <div key={dept} className={'pt-set-card' + (isAll ? ' pt-ag-set-default' : '')}>
                <div className="pt-set-card-head">
                  {color ? <span className="pt-set-code" style={{ background: color }}>{dept}</span> : <span className="pt-set-code pt-set-code-all">All</span>}
                  <div className="pt-set-card-title">
                    <div className="pt-acc-name">{isAll ? 'Every department' : label.split(' · ')[1]}</div>
                    <div className="pt-feat-note">{isAll ? 'The usual settings' : 'Blank = the usual settings'}</div>
                  </div>
                </div>
                <div className="pt-set-row2">
                  <label className="pt-set-field">
                    <span className="pt-set-label">Days ahead</span>
                    <input className="pt-acc-input pt-ag-set-num" inputMode="numeric" value={d.days}
                      placeholder={String(isAll ? AGENDA_DEFAULTS.days : def.days)}
                      onChange={(e) => edit(dept, { days: e.target.value.replace(/\D/g, '').slice(0, 2) }, 800)} onBlur={() => flush(dept)} />
                  </label>
                  <label className="pt-set-field">
                    <span className="pt-set-label">Unstarred tasks shown</span>
                    <input className="pt-acc-input pt-ag-set-num" inputMode="numeric" value={d.per_card}
                      placeholder={String(isAll ? AGENDA_DEFAULTS.perCard : def.perCard)}
                      onChange={(e) => edit(dept, { per_card: e.target.value.replace(/\D/g, '').slice(0, 2) }, 800)} onBlur={() => flush(dept)} />
                  </label>
                  <label className="pt-set-field">
                    <span className="pt-set-label">Open on</span>
                    <select className="pt-acc-input pt-acc-select" value={d.starred_only}
                      onChange={(e) => edit(dept, { starred_only: e.target.value })}>
                      <option value="">{isAll ? 'All tasks' : 'Usual'}</option>
                      <option value="yes">Starred</option>
                      <option value="no">All tasks</option>
                    </select>
                  </label>
                </div>
                <label className="pt-set-field">
                  <span className="pt-set-label">Hide task lists named</span>
                  <input className="pt-acc-input" value={d.hide}
                    placeholder={isAll || !def.hide.length ? 'e.g. template, project end' : `Usual: ${def.hide.join(', ')}`}
                    onChange={(e) => edit(dept, { hide: e.target.value.slice(0, 1000) }, 800)} onBlur={() => flush(dept)} />
                </label>
                <label className="pt-set-field">
                  <span className="pt-set-label">Show these task lists first</span>
                  <input className="pt-acc-input" value={d.first}
                    placeholder={isAll || !def.first.length ? 'e.g. decisions, design' : `Usual: ${def.first.join(', ')}`}
                    onChange={(e) => edit(dept, { first: e.target.value.slice(0, 1000) }, 800)} onBlur={() => flush(dept)} />
                </label>
                {errs[dept] && (
                  <span className="pt-acc-status pt-acc-status-err" title={errs[dept]}>
                    Not saved · <button type="button" className="pt-acc-retry" onClick={() => void saveNow(dept)}>Retry</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

type ActivityRow = { when: string; by: string; area: string; target: string; change: string };
const AREA_LABEL: Record<string, string> = { Access: 'People', Features: 'Features', Agenda: 'Agenda' };
const AREA_ICON: Record<string, string> = { Access: '👤', Features: '🧩', Agenda: '📋' };

function ago(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (isNaN(t)) return '';
  const m = Math.round((now - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
function dayLabel(iso: string, now: number): string {
  const d = new Date(iso), n = new Date(now);
  const key = (x: Date) => x.toDateString();
  if (key(d) === key(n)) return 'Today';
  if (key(d) === key(new Date(now - 864e5))) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
}

/**
 * Settings — Activity (Dec 10, 2026, Mohammad: "user friendly rather than detailed
 * texts"): who changed what in Settings, as plain sentences with a photo and
 * "2h ago", grouped by day, filtered by area or person.
 */
function ActivityPanel({ people }: { people: AccessRule[] }) {
  const log = useDataset<ActivityRow>('/api/activity');
  const [area, setArea] = useState('');
  const [who, setWho] = useState('');
  const [shown, setShown] = useState(60);
  const now = Date.now();
  const nameOf = (email: string) => {
    const p = people.find((x) => x.email.toLowerCase() === email.toLowerCase());
    return (p?.name || email.split('@')[0]).split(' ')[0];
  };
  const fullName = (email: string) => people.find((x) => x.email.toLowerCase() === email.toLowerCase())?.name || email;
  const rows = log.data.filter((r) => (!area || r.area === area) && (!who || r.by.toLowerCase() === who));
  const authors = [...new Set(log.data.map((r) => r.by.toLowerCase()))];
  const days: { day: string; items: ActivityRow[] }[] = [];
  for (const r of rows.slice(0, shown)) {
    const day = dayLabel(r.when, now);
    if (!days.length || days[days.length - 1].day !== day) days.push({ day, items: [] });
    days[days.length - 1].items.push(r);
  }
  return (
    <>
      <p className="pt-subpage-note">Every change made in Settings, newest first.</p>
      <div className="pt-set-filters">
        <div className="pt-set-seg" role="radiogroup" aria-label="Show">
          {[['', 'Everything'], ['Access', 'People'], ['Features', 'Features'], ['Agenda', 'Agenda']].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={area === v}
              className={'pt-set-seg-btn' + (area === v ? ' pt-set-seg-on' : '')} onClick={() => setArea(v)}>{l}</button>
          ))}
        </div>
        {authors.length > 1 && (
          <select className="pt-acc-input pt-acc-select" value={who} aria-label="Changes by" onChange={(e) => setWho(e.target.value)}>
            <option value="">By anyone</option>
            {authors.map((a) => <option key={a} value={a}>By {fullName(a)}</option>)}
          </select>
        )}
      </div>
      {log.status === 'error' && <p className="pt-subpage-err">{log.message}</p>}
      {log.status !== 'ok' ? (log.status !== 'error' && <p className="pt-subpage-note">Loading…</p>) : !rows.length ? (
        <div className="pt-set-card pt-set-empty">No changes yet. Anything changed in Settings from now on shows here.</div>
      ) : (
        <>
          {days.map((d) => (
            <section key={d.day} className="pt-set-group">
              <h3 className="pt-set-group-title">{d.day}</h3>
              <div className="pt-set-card pt-act-list">
                {d.items.map((r, i) => (
                  <div key={i} className="pt-act-item">
                    <Avatar email={r.by} name={fullName(r.by)} size={32} />
                    <div className="pt-act-text">
                      <span><strong>{nameOf(r.by)}</strong> {r.change}</span>
                      <span className="pt-feat-note" title={new Date(r.when).toLocaleString()}>
                        {AREA_ICON[r.area] || '•'} {AREA_LABEL[r.area] || r.area} · {ago(r.when, now)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
          {rows.length > shown && (
            <button type="button" className="pt-acc-save pt-act-more" onClick={() => setShown((n) => n + 60)}>Show older changes</button>
          )}
        </>
      )}
    </>
  );
}
