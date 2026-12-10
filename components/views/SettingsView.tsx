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

type SettingsTab = 'people' | 'departments' | 'features' | 'agenda' | 'connections';
const TABS: { value: SettingsTab; label: string }[] = [
  { value: 'people', label: 'People' },
  { value: 'departments', label: 'Departments' },
  { value: 'features', label: 'Features' },
  { value: 'agenda', label: 'Agenda' },
  { value: 'connections', label: 'Connections' },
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

  const personRow = (d: Draft) => {
    const i = drafts.indexOf(d);
    const rowLocked = !viewerIsSuperAdmin && d.role === 'super-admin';
    return (
      <tr key={d.email}>
        <td>
          <div className="pt-acc-name pt-with-avatar"><Avatar email={d.email} name={d.name} size={28} /><span>{d.name || '—'}</span></div>
        </td>
        <td>
          <select className="pt-acc-input pt-acc-select" value={d.role} aria-label="Access level"
            disabled={rowLocked}
            onChange={(e) => { const role = e.target.value as AccessLevel; edit(i, (x) => ({ ...x, role })); }}>
            {ACCESS_LEVELS.map((l) => (
              <option key={l.value} value={l.value}
                disabled={!viewerIsSuperAdmin && (l.value === 'super-admin' || (l.value === 'admin' && d.role !== 'admin'))}>
                {l.label}
              </option>
            ))}
          </select>
        </td>
        <td>
          <div className="pt-acc-depts">
            {TIER1_CODES.map((dept) => (
              <label key={dept} className="pt-acc-check">
                <input type="checkbox" checked={d.depts.has(dept)} disabled={rowLocked} onChange={() => toggleDept(i, dept)} /> {dept}
              </label>
            ))}
          </div>
        </td>
        <td>
          <input className="pt-acc-input" value={d.projects} list="pt-project-names"
            placeholder="Project names, comma-separated" aria-label="Projects" disabled={rowLocked}
            onChange={(e) => { const projects = e.target.value; edit(i, (x) => ({ ...x, projects }), 800); }}
            onBlur={() => flush(d.email)} />
        </td>
        <td>
          <div className="pt-acc-actions">
            {(() => {
              // Auto-save is silent when it works (Dec 10, 2026: no "Saved"); only a failure shows.
              const st = status[keyOf(d.email)];
              if (!st || st.state !== 'error') return null;
              return (
                <span className="pt-acc-status pt-acc-status-err" title={st.message}>
                  Not saved · <button type="button" className="pt-acc-retry" onClick={() => saveNow(d.email)}>Retry</button>
                </span>
              );
            })()}
            {acc.data.some((r) => r.email.toLowerCase() === d.email.toLowerCase()) && (
              <button type="button" className="pt-acc-save" title="See the dashboard as this person sees it (saved settings)"
                onClick={() => startPreview({ kind: 'person', email: d.email, name: d.name })}>
                Preview as
              </button>
            )}
          </div>
        </td>
      </tr>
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
      <p className="pt-subpage-note">
        Choose what each person can see. A person with no row here sees everything. Once a row exists,
        they see only the departments ticked plus the projects listed — and nothing else. Leave a person’s
        Projects blank for none; “All” means every project. You always see everything. Changes save as you
        make them (to the Access tab of the Roles Matrix sheet) and take effect when people reload the dashboard.
        People are grouped by their first department; their other ticks show on the row.
      </p>
      <ul className="pt-acc-levels">
        {ACCESS_LEVELS.map((l) => (
          <li key={l.value}><strong>{l.label}</strong> — {l.description}</li>
        ))}
      </ul>
      <div className="pt-preview-pick">
        <span>Preview the dashboard as any</span>
        <select className="pt-acc-input pt-acc-select" value={previewRole} aria-label="Preview as access level"
          onChange={(e) => setPreviewRole(e.target.value as AccessLevel)}>
          {ACCESS_LEVELS.map((l) => <option key={l.value} value={l.value}>{l.label}</option>)}
        </select>
        <button type="button" className="pt-acc-save" onClick={() => startPreview({ kind: 'role', role: previewRole })}>Preview as</button>
        <span className="pt-acc-empty">or use Preview as on a person’s row. View only; Exit preview brings you back here.</span>
      </div>
      {acc.status === 'error' && <p className="pt-subpage-err">Couldn’t load access rules: {acc.message}</p>}
      {acc.status !== 'ok' ? (
        <p className="pt-subpage-note">Loading…</p>
      ) : (
        <>
          <table className="pt-acc-table">
            <thead>
              <tr><th>Person</th><th>Access</th><th>Departments</th><th>Projects</th><th></th></tr>
            </thead>
            {grouped.map((g) => (
              <tbody key={g.key}>
                <tr className="pt-acc-group">
                  <td colSpan={5}>
                    {g.color && <span className="pt-acc-group-dot" style={{ background: g.color }} />}
                    {g.title} <span className="pt-acc-group-count">{g.rows.length}</span>
                  </td>
                </tr>
                {g.rows.map(personRow)}
              </tbody>
            ))}
            {drafts.length === 0 && (
              <tbody>
                <tr><td colSpan={5} className="pt-acc-empty">Nobody is restricted yet — everyone sees everything. Add a person below to start.</td></tr>
              </tbody>
            )}
          </table>
          <datalist id="pt-project-names">
            {projectNames.map((n) => <option key={n} value={n} />)}
          </datalist>
          <div className="pt-acc-add">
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
        Roll out each project view when it’s ready. Everyone sees it, only the people you tick see it, or only
        Admins see it while it’s being built. Super Admins and Admins always see every feature. A hidden feature
        disappears from the project bar for that person, and its data is refused on the server too. Meetings sits
        inside Agenda and Resources inside Finance, so they need those switched on as well. Changes save as you
        make them (to the Features tab of the Roles Matrix sheet) and take effect when people reload the dashboard.
      </p>
      {fr.status === 'error' && <p className="pt-subpage-err">Couldn’t load features: {fr.message}</p>}
      {fr.status !== 'ok' ? (
        <p className="pt-subpage-note">Loading…</p>
      ) : (
        <table className="pt-acc-table">
          <thead>
            <tr><th>Feature</th><th>Who sees it</th><th>People</th></tr>
          </thead>
          <tbody>
            {FEATURES.map(({ value: f, label, note }) => {
              const d = draftOf(f);
              const extra = [...d.people].filter((e) => !pickable.some((p) => p.email === e));
              return (
                <tr key={f}>
                  <td>
                    <div className="pt-acc-name">{label}</div>
                    {note && <div className="pt-feat-note">{note}</div>}
                  </td>
                  <td>
                    <select className="pt-acc-input pt-acc-select" value={d.access} aria-label={`Who sees ${label}`}
                      onChange={(e) => update(f, { access: e.target.value as FeatureAccess })}>
                      {FEATURE_ACCESS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                    </select>
                  </td>
                  <td>
                    {d.access === 'selected' ? (
                      <div className="pt-acc-depts">
                        {pickable.map((p) => (
                          <label key={p.email} className="pt-acc-check">
                            <input type="checkbox" checked={d.people.has(p.email)} onChange={() => togglePerson(f, p.email)} /> <Avatar email={p.email} name={p.name} size={20} /> {p.name}
                          </label>
                        ))}
                        {extra.map((e) => (
                          <label key={e} className="pt-acc-check">
                            <input type="checkbox" checked onChange={() => togglePerson(f, e)} /> {e}
                          </label>
                        ))}
                        {!pickable.length && !extra.length && <span className="pt-acc-empty">Add people on the People tab first.</span>}
                      </div>
                    ) : (
                      <span className="pt-acc-empty">{d.access === 'everyone' ? 'Everyone' : 'Super Admins and Admins'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {err && (
        <p className="pt-subpage-err">
          Not saved: {err} · <button type="button" className="pt-acc-retry" onClick={saveNow}>Retry</button>
        </p>
      )}
    </>
  );
}

type Connection = { id: string; name: string; uses: string; state: 'ok' | 'error' | 'off' | 'sample'; detail: string; ms?: number };
const CONN_LABEL: Record<Connection['state'], string> = { ok: 'Working', error: 'Not working', off: 'Not set up', sample: 'Sample / snapshot' };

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
        Whether each service the dashboard reads from is answering right now. Nothing here changes anything.
        Results are rechecked at most every 2 minutes.{' '}
        <button type="button" className="pt-acc-retry" onClick={() => cs.refresh()}>Check again</button>
      </p>
      {cs.status === 'error' && <p className="pt-subpage-err">{cs.message}</p>}
      {cs.status !== 'ok' ? (cs.status !== 'error' && <p className="pt-subpage-note">Checking…</p>) : (
        <>
          {bad > 0 && <p className="pt-subpage-err">{bad} connection{bad === 1 ? ' is' : 's are'} not working.</p>}
          <table className="pt-acc-table">
            <thead>
              <tr><th>Service</th><th>Status</th><th>Details</th></tr>
            </thead>
            <tbody>
              {cs.data.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="pt-acc-name">{c.name}</div>
                    <div className="pt-feat-note">{c.uses}</div>
                  </td>
                  <td><span className={'pt-conn-pill pt-conn-' + c.state}>{CONN_LABEL[c.state]}</span></td>
                  <td>
                    {c.detail}
                    {c.state === 'ok' && typeof c.ms === 'number' && c.ms > 50 && <span className="pt-feat-note"> · {(c.ms / 1000).toFixed(1)} s</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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
        How the Agenda board looks in each department. The first row is the default; leave a department’s box
        blank to use it. Changes save as you type (to the Agenda Settings tab of the Roles Matrix sheet) and show
        the next time someone opens an Agenda.
      </p>
      <ul className="pt-acc-levels">
        <li><strong>Look ahead</strong> — tasks due within this many days show on the cards; later ones fold under Later (built-in {AGENDA_DEFAULTS.days}).</li>
        <li><strong>Per card</strong> — how many other tasks a card shows under the key tasks before “+ more” (built-in {AGENDA_DEFAULTS.perCard}).</li>
        <li><strong>Starred only</strong> — whether the board opens with Starred only switched on.</li>
        <li><strong>Hide task lists</strong> — comma-separated words; a Zoho task list whose name contains one is left off the board (e.g. “template, project end”).</li>
        <li><strong>Task lists first</strong> — comma-separated words; matching task lists lead the board in this order (e.g. “decisions, design”).</li>
      </ul>
      {ag.status === 'error' && <p className="pt-subpage-err">Couldn’t load agenda settings: {ag.message}</p>}
      {ag.status !== 'ok' ? (ag.status !== 'error' && <p className="pt-subpage-note">Loading…</p>) : (
        <table className="pt-acc-table pt-ag-set">
          <thead>
            <tr><th>Department</th><th>Look ahead</th><th>Per card</th><th>Starred only</th><th>Hide task lists</th><th>Task lists first</th></tr>
          </thead>
          <tbody>
            {AGENDA_ROWS.map(({ dept, label, color }) => {
              const d = drafts[dept] || blankAgenda(dept);
              const isAll = dept === 'ALL';
              return (
                <tr key={dept} className={isAll ? 'pt-ag-set-default' : undefined}>
                  <td>
                    <div className="pt-acc-name">
                      {color && <span className="pt-acc-group-dot" style={{ background: color }} />}{label}
                    </div>
                    {errs[dept] && (
                      <span className="pt-acc-status pt-acc-status-err" title={errs[dept]}>
                        Not saved · <button type="button" className="pt-acc-retry" onClick={() => void saveNow(dept)}>Retry</button>
                      </span>
                    )}
                  </td>
                  <td>
                    <input className="pt-acc-input pt-ag-set-num" inputMode="numeric" value={d.days} aria-label={`${label} look ahead days`}
                      placeholder={String(isAll ? AGENDA_DEFAULTS.days : def.days)}
                      onChange={(e) => edit(dept, { days: e.target.value.replace(/\D/g, '').slice(0, 2) }, 800)} onBlur={() => flush(dept)} /> <span className="pt-feat-note">days</span>
                  </td>
                  <td>
                    <input className="pt-acc-input pt-ag-set-num" inputMode="numeric" value={d.per_card} aria-label={`${label} tasks per card`}
                      placeholder={String(isAll ? AGENDA_DEFAULTS.perCard : def.perCard)}
                      onChange={(e) => edit(dept, { per_card: e.target.value.replace(/\D/g, '').slice(0, 2) }, 800)} onBlur={() => flush(dept)} />
                  </td>
                  <td>
                    <select className="pt-acc-input pt-acc-select" value={d.starred_only} aria-label={`${label} starred only`}
                      onChange={(e) => edit(dept, { starred_only: e.target.value })}>
                      <option value="">{isAll ? 'Off (built-in)' : `Default (${def.starredOnly ? 'on' : 'off'})`}</option>
                      <option value="yes">On</option>
                      <option value="no">Off</option>
                    </select>
                  </td>
                  <td>
                    <input className="pt-acc-input" value={d.hide} aria-label={`${label} hidden task lists`}
                      placeholder={isAll ? 'None' : def.hide.length ? `Default: ${def.hide.join(', ')}` : 'Default: none'}
                      onChange={(e) => edit(dept, { hide: e.target.value.slice(0, 1000) }, 800)} onBlur={() => flush(dept)} />
                  </td>
                  <td>
                    <input className="pt-acc-input" value={d.first} aria-label={`${label} task lists first`}
                      placeholder={isAll ? 'Zoho’s order' : def.first.length ? `Default: ${def.first.join(', ')}` : 'Default: Zoho’s order'}
                      onChange={(e) => edit(dept, { first: e.target.value.slice(0, 1000) }, 800)} onBlur={() => flush(dept)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </>
  );
}
