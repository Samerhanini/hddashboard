// Agenda topics (Dec 10, 2026, Mohammad): on Settings → Agenda each Tier 1
// department has its own topics, typed in by an admin, and each of the
// department's Zoho task lists is connected to one topic (many task lists can
// share a topic). The Agenda board then shows one card per topic, holding the
// tasks of the task lists connected to it; a task list left unconnected is not
// shown. A department with no topics keeps the old board: one card per task list.
// Stored in the "Agenda Topic Map" tab of the Roles Matrix sheet
// (lib/server/agendaSettings.ts). Nothing is written to Zoho.

export interface AgendaSettingsRow {
  /** A Tier 1 code. */
  dept: string;
  /** The topics in card order, one per line. */
  topics: string;
  /** One connection per line: "Task list → Topic". */
  links: string;
  /** "On" when the department's Agenda shows the project's Zoho forum updates (Dec 10, 2026, Mohammad). */
  forum?: string;
  by?: string;
  updated?: string;
}

export const LINK_SEP = ' → ';

export interface AgendaMap {
  topics: string[];
  /** [task list, topic] pairs, as saved. */
  links: [string, string][];
}

/** The task-list key used for matching: case and spacing ignored. */
export const listKey = (s: string): string => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();

const lines = (s: string): string[] => String(s || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

export function parseAgendaMap(row: AgendaSettingsRow | undefined | null): AgendaMap {
  if (!row) return { topics: [], links: [] };
  const topics: string[] = [];
  for (const t of lines(row.topics)) if (!topics.some((x) => listKey(x) === listKey(t))) topics.push(t);
  const links: [string, string][] = [];
  for (const l of lines(row.links)) {
    const i = l.lastIndexOf(LINK_SEP.trim());
    if (i <= 0) continue;
    const list = l.slice(0, i).trim();
    const topic = l.slice(i + 1).trim();
    const real = topics.find((t) => listKey(t) === listKey(topic));
    if (list && real && !links.some(([x]) => listKey(x) === listKey(list))) links.push([list, real]);
  }
  return { topics, links };
}

export const formatTopics = (topics: string[]): string => topics.join('\n');
export const formatLinks = (links: [string, string][]): string => links.map(([l, t]) => `${l}${LINK_SEP}${t}`).join('\n');

/** The department's map, or null when it has no topics (the board then shows one card per task list). */
export function agendaMapFor(rows: AgendaSettingsRow[], dept: string | null): AgendaMap | null {
  if (!dept) return null;
  const m = parseAgendaMap(rows.find((r) => r.dept === dept));
  return m.topics.length ? m : null;
}

/** The topic a task list is connected to, or '' when it isn't (not shown). */
export function topicOfList(map: AgendaMap, list: string): string {
  const k = listKey(list);
  const hit = map.links.find(([l]) => listKey(l) === k);
  return hit ? hit[1] : '';
}

/** Whether a department's Agendas show the projects' weekly Zoho forum updates (off unless switched on). */
export function forumOn(rows: AgendaSettingsRow[], dept: string | null): boolean {
  if (!dept) return false;
  return /^(on|yes|true|1)$/i.test(String(rows.find((r) => r.dept === dept)?.forum || '').trim());
}
