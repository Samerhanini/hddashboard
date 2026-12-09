'use client';

import { TIER1_CODES, tier1Of } from '@/lib/departments';
import { useEffect, useRef, useState } from 'react';
import { ACCESS_LEVELS, FEATURE_ACCESS, FEATURES, featurePeople, type AccessLevel, type AccessRule, type Feature, type FeatureAccess, type FeatureRule } from '@/lib/types';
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
  const draftsRef = useRef<Draft[]>([]);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const chains = useRef(new Map<string, Promise<void>>());
  // Only the Super Admin (Samer) can touch a Super Admin's row or hand out
  // Admin. An Admin viewer sees those rows locked and can't pick Admin (or
  // Super Admin) in the dropdowns; the server enforces the same rules.
  const viewerIsSuperAdmin = isAdmin;

  useEffect(() => {
    if (acc.status === 'ok' && !loaded) {
      setDrafts(acc.data.map(toDraft));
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
    saveNow(email);
    setNewEmail('');
    setNewName('');
    setNewRole('manager');
    setErr('');
  };

  return (
    <div className="pt-subpage">
      <button type="button" className="pt-back" onClick={onBack}>← Dashboard</button>
      <h2 className="pt-subpage-title">Settings — access</h2>
      <p className="pt-subpage-note">
        Choose what each person can see. A person with no row here sees everything. Once a row exists,
        they see only the departments ticked plus the projects listed — and nothing else. Leave a person’s
        Projects blank for none; “All” means every project. You always see
        everything. Changes save on their own as you make them and take effect when people reload the dashboard.
        They’re saved to the Access tab of the Roles Matrix sheet, so you can edit them there too.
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
            <tbody>
              {drafts.map((d, i) => {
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
                    <datalist id="pt-project-names">
                      {projectNames.map((n) => <option key={n} value={n} />)}
                    </datalist>
                  </td>
                  <td>
                    <div className="pt-acc-actions">
                      {(() => {
                        const st = status[keyOf(d.email)];
                        if (!st) return null;
                        if (st.state === 'error') {
                          return (
                            <span className="pt-acc-status pt-acc-status-err" title={st.message}>
                              Not saved · <button type="button" className="pt-acc-retry" onClick={() => saveNow(d.email)}>Retry</button>
                            </span>
                          );
                        }
                        return <span className="pt-acc-status">{st.state === 'saving' ? 'Saving…' : 'Saved ✓'}</span>;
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
              })}
              {drafts.length === 0 && (
                <tr><td colSpan={5} className="pt-acc-empty">Nobody is restricted yet — everyone sees everything. Add a person below to start.</td></tr>
              )}
            </tbody>
          </table>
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
      <FeaturesPanel people={acc.status === 'ok' ? acc.data : []} />
    </div>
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
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (fr.status === 'ok' && !loaded) {
      setDrafts(Object.fromEntries(fr.data.map((r) => [r.feature, { access: r.access, people: new Set(featurePeople(r.people)) }])));
      setLoaded(true);
    }
  }, [fr.status, fr.data, loaded]);

  // People who can be picked: everyone on the access list who isn't an admin
  // (admins see every feature anyway), plus anyone already picked.
  const pickable = people
    .filter((p) => p.role !== 'super-admin' && p.role !== 'admin')
    .map((p) => ({ email: p.email.toLowerCase(), name: p.name || p.email }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const draftOf = (f: Feature): FeatureDraft => drafts[f] || { access: 'everyone', people: new Set() };
  const update = (f: Feature, next: Partial<FeatureDraft>) => {
    setSaved(false);
    setDirty(true);
    setDrafts((ds) => ({ ...ds, [f]: { ...draftOf(f), ...next } }));
  };
  const togglePerson = (f: Feature, email: string) => {
    const next = new Set(draftOf(f).people);
    if (next.has(email)) next.delete(email); else next.add(email);
    update(f, { people: next });
  };

  // One Save for the whole table: every feature's setting goes in one write.
  const save = async () => {
    setErr('');
    setSaving(true);
    try {
      const res = await fetch('/api/features', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          features: FEATURES.map(({ value: f }) => {
            const d = draftOf(f);
            return { feature: f, access: d.access, people: [...d.people].join(', ') };
          }),
        }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error((b as { message?: string }).message || 'Couldn’t save.');
      }
      setSaved(true);
      setDirty(false);
      fr.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Couldn’t save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <h2 className="pt-subpage-title pt-feat-title">Features</h2>
      <p className="pt-subpage-note">
        Roll out each project view when it’s ready. Everyone sees it, only the people you tick see it, or only
        Admins see it while it’s being built. Super Admins and Admins always see every feature. A hidden feature
        disappears from the project bar for that person, and its data is refused on the server too. Meetings sits
        inside Agenda and Resources inside Finance, so they need those switched on as well. Changes take effect when
        people reload the dashboard. Press Save once to save the whole table to the Features tab of the Roles Matrix sheet.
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
                        {!pickable.length && !extra.length && <span className="pt-acc-empty">Add people in the access list above first.</span>}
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
      {fr.status === 'ok' && (
        <div className="pt-feat-actions">
          <button type="button" className="pt-acc-save" disabled={saving || !dirty} onClick={save}>
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
          </button>
        </div>
      )}
      {err && <p className="pt-subpage-err">{err}</p>}
    </>
  );
}
