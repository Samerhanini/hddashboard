'use client';

import { useMemo, useState } from 'react';
import { useContactActivity, usePeople } from '@/lib/hooks';
import { PEOPLE_SECTIONS, type ContactActivity, type ContactIssueStatus, type CrmContactRow, type PeopleSection } from '@/lib/types';

// People — every CRM contact in one of the four departments, live from Zoho.
// Pick a department, then narrow by the CRM Category (small buttons below),
// or search by name, company, title, email or phone. Personal contacts never
// reach this page: the server only returns contacts in the four departments.
//
// Each contact is a card (Dec 10, 2026). Clicking it expands to show recent
// activity: emails from the signed-in user's own Gmail, calls, and issues.
// Pilot: only the four contacts below expand with real activity; every other
// card expands to "This contact isn't in the pilot yet."

const ALL = 'All';
const catOf = (c: { category?: string }): string => (c.category || '').trim() || 'To Sort';

/** Pilot contacts (Dec 10, 2026, Samer's pick): the four with real Gmail activity. */
const PILOT_EMAILS = new Set([
  'kmurphy@murphyllp.com', // Kellen Murphy
  'gowtham@genesiscapital.co', // Gowtham Reddy (older CRM record)
  'gowtham@sbmgcapital.com', // Gowtham Reddy (newer CRM record)
  'brian@shiftcapital.us', // Brian Murray
  'sgarahan@rosenbergestis.com', // Sean Garahan
]);

/** Issue-task status dots: same colors as the Agenda (Open green, In Progress yellow, In Review red). */
const ISSUE_DOT: Record<ContactIssueStatus, string> = {
  Open: '#1e9e50',
  'In Progress': '#eab308',
  'In Review': '#d93025',
};

/** A Gmail Date header ("Thu, 10 Dec 2026 19:44:11 -0500") as "Dec 10, 2026". */
function fmtMailDate(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function ActivityBody({ activity, status, message }: { activity: ContactActivity | null; status: string; message?: string }) {
  if (status === 'loading') return <p className="pt-empty">Loading activity…</p>;
  if (status === 'error') return <p className="pt-empty">Couldn&rsquo;t load activity. {message || ''}</p>;
  if (!activity) return null;
  return (
    <div className="pt-people-act">
      <section>
        <h3 className="pt-people-act-h">Emails</h3>
        {activity.source === 'unavailable' && (
          <p className="pt-empty">Sign out and sign back in once to let the dashboard read your Gmail.</p>
        )}
        {activity.source !== 'unavailable' && activity.emails.length === 0 && (
          <p className="pt-empty">No recent emails with this contact.</p>
        )}
        {activity.emails.length > 0 && (
          <ul className="pt-people-act-list">
            {activity.emails.map((m, i) => (
              <li key={`${m.date}-${i}`} className="pt-people-act-mail">
                <span className="pt-people-act-mail-top">
                  <span className="pt-people-act-mail-from">{m.from || '(unknown sender)'}</span>
                  <span className="pt-people-act-mail-date">{fmtMailDate(m.date)}</span>
                </span>
                <span className="pt-people-act-mail-sub">{m.subject}</span>
                {m.snippet && <span className="pt-people-act-mail-snip">{m.snippet}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="pt-people-act-h">Calls</h3>
        <p className="pt-empty">No calls logged in Zoho.</p>
      </section>
      <section>
        <h3 className="pt-people-act-h">Issues</h3>
        {activity.issues.length === 0 && <p className="pt-empty">No issues for this contact.</p>}
        {activity.issues.map((issue) => (
          <div key={issue.title} className="pt-people-issue">
            <p className="pt-people-issue-title">{issue.title}</p>
            <ul className="pt-people-act-list">
              {issue.tasks.map((t) => (
                <li key={t.title}>
                  <span className="pt-task-dot" style={{ background: ISSUE_DOT[t.status] }} title={t.status} />
                  {t.title}
                  <span className="pt-people-issue-status">{t.status}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

function ContactCard({ c }: { c: CrmContactRow }) {
  const [open, setOpen] = useState(false);
  const pilot = PILOT_EMAILS.has((c.email || '').trim().toLowerCase());
  const act = useContactActivity(open && pilot && c.email ? c.email : null);
  return (
    <div className="pt-people-card">
      <button
        type="button"
        className="pt-people-card-head"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="pt-people-card-chev" aria-hidden>{open ? '▾' : '▸'}</span>
        <span className="pt-people-card-name">{c.name}</span>
        {c.section && <span className="pt-people-card-meta">{c.section}</span>}
        <span className="pt-people-card-meta">{catOf(c)}</span>
        {c.title && <span className="pt-people-card-meta">{c.title}</span>}
        {c.company && <span className="pt-people-card-meta">{c.company}</span>}
        {c.email && <span className="pt-people-card-meta">{c.email}</span>}
        {c.mobile && <span className="pt-people-card-meta">{c.mobile}</span>}
      </button>
      {open && (
        <div className="pt-people-card-body">
          {!pilot && <p className="pt-empty">This contact isn&rsquo;t in the pilot yet.</p>}
          {pilot && <ActivityBody activity={act.activity} status={act.status} message={act.message} />}
        </div>
      )}
    </div>
  );
}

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
        <div className="pt-people-cards">
          {rows.map((c) => (
            <ContactCard key={c.id} c={c} />
          ))}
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
