'use client';

import { useEffect, useState } from 'react';
import { DEPTS, type AccessRule } from '@/lib/types';
import { useDataset } from '@/lib/useDataset';
import { useDashboard } from '../DashboardContext';

type Draft = { email: string; name: string; depts: Set<string>; projects: string };

const toDraft = (r: AccessRule): Draft => ({
  email: r.email,
  name: r.name,
  depts: new Set(r.departments.split(',').map((d) => d.trim().toUpperCase()).filter(Boolean)),
  projects: r.projects,
});

/** Settings — who can see which departments and projects. Admin only (Samer). */
export default function SettingsView({ onBack }: { onBack: () => void }) {
  const acc = useDataset<AccessRule>('/api/access');
  const { projects } = useDashboard();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (acc.status === 'ok' && !loaded) {
      setDrafts(acc.data.map(toDraft));
      setLoaded(true);
    }
  }, [acc.status, acc.data, loaded]);

  const projectNames = [...new Set(projects.data.map((p) => p.name))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const toggleDept = (i: number, d: string) => {
    setDrafts((ds) => ds.map((x, j) => {
      if (j !== i) return x;
      const next = new Set(x.depts);
      if (next.has(d)) next.delete(d); else next.add(d);
      return { ...x, depts: next };
    }));
  };

  const save = async (d: Draft) => {
    setErr('');
    setSaving(d.email);
    try {
      const res = await fetch('/api/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: d.email,
          name: d.name,
          departments: [...d.depts].join(', '),
          projects: d.projects.trim(),
        }),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => ({}));
        throw new Error((b as { message?: string }).message || 'Couldn’t save.');
      }
      acc.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Couldn’t save.');
    } finally {
      setSaving(null);
    }
  };

  const addPerson = () => {
    const email = newEmail.trim();
    if (!email.includes('@')) { setErr('Enter an email address.'); return; }
    if (drafts.some((d) => d.email.toLowerCase() === email.toLowerCase())) { setErr('That person is already listed.'); return; }
    setDrafts((ds) => [...ds, { email, name: newName.trim(), depts: new Set(), projects: '' }]);
    setNewEmail('');
    setNewName('');
    setErr('');
  };

  return (
    <div className="pt-subpage">
      <button type="button" className="pt-back" onClick={onBack}>← Dashboard</button>
      <h2 className="pt-subpage-title">Settings — access</h2>
      <p className="pt-subpage-note">
        Choose what each person can see. A person with no row here sees everything. Once a row exists,
        they see only the departments ticked plus the projects listed — and nothing else. You always see
        everything. Changes take effect when they reload the dashboard. Departments and projects are saved
        to the Access tab of the Roles Matrix sheet, so you can edit them there too.
      </p>
      {acc.status === 'error' && <p className="pt-subpage-err">Couldn’t load access rules: {acc.message}</p>}
      {acc.status !== 'ok' ? (
        <p className="pt-subpage-note">Loading…</p>
      ) : (
        <>
          <table className="pt-acc-table">
            <thead>
              <tr><th>Person</th><th>Departments</th><th>Projects</th><th></th></tr>
            </thead>
            <tbody>
              {drafts.map((d, i) => (
                <tr key={d.email}>
                  <td>
                    <div className="pt-acc-name">{d.name || d.email}</div>
                    <div className="pt-acc-email">{d.email}</div>
                    <input className="pt-acc-input" value={d.name} placeholder="Name" aria-label="Name"
                      onChange={(e) => setDrafts((ds) => ds.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                  </td>
                  <td>
                    <div className="pt-acc-depts">
                      {DEPTS.map((dept) => (
                        <label key={dept} className="pt-acc-check">
                          <input type="checkbox" checked={d.depts.has(dept)} onChange={() => toggleDept(i, dept)} /> {dept}
                        </label>
                      ))}
                    </div>
                  </td>
                  <td>
                    <input className="pt-acc-input" value={d.projects} list="pt-project-names"
                      placeholder="Project names, comma-separated" aria-label="Projects"
                      onChange={(e) => setDrafts((ds) => ds.map((x, j) => (j === i ? { ...x, projects: e.target.value } : x)))} />
                    <datalist id="pt-project-names">
                      {projectNames.map((n) => <option key={n} value={n} />)}
                    </datalist>
                    <div className="pt-acc-hint">Leave blank for none. “All” means every project.</div>
                  </td>
                  <td>
                    <button type="button" className="pt-acc-save" disabled={saving === d.email} onClick={() => save(d)}>
                      {saving === d.email ? 'Saving…' : 'Save'}
                    </button>
                  </td>
                </tr>
              ))}
              {drafts.length === 0 && (
                <tr><td colSpan={4} className="pt-acc-empty">Nobody is restricted yet — everyone sees everything. Add a person below to start.</td></tr>
              )}
            </tbody>
          </table>
          <div className="pt-acc-add">
            <input className="pt-acc-input" value={newEmail} placeholder="Email — e.g. name@hanini.com" aria-label="New person email"
              onChange={(e) => setNewEmail(e.target.value)} />
            <input className="pt-acc-input" value={newName} placeholder="Name" aria-label="New person name"
              onChange={(e) => setNewName(e.target.value)} />
            <button type="button" className="pt-acc-save" onClick={addPerson}>Add person</button>
          </div>
          {err && <p className="pt-subpage-err">{err}</p>}
        </>
      )}
    </div>
  );
}
