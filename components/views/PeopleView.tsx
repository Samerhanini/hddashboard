'use client';

import { useMemo, useState } from 'react';
import { usePeople } from '@/lib/hooks';
import { PEOPLE_SECTIONS, type PeopleSection } from '@/lib/types';

// People — every CRM contact in one of the four departments, live from Zoho.
// Pick a department, then narrow by the CRM Category (small buttons below),
// or search by name, company, title, email or phone. Personal contacts never
// reach this page: the server only returns contacts in the four departments.

const ALL = 'All';
const catOf = (c: { category?: string }): string => (c.category || '').trim() || 'To Sort';

export default function PeopleView() {
  const p = usePeople();
  const [section, setSection] = useState<PeopleSection>('Development');
  const [category, setCategory] = useState<string>(ALL);
  const [q, setQ] = useState('');

  const counts = useMemo(() => {
    const m = new Map<PeopleSection, number>();
    for (const c of p.data) m.set(c.section as PeopleSection, (m.get(c.section as PeopleSection) || 0) + 1);
    return m;
  }, [p.data]);
  const total = p.data.length;

  const inSection = useMemo(() => p.data.filter((c) => c.section === section), [p.data, section]);
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of inSection) {
      const k = catOf(c);
      m.set(k, (m.get(k) || 0) + 1);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [inSection]);
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inSection
      .filter((c) => category === ALL || catOf(c) === category)
      .filter(
        (c) =>
          !needle ||
          [c.name, c.company, c.title, c.email, c.mobile].join(' ').toLowerCase().includes(needle),
      );
  }, [inSection, category, q]);

  const pickSection = (s: PeopleSection): void => {
    setSection(s);
    setCategory(ALL);
  };

  return (
    <div>
      <h2 className="pt-h2">People</h2>
      <p className="pt-sub">
        {p.status === 'ok'
          ? `${total} contacts in Development, Design, Construction and Property Management`
          : 'All CRM contacts, split by department and category.'}
      </p>
      <div className="pt-people-sections" role="group" aria-label="Department">
        {PEOPLE_SECTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className={'pt-view' + (section === s ? ' pt-view-on' : '')}
            aria-pressed={section === s}
            onClick={() => pickSection(s)}
          >
            {s} <span>&middot; {counts.get(s) || 0}</span>
          </button>
        ))}
      </div>
      <div className="pt-people-cats" role="group" aria-label="Category">
        <button
          type="button"
          className={'pt-people-cat' + (category === ALL ? ' pt-people-cat-on' : '')}
          aria-pressed={category === ALL}
          onClick={() => setCategory(ALL)}
        >
          All &middot; {inSection.length}
        </button>
        {categories.map(([c, n]) => (
          <button
            key={c}
            type="button"
            className={'pt-people-cat' + (category === c ? ' pt-people-cat-on' : '')}
            aria-pressed={category === c}
            onClick={() => setCategory(c)}
          >
            {c} &middot; {n}
          </button>
        ))}
      </div>
      <input
        className="dash-input"
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search name, company, title, email or phone"
        aria-label="Search people"
      />
      {p.status === 'loading' && <p className="pt-empty">Loading people…</p>}
      {p.status === 'error' && <p className="pt-empty">Couldn&rsquo;t load people from Zoho CRM.</p>}
      {p.status === 'ok' && p.source === 'sample' && (
        <p className="pt-empty">Zoho isn&rsquo;t connected, so there are no live contacts to show.</p>
      )}
      {p.status === 'ok' && p.source !== 'sample' && rows.length === 0 && (
        <p className="pt-empty">No contacts match that search.</p>
      )}
      {rows.length > 0 && (
        <div className="pt-table-wrap">
          <table className="pt-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Title</th>
                <th>Company</th>
                <th>Email</th>
                <th>Phone</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.title}</td>
                  <td>{c.company}</td>
                  <td>{c.email}</td>
                  <td>{c.mobile}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {p.status === 'ok' && (p.unsectioned || 0) > 0 && (
        <p className="pt-sub">
          {p.unsectioned} contacts aren&rsquo;t in Development, Design, Construction or Property Management,
          so they don&rsquo;t appear here.
        </p>
      )}
    </div>
  );
}
