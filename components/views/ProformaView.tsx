'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { HDFM_URL } from '@/lib/types';
import type { ProformaFact, ProformaLine, ProformaMeta, ProformaMilestone, ProformaScenario, ProformaSection, ProformaSnapshot } from '@/lib/types';
import { useProforma } from '@/lib/hooks';
import { useDashboard } from '../DashboardContext';

/** Fallback when the model's scenario list couldn't be read (older API answer). */
const FALLBACK_CODES = ['77UNIV', '24COMM', '744BRO', '260WAS'];

/** "HD744BRO-Main" -> "744BRO". */
const modelCodeOf = (name: string): string =>
  String(name || '').replace(/^HD/i, '').split('-')[0].toUpperCase();

/** Sheet display string -> number: "$48,420,000" -> 48420000, "(1,200)" -> -1200, "–" -> 0. */
function num(s: string | undefined): number {
  const t = String(s ?? '').trim();
  if (!t || /^[-–—]$/.test(t)) return 0;
  const neg = /^\(.*\)$/.test(t) || t.startsWith('-');
  const n = parseFloat(t.replace(/[^0-9.]/g, ''));
  if (isNaN(n)) return 0;
  return neg ? -n : n;
}

const pct = (x: number) => (x >= 0.995 ? '100%' : x >= 0.1 ? `${Math.round(x * 100)}%` : `${(x * 100).toFixed(1)}%`);
const when = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
const day = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};
const time = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};
const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** "$30,000,000" -> "$30.0M", "$450,000" -> "$450K"; anything else unchanged. Tiles only (the full value is the tooltip). */
function shortMoney(v: string): string {
  if (!/^\(?-?\$/.test(v.trim())) return v;
  const n = num(v);
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e9) return `${sign}$${(a / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}K`;
  return v;
}

/** Scenario codes from the model's Scenario formula: loan letter + running number ("D.2"); "?" when the pair has no letter. */
const SCENARIO_CODE = /^([A-Z?])\.(\d+)$/;

/** Text in a scenario square: the code itself ("D.2"), else two initials for an older free-text name. */
const squareText = (name: string) => (SCENARIO_CODE.test(name) ? name : initials(name));

/** The project's scenarios grouped by loan letter (A, B, D…), each labelled with its loan pair
    ("D · Freddie → Freddie"). Names that aren't codes form one unlabelled group. */
function groupScenarios(list: ProformaScenario[]): { key: string; label: string; items: ProformaScenario[] }[] {
  const out: { key: string; label: string; items: ProformaScenario[] }[] = [];
  for (const s of list) {
    const m = SCENARIO_CODE.exec(s.name);
    const key = m ? m[1] : '';
    let g = out.find((x) => x.key === key);
    if (!g) {
      const pair = [s.inputs['Construction Loan'], s.inputs['Takeout Loan']].filter(Boolean).join(' → ');
      g = { key, label: key ? `${key}${pair ? ` · ${pair}` : ''}` : 'Other', items: [] };
      out.push(g);
    }
    g.items.push(s);
  }
  return out.sort((a, b) => (a.key || '~').localeCompare(b.key || '~'));
}

/** Two-letter badge for a scenario square: "Base" -> "BA", "Freddie (Merchants)" -> "FM". */
function initials(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 ]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Headline metrics, in this order; the rest of the model's metrics go in the facts line. */
const HEADLINE = ['IRR', 'MOIC', 'Profit', 'Exit Value', 'Stabilized Year NOI', 'Cash on Cash'];

/** Categorical slots for the segmented bars (globals.css --series-0..4); later parts fold into "Other". */
const SLOTS = 5;
const OTHER = 'Other';

type Unit = 'amount' | 'perGsf' | 'perUnit';
const UNITS: { key: Unit; label: string }[] = [{ key: 'amount', label: '$' }, { key: 'perGsf', label: '$/GSF' }, { key: 'perUnit', label: '$/Unit' }];

/** Sources & Uses from the HDFM master model. Top to bottom: a status line saying what the
    shared model is calculating right now; the project's scenarios as tier-style squares; a bar
    for the picked scenario with its one next step (switch the model to it, save a snapshot);
    headline metric tiles; a visual timeline; Uses, Construction Sources and Perm Sources side
    by side; and a read-only Compare of the live model and saved snapshots. Switching the model
    always asks first, because the HDFM is shared. */
export default function ProformaView() {
  const { project } = useDashboard();
  const pf = useProforma();
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState<{ code: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [creating, setCreating] = useState(false);
  /** The scenario picked with the squares, per project (a view choice; it doesn't change the model). */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const alive = useRef(true);
  const [ask, confirmDialog] = useConfirm();
  useEffect(() => () => { alive.current = false; }, []);

  const meta = pf.proforma;
  const code = modelCodeOf(project?.name ?? '');
  const modelCodes = meta?.scenarios?.length ? [...new Set(meta.scenarios.map((s) => s.code))] : FALLBACK_CODES;
  const inModel = modelCodes.includes(code);
  const isActive = !!meta && !!meta.code && meta.code === code;
  const allScenarios = (meta?.scenarios ?? []).filter((s) => s.code === code);
  const liveName = isActive ? meta?.scenarioName : undefined;
  // Only scenarios ticked "Website Live" (Client Input row 5) show here, plus the one the model is on.
  const scenarios = allScenarios.filter((s) => !s.name.startsWith('__') && (s.websiteLive !== false || same(s.name, liveName)));
  const order = (name: string) => {
    const i = scenarios.findIndex((s) => same(s.name, name));
    return i < 0 ? scenarios.length : i;
  };
  const snaps = (meta?.snapshots ?? []).filter((s) => s.code === code && scenarios.some((x) => same(x.name, s.name)))
    .sort((a, b) => order(a.name) - order(b.name));
  const pickedName = picked[code] ?? liveName ?? snaps[0]?.name ?? scenarios[0]?.name ?? '';
  const pickedScenario = scenarios.find((s) => same(s.name, pickedName));
  const pickedIsLive = same(pickedName, liveName);
  const pickedSnap = snaps.find((s) => same(s.name, pickedName));
  const snapOf = (name: string) => snaps.find((s) => same(s.name, name));

  // Columns of Compare: the live model (when it is on this project) and every saved snapshot.
  const views: View[] = [
    ...(isActive && meta ? [{ key: LIVE, name: liveName || meta.scenario || 'Live', live: true as const }] : []),
    ...snaps.filter((s) => !same(s.name, liveName)).map((s) => ({ key: viewKey(s), name: s.name, live: false as const, snap: s })),
  ];

  // Project facts (address, units, areas…) are the same across a project's scenarios; read them from the picked one.
  const details = (pickedScenario ?? scenarios[0])?.details ?? [];

  // Refresh skips the server's 60-second cache, then lets SWR pick up the fresh answer.
  const refresh = async () => {
    setRefreshing(true);
    try { await fetch('/api/proforma?fresh=1', { credentials: 'same-origin' }); } catch { /* the revalidation below reports errors */ }
    pf.refresh();
    setRefreshing(false);
  };

  const switchTo = async (s: ProformaScenario) => {
    const where = project?.name ?? s.code;
    const ok = await ask({
      title: `Switch the model to ${s.name}?`,
      detail: `${where} · ${s.summary || s.name}`,
      body: 'The HDFM is shared, so this changes the model for everyone using it, including the HDFM website and anyone with the sheet open. It recalculates in a few seconds.',
      confirm: 'Switch model',
    });
    if (!ok) return;
    setNote(null);
    setSwitching({ code: s.code, name: s.name });
    const res = await send('/api/proforma/activate', 'POST', { code: s.code, name: s.name });
    if (!res.ok) {
      setSwitching(null);
      setNote({ kind: 'error', text: res.error });
      return;
    }
    await waitForModel(s.code, s.name);
  };

  /** Show the live model for `code` and poll (skipping the cache) until it reports `name` and has recalculated. */
  const waitForModel = async (sCode: string, name: string) => {
    setSwitching({ code: sCode, name });
    setPicked((p) => ({ ...p, [sCode]: name }));
    const until = Date.now() + SWITCH_WAIT_MS;
    while (alive.current && Date.now() < until) {
      await sleep(SWITCH_POLL_MS);
      try {
        const r = await fetch('/api/proforma?fresh=1', { credentials: 'same-origin' });
        const m = r.ok ? ((await r.json()) as { proforma?: ProformaMeta }).proforma : undefined;
        if (m && m.code === sCode && same(m.scenarioName, name) && m.settled) break;
      } catch { /* keep polling */ }
    }
    if (!alive.current) return;
    pf.refresh();
    setSwitching(null);
    setNote(Date.now() < until
      ? { kind: 'ok', text: `The model is on ${name} now. Save a snapshot to keep these numbers for comparing.` }
      : { kind: 'warn', text: `The model is still recalculating ${name}. The numbers will update on their own shortly.` });
  };

  const saveSnap = async () => {
    if (!meta?.code || !meta.scenarioName) return;
    setSaving(true);
    setNote(null);
    const res = await send('/api/proforma/snapshots', 'POST', { code: meta.code, name: meta.scenarioName });
    if (alive.current) {
      setSaving(false);
      setNote(res.ok ? { kind: 'ok', text: `Saved a snapshot of ${meta.scenarioName}.` } : { kind: 'error', text: res.error });
      pf.refresh();
    }
  };

  const removeSnap = async (s: ProformaSnapshot) => {
    if (!(await ask({
      title: `Delete the snapshot of ${s.name}?`,
      detail: `Saved ${when(s.savedAt)}${s.savedBy ? ` by ${s.savedBy}` : ''}`,
      body: 'Its saved numbers are removed from Compare. The model itself isn’t changed.',
      confirm: 'Delete snapshot',
      danger: true,
    }))) return;
    const res = await send('/api/proforma/snapshots', 'DELETE', { code: s.code, name: s.name, savedAt: s.savedAt });
    if (!alive.current) return;
    setNote(res.ok ? { kind: 'ok', text: `Deleted the snapshot of ${s.name}.` } : { kind: 'error', text: res.error });
    pf.refresh();
  };

  const busy = refreshing || !!pf.validating;
  const canSave = isActive && !!meta?.scenarioName && !!meta?.settled && !switching && pf.source === 'live';
  const saveTitle = !meta?.settled ? 'The model is still recalculating.'
    : pf.source !== 'live' ? 'Snapshots can only be saved from the live model.'
    : `Save the live results of ${meta?.scenarioName ?? ''} to compare later`;

  // What the shared model is doing, in one line (replaces the old stacked banners).
  const status: { tone: 'ok' | 'away' | 'busy'; text: React.ReactNode } | null = !meta ? null
    : switching ? { tone: 'busy', text: <><b>Switching the model to {switching.name}…</b> The numbers update as soon as it has recalculated, usually within a few seconds.</> }
    : isActive && !meta.settled ? { tone: 'busy', text: <><b>The model is recalculating {meta.scenarioName || project?.name}.</b> These numbers may still change.</> }
    : { tone: isActive ? 'ok' : 'away', text: <>
        <b>The model is on {meta.project || meta.code}{meta.scenarioName ? ` · ${meta.scenarioName}` : ''}</b>
        <span className="pt-pf-status-meta">
          {' · '}{pf.source === 'sample' ? 'sample data' : 'live'}{pf.asOf ? ` · updated ${time(pf.asOf)}` : ''}
          {!isActive && inModel ? ' · it calculates one project at a time, so this project shows saved snapshots' : ''}
        </span>
      </> };

  let body: React.ReactNode;
  if (pf.status === 'loading' || pf.status === 'idle') body = <ProformaSkeleton />;
  else if (pf.status === 'error') body = <p className="pt-empty">Failed to load Sources &amp; Uses{pf.message ? `: ${pf.message}` : '.'}</p>;
  else if (!meta || !pf.data.length) body = <p className="pt-empty">No Sources &amp; Uses in the model.</p>;
  else if (!inModel) {
    body = (
      <p className="pt-empty">
        No proforma in the HDFM for this project. The model covers {modelCodes.join(', ')}.{' '}
        <a href={HDFM_URL} target="_blank" rel="noreferrer">Open the HDFM master model</a>
      </p>
    );
  } else {
    const shown = switching ? null
      : pickedIsLive ? { metrics: meta.metrics ?? [], timeline: meta.timeline, sections: pf.data }
      : pickedSnap ? { metrics: pickedSnap.metrics ?? [], timeline: pickedSnap.timeline, sections: pickedSnap.sections }
      : null;
    body = (
      <>
        {shown && <Results metrics={shown.metrics} timeline={shown.timeline} sections={shown.sections} />}
        {!shown && !switching && (
          <div className="pt-pf-pick-prompt">
            {pickedScenario
              ? <p>{pickedScenario.name} has no saved numbers yet. Switch the model to it to calculate them.</p>
              : <p>Pick one of {project?.name ?? 'this project'}&rsquo;s scenarios above to see its numbers.</p>}
          </div>
        )}
        {views.length > 1 && <Compare views={views} meta={meta} live={pf.data} scenarios={scenarios} />}
        {views.length === 1 && (
          <p className="pt-pf-muted pt-pf-compare-hint">Compare lines up two or more scenarios. Save a snapshot of another scenario to compare it with {views[0].name}.</p>
        )}
      </>
    );
  }

  const tagOf = (s: ProformaScenario): '' | 'live' | 'saved' => same(s.name, liveName) ? 'live' : snapOf(s.name) ? 'saved' : '';

  return (
    <section className="pt-card" id="project-proforma">
      <div className="pt-overview-head">
        <div>
          <h2 className="pt-h2">{project ? `${project.name} — Proforma` : 'Proforma'}</h2>
          <p className="pt-sub">
            Sources &amp; Uses from the HDFM master model
            {pf.status === 'ok' && pf.message && <span className="pt-warn"> · couldn&rsquo;t refresh, showing the last numbers</span>}
          </p>
        </div>
        <div className="pt-pf-actions">
          <button type="button" className="pt-print-btn" onClick={refresh} disabled={busy} aria-busy={busy}>
            {busy ? 'Refreshing…' : 'Refresh'}
          </button>
          <a className="pt-print-btn" href={HDFM_URL} target="_blank" rel="noreferrer">Open model</a>
        </div>
      </div>

      {status && (
        <div className={`pt-pf-status pt-pf-status-${status.tone}`} role="status" aria-live="polite">
          <i className="pt-pf-status-dot" aria-hidden="true" />
          <span>{status.text}</span>
        </div>
      )}

      {inModel && details.length > 0 && <ProjectFacts facts={details} />}

      {inModel && scenarios.length > 0 && meta && (
        <div className="pt-pf-scenario-row">
          <div className="pt-pf-row-label" id="pt-pf-scenario-label">Scenarios</div>
          <div className="pt-pf-squares" role="radiogroup" aria-labelledby="pt-pf-scenario-label">
            {groupScenarios(scenarios).map((g) => (
              <div key={g.key} className="pt-pf-sq-group" role="group" aria-label={g.label}>
                <div className="pt-pf-sq-group-label" title={g.label}>{g.label}</div>
                <div className="pt-pf-sq-group-row">
                  {g.items.map((s, i) => {
                    const tag = tagOf(s);
                    const on = same(s.name, switching && switching.code === code ? switching.name : pickedName);
                    return (
                      <button key={`${s.name}-${i}`} type="button" role="radio" aria-checked={on} disabled={!!switching}
                        className={`pt-square pt-pf-sq${on ? ' pt-square-on' : ''}${tag === 'live' ? ' pt-pf-sq-live' : ''}`}
                        title={`${s.name}${s.summary ? ` · ${s.summary}` : ''}${tag === 'live' ? ' · in the model now' : tag === 'saved' ? ' · saved snapshot' : ' · no saved numbers'}`}
                        aria-label={`${s.name}${tag === 'live' ? ', live' : tag === 'saved' ? ', saved' : ''}`}
                        onClick={() => { setNote(null); setPicked((p) => ({ ...p, [code]: s.name })); }}>
                        {squareText(s.name)}
                        {tag && <i className={`pt-pf-sq-dot pt-pf-sq-dot-${tag}`} aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="pt-pf-sq-group">
              <div className="pt-pf-sq-group-label">&nbsp;</div>
              <button type="button" className={`pt-square pt-square-blank pt-pf-sq-new${creating ? ' pt-square-on' : ''}`} onClick={() => setCreating((c) => !c)}
                aria-expanded={creating} disabled={!!switching} aria-label="New scenario" title="Make a new scenario for this project, starting from an existing one">
                +
              </button>
            </div>
          </div>
          <div className="pt-pf-legend-mini" aria-hidden="true">
            <span><i className="pt-pf-sq-dot pt-pf-sq-dot-live" /> In the model now</span>
            <span><i className="pt-pf-sq-dot pt-pf-sq-dot-saved" /> Saved snapshot</span>
          </div>
        </div>
      )}

      {inModel && meta && pickedScenario && !creating && (
        <div className={`pt-pf-context${pickedIsLive ? ' pt-pf-context-live' : ''}`}>
          <div className="pt-pf-context-text">
            <b>{pickedScenario.name}</b>
            <span className="pt-pf-context-state">
              {switching && same(switching.name, pickedScenario.name) ? 'switching…'
                : pickedIsLive ? `live${meta.settled ? '' : ', recalculating'}`
                : pickedSnap ? `saved snapshot from ${when(pickedSnap.savedAt)}${pickedSnap.savedBy ? ` by ${pickedSnap.savedBy}` : ''} · not live`
                : 'no saved numbers'}
            </span>
            {pickedScenario.summary && <span className="pt-pf-context-sum">{pickedScenario.summary}</span>}
          </div>
          <div className="pt-pf-context-actions">
            {pickedSnap && !pickedIsLive && (
              <button type="button" className="pt-pf-link" onClick={() => removeSnap(pickedSnap)}>Delete snapshot</button>
            )}
            {pickedIsLive ? (
              <button type="button" className="pt-print-btn pt-pf-primary" onClick={saveSnap} disabled={!canSave || saving} aria-busy={saving} title={saveTitle}>
                {saving ? 'Saving…' : pickedSnap ? 'Save snapshot again' : 'Save snapshot'}
              </button>
            ) : (
              <button type="button" className="pt-print-btn pt-pf-primary" onClick={() => switchTo(pickedScenario)} disabled={!!switching}
                title="Make this the model's active scenario (changes the model for everyone)">
                Switch model to {pickedScenario.name}
              </button>
            )}
          </div>
        </div>
      )}

      {creating && inModel && meta && (
        <NewScenario
          code={code}
          projectName={project?.name ?? code}
          scenarios={allScenarios}
          suggested={liveName ?? scenarios.find((s) => /^base$/i.test(s.name))?.name ?? scenarios[0]?.name ?? ''}
          onCancel={() => setCreating(false)}
          onCreated={(name) => { setCreating(false); setNote(null); pf.refresh(); if (name) void waitForModel(code, name); }}
          ask={ask}
        />
      )}
      {confirmDialog}
      {note && <div className={`pt-pf-note pt-pf-note-${note.kind}`} role={note.kind === 'error' ? 'alert' : 'status'}>{note.text}</div>}
      <div className={(busy || switching) && pf.status === 'ok' ? 'pt-pf-body pt-pf-busy' : 'pt-pf-body'}>{body}</div>
    </section>
  );
}

const LIVE = 'live';
const SWITCH_POLL_MS = 2000;
const SWITCH_WAIT_MS = 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const viewKey = (s: ProformaSnapshot) => `snap:${s.name.toLowerCase()}`;

interface Note { kind: 'ok' | 'warn' | 'error'; text: string }
type View = { key: string; name: string; live: true } | { key: string; name: string; live: false; snap: ProformaSnapshot };

<<<<<<< HEAD
=======
/** POST/DELETE JSON to one of the tab's write routes; the error text comes from the route. */
async function send(url: string, method: 'POST' | 'DELETE', body: unknown): Promise<{ ok: true; name?: string } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) return { ok: true, name: ((await r.json().catch(() => ({}))) as { name?: string }).name };
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: j.error || `Something went wrong (${r.status}).` };
  } catch {
    return { ok: false, error: 'The dashboard couldn\u2019t reach the server. Check your connection and try again.' };
  }
}
>>>>>>> origin/main

/** Read-only side-by-side view of the live model and the saved snapshots: returns, the scenario
    inputs from Client Input, and every Sources & Uses line. Picking columns here only changes
    this table; nothing in Compare touches the model. */
function Compare({ views, meta, live, scenarios }: { views: View[]; meta: ProformaMeta; live: ProformaSection[]; scenarios: ProformaScenario[] }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [diffOnly, setDiffOnly] = useState(false);
  const all = views.map((v) => v.live
    ? { key: v.key, name: v.name, tag: 'live', metrics: meta.metrics ?? [], sections: live }
    : { key: v.key, name: v.name, tag: `saved ${day(v.snap.savedAt)}`, metrics: v.snap.metrics ?? [], sections: v.snap.sections });
  const cols = all.filter((c) => !hidden.includes(c.key));
  const labels = <T,>(lists: T[][], label: (t: T) => string) => {
    const out: string[] = [];
    for (const l of lists) for (const t of l) if (!out.includes(label(t))) out.push(label(t));
    return out;
  };
  // Headline metrics first (IRR, MOIC, …), then the rest in sheet order.
  const rank = (l: string) => { const i = HEADLINE.findIndex((h) => same(h, l)); return i < 0 ? HEADLINE.length : i; };
  const metricRows = labels(cols.map((c) => c.metrics), (m) => m.label).map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  const inputOf = (c: typeof cols[number], l: string) => scenarios.find((s) => same(s.name, c.name))?.inputs[l] || '–';
  const inputRows = (meta.inputLabels ?? []).filter((l) => cols.some((c) => inputOf(c, l) !== '–'));
  const sectionTitles = labels(cols.map((c) => c.sections), (s) => s.title);
  const metric = (c: typeof cols[number], l: string) => c.metrics.find((m) => m.label === l)?.value || '–';
  const lineOf = (c: typeof cols[number], title: string, label: string) =>
    c.sections.find((s) => s.title === title)?.lines.find((x) => x.label === label);
  const differs = (vals: string[]) => new Set(vals).size > 1;
  const toggle = (k: string) => setHidden((h) => h.includes(k) ? h.filter((x) => x !== k) : [...h, k]);

  const row = (key: string, label: string, vals: string[], opts: { total?: boolean } = {}) => {
    const diff = cols.length > 1 && differs(vals);
    if (diffOnly && !diff && !opts.total) return null;
    return (
      <tr key={key} className={`${opts.total ? 'pt-pf-total' : ''}${diff ? ' pt-pf-cmp-diff' : ''}`}>
        <td className="pt-pf-sc-label">{label}</td>
        {vals.map((v, i) => <td key={i} className="pt-num">{v}</td>)}
      </tr>
    );
  };
  const group = (title: string) => <tr className="pt-pf-cmp-group"><td colSpan={cols.length + 1}>{title}</td></tr>;

  return (
    <div className="pt-pf-compare">
      <div className="pt-pf-compare-head">
        <h3 className="pt-pf-h3">Compare</h3>
        <span className="pt-pf-muted">Read only · Website Live scenarios · rows that differ are highlighted</span>
        <div className="pt-pf-chips">
          {all.map((c) => (
            <button key={c.key} type="button" className={`pt-print-btn pt-pf-chip${hidden.includes(c.key) ? '' : ' pt-pf-chip-on'}`}
              aria-pressed={!hidden.includes(c.key)} onClick={() => toggle(c.key)}>
              {c.name}
            </button>
          ))}
          <button type="button" className={`pt-print-btn pt-pf-chip${diffOnly ? ' pt-pf-chip-on' : ''}`} aria-pressed={diffOnly} onClick={() => setDiffOnly((x) => !x)}>
            Only differences
          </button>
        </div>
      </div>
      {cols.length === 0 ? <p className="pt-pf-muted">Pick at least one column.</p> : (
        <div className="pt-table-wrap">
          <table className="pt-table pt-pf-cmp">
            <thead>
              <tr>
                <th />
                {cols.map((c) => <th key={c.key} className="pt-num">{c.name}<span className="pt-pf-cmp-tag">{c.tag}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {metricRows.length > 0 && group('Returns')}
              {metricRows.map((l) => row(`m-${l}`, l, cols.map((c) => metric(c, l))))}
              {inputRows.length > 0 && group('Inputs')}
              {inputRows.map((l) => row(`i-${l}`, l, cols.map((c) => inputOf(c, l))))}
              {sectionTitles.map((title) => {
                const lines = labels(cols.map((c) => c.sections.find((s) => s.title === title)?.lines ?? []), (x) => x.label)
                  .filter((label) => cols.some((c) => { const x = lineOf(c, title, label); return !!x && (x.isTotal || num(x.amount) !== 0); }));
                return (
                  <Fragment key={`s-${title}`}>
                    {group(title)}
                    {lines.map((label) => row(`l-${title}-${label}`, label, cols.map((c) => lineOf(c, title, label)?.amount || '–'),
                      { total: cols.some((c) => lineOf(c, title, label)?.isTotal) }))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProformaSkeleton() {
  return (
    <div className="dash-skeleton" aria-label="Loading Sources & Uses">
      <div className="pt-pf-kpis">{HEADLINE.map((h) => <div key={h} className="pt-pf-skel pt-pf-skel-tile" />)}</div>
      <div className="pt-pf-skel pt-pf-skel-bar" />
      <div className="pt-pf-skel pt-pf-skel-bar" />
    </div>
  );
}

/** Short codes for the metric boxes' tier-style squares. */
const BADGE: Record<string, string> = { IRR: 'IRR', MOIC: 'MOIC', Profit: '$', 'Exit Value': 'EXIT', 'Stabilized Year NOI': 'NOI', 'Cash on Cash': 'CoC' };

/** The project's facts from Client Input (same for every scenario), as boxes at the top of the tab. */
function ProjectFacts({ facts }: { facts: ProformaFact[] }) {
  const get = (l: string) => facts.find((f) => same(f.label, l))?.value ?? '';
  const areas = ['Residential SF', 'Retail SF', 'Amenity/BOH SF'].filter(get).map((l) => `${l.replace(/ SF$/, '')} ${get(l)}`).join(' · ');
  const boxes = [
    { label: 'Address', value: get('Address'), wide: true },
    { label: 'Type', value: get('Type'), sub: get('Uses') },
    { label: 'Units', value: get('Units'), sub: get('Unit mix'), wide: true },
    { label: 'Gross SF', value: get('Gross SF'), sub: areas, wide: true },
    { label: 'Stories', value: get('Stories') },
    { label: 'Land area', value: get('Land area') },
  ].filter((b) => b.value);
  return (
    <dl className="pt-pf-project" aria-label="Project facts">
      {boxes.map((b) => (
        <div key={b.label} className={`pt-pf-fact${b.wide ? ' pt-pf-fact-wide' : ''}`}>
          <dt>{b.label}</dt>
          <dd>{b.value}</dd>
          {b.sub && <dd className="pt-pf-fact-sub" title={b.sub}>{b.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}

/** One scenario's results: metric boxes, timeline, Sources & Uses. */
function Results({ metrics, timeline, sections }: {
  metrics: ProformaFact[];
  timeline?: ProformaMilestone[];
  sections: ProformaSection[];
}) {
  const [showZero, setShowZero] = useState(false);
  const [unit, setUnit] = useState<Unit>('amount');
  const head = HEADLINE.map((h) => metrics.find((m) => same(m.label, h)) ?? { label: h, value: '' });
  const uses = sections.find((s) => /uses/i.test(s.title));
  const usesTotal = uses ? totalOf(uses) : 0;
  const sources = sections.filter((s) => s !== uses);
  const off = sources.filter((s) => Math.abs(totalOf(s) - usesTotal) > 1);
  const hiddenCount = sections.reduce((a, s) => a + s.lines.filter((l) => !l.isTotal && num(l.amount) === 0).length, 0);
  return (
    <>
      <div className="pt-pf-kpis">
        {head.map((m) => (
          <div key={m.label} className="pt-pf-kpi" title={m.value ? `${m.label}: ${m.value}` : m.label}>
            <span className={`pt-square pt-pf-kpi-sq${(BADGE[m.label] ?? '').length > 3 ? ' pt-pf-kpi-sq-long' : ''}`} aria-hidden="true">{BADGE[m.label] ?? initials(m.label)}</span>
            <span className="pt-pf-kpi-text">
              <span className="pt-pf-kpi-label">{m.label}</span>
              <span className="pt-pf-kpi-value">{m.value ? shortMoney(m.value) : '–'}</span>
            </span>
          </div>
        ))}
      </div>
      {(timeline?.length ?? 0) > 0 && <Timeline items={timeline!} />}
      <div className="pt-pf-su-head">
        <h3 className="pt-pf-h3">Sources &amp; Uses</h3>
        {uses && sources.length > 0 && (off.length === 0
          ? <span className="pt-pf-up">✓ Sources = Uses</span>
          : <span className="pt-pf-down">{off.map((s) => s.title).join(', ')} differ{off.length === 1 ? 's' : ''} from Uses</span>)}
        <div className="pt-pf-seg-btns" role="group" aria-label="Show amounts as">
          {UNITS.map((u) => (
            <button key={u.key} type="button" className={unit === u.key ? 'pt-pf-seg-on' : undefined} aria-pressed={unit === u.key} onClick={() => setUnit(u.key)}>{u.label}</button>
          ))}
        </div>
      </div>
      <div className="pt-pf-sections" style={{ gridTemplateColumns: `repeat(${Math.max(1, sections.length)}, minmax(0, 1fr))` }}>
        {sections.map((s) => <SectionBlock key={s.title} section={s} showZero={showZero} unit={unit} />)}
      </div>
      {hiddenCount > 0 && (
        <button type="button" className="pt-pf-link pt-pf-zero" onClick={() => setShowZero((x) => !x)}>
          {showZero ? 'Hide lines at $0' : `Show ${hiddenCount} line${hiddenCount === 1 ? '' : 's'} at $0`}
        </button>
      )}
    </>
  );
}

const totalOf = (s: ProformaSection) => {
  const t = s.lines.find((l) => l.isTotal);
  return t ? num(t.amount) : s.lines.reduce((a, l) => a + Math.max(0, num(l.amount)), 0);
};

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "Jul-2027" -> months since year 0; NaN when unreadable. */
function monthIndex(d: string): number {
  const m = /^([A-Za-z]{3})[A-Za-z]*[-\s]+(\d{4})$/.exec(d.trim());
  if (!m) return NaN;
  const i = MONTHS.indexOf(m[1].toLowerCase());
  return i < 0 ? NaN : Number(m[2]) * 12 + i;
}
const span = (months: number) => months >= 24 && months % 12 === 0 ? `${months / 12} yrs` : months >= 24 ? `${(months / 12).toFixed(1)} yrs` : `${months} mo`;

/** The model's milestones as a phase bar drawn to scale (one colour per phase, with its length and a
    Today marker), and the milestones listed underneath with the matching colour. */
function Timeline({ items }: { items: ProformaMilestone[] }) {
  const pts = items.map((m, i) => {
    const byDate = monthIndex(m.date || '');
    const byMonth = parseInt(String(m.month).replace(/[^0-9-]/g, ''), 10);
    return { ...m, i, label: m.label.replace(/\s*\(Month 0\)$/i, ''), at: byDate, rel: byMonth };
  });
  // Place milestones by date when every one has a date, else by the model's month number.
  const useDate = pts.every((p) => !isNaN(p.at));
  const pos = pts.map((p) => (useDate ? p.at : p.rel));
  const ok = pos.every((x) => !isNaN(x));
  const lo = ok ? Math.min(...pos) : 0;
  const hi = ok ? Math.max(...pos) : 0;
  const range = hi - lo;
  const now = new Date();
  const today = now.getFullYear() * 12 + now.getMonth();
  const todayAt = useDate && range > 0 && today >= lo && today <= hi ? ((today - lo) / range) * 100 : null;
  const slot = (i: number) => `pt-pf-seg-${i % SLOTS}`;
  return (
    <div className="pt-pf-tl" aria-label="Project timeline">
      {ok && range > 0 && (
        <div className="pt-pf-tl-track">
          {pts.slice(0, -1).map((p, i) => {
            const len = pos[i + 1] - pos[i];
            return (
              <div key={p.label} className={`pt-pf-tl-phase ${slot(i)}`} style={{ flexGrow: Math.max(len, 0), minWidth: len > 0 ? 4 : 2 }}
                title={`${p.label} → ${pts[i + 1].label}: ${span(len)}`}>
                {len / range >= 0.08 && <span>{span(len)}</span>}
              </div>
            );
          })}
          {todayAt !== null && <div className="pt-pf-tl-today" style={{ left: `${todayAt}%` }}><span>Today</span></div>}
        </div>
      )}
      <ol className="pt-pf-tl-list">
        {pts.map((p, i) => (
          <li key={p.label}>
            <i className={`pt-pf-sw ${i < pts.length - 1 ? slot(i) : 'pt-pf-tl-end'}`} />
            <span>
              <span className="pt-pf-tl-date">{p.date || '–'}</span>
              <span className="pt-pf-tl-label">{p.label}</span>
              <span className="pt-pf-tl-month">{p.month}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface Part { label: string; amount: number; share: number; slot: number }

/** One column of Sources & Uses: title + total, a segmented bar, a compact table. */
function SectionBlock({ section, showZero, unit }: { section: ProformaSection; showZero: boolean; unit: Unit }) {
  const totalLine = section.lines.find((l) => l.isTotal);
  const items = section.lines.filter((l) => !l.isTotal);
  const total = totalOf(section);
  const isSources = /sources/i.test(section.title);

  // Colour follows the line in sheet order: the first five non-zero lines get a slot, the rest fold into Other.
  const nonZero = items.filter((l) => num(l.amount) > 0);
  const parts: Part[] = nonZero.slice(0, SLOTS).map((l, i) => ({ label: l.label, amount: num(l.amount), share: total ? num(l.amount) / total : 0, slot: i }));
  const otherAmt = nonZero.slice(SLOTS).reduce((a, l) => a + num(l.amount), 0);
  if (otherAmt > 0) parts.push({ label: OTHER, amount: otherAmt, share: total ? otherAmt / total : 0, slot: -1 });
  const slotOf = new Map(parts.map((p) => [p.label, p.slot]));

  const shown = showZero ? items : items.filter((l) => num(l.amount) !== 0);
  const money = (x: number) => '$' + Math.round(x).toLocaleString('en-US');
  const val = (l: ProformaLine) => l[unit] || '–';
  const unitLabel = UNITS.find((u) => u.key === unit)!.label;

  return (
    <div className="pt-pf-section">
      <div className="pt-pf-section-head">
        <h4 className="pt-pf-section-title">{section.title}</h4>
        <span className="pt-pf-section-total">{totalLine?.amount || money(total)}</span>
      </div>
      {parts.length > 0 && (
        <div className="pt-pf-bar" role="img" aria-label={`${section.title}: ` + parts.map((p) => `${p.label} ${money(p.amount)} (${pct(p.share)})`).join(', ')}>
          {parts.map((p) => (
            <div key={p.label} className={`pt-pf-seg ${p.slot < 0 ? 'pt-pf-seg-other' : `pt-pf-seg-${p.slot}`}`} style={{ flexGrow: p.amount }}
              title={`${p.label}: ${money(p.amount)} (${pct(p.share)})`}>
              {p.share >= 0.12 && <span>{pct(p.share)}</span>}
            </div>
          ))}
        </div>
      )}
      <table className="pt-pf-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="pt-num">Share</th>
            {isSources && <th className="pt-num" title="Running total of the capital stack, from the model">Stack</th>}
            <th className="pt-num">{unitLabel}</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l, i) => {
            const amt = num(l.amount);
            const slot = slotOf.has(l.label) ? slotOf.get(l.label)! : amt > 0 ? -1 : null;
            return (
              <tr key={`${l.label}-${i}`}>
                <td>{slot !== null ? <i className={slot < 0 ? 'pt-pf-sw pt-pf-seg-other' : `pt-pf-sw pt-pf-seg-${slot}`} /> : <i className="pt-pf-sw" />}{l.label}</td>
                <td className="pt-num">{amt && total ? pct(amt / total) : '–'}</td>
                {isSources && <td className="pt-num">{l.pct || '–'}</td>}
                <td className="pt-num">{val(l)}</td>
              </tr>
            );
          })}
          {totalLine && (
            <tr className="pt-pf-total">
              <td>{totalLine.label}</td>
              <td className="pt-num">100%</td>
              {isSources && <td className="pt-num" />}
              <td className="pt-num">{val(totalLine)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** POST/DELETE JSON to one of the tab's write routes; the error text comes from the route. */
async function send(url: string, method: 'POST' | 'DELETE', body: unknown): Promise<{ ok: true; name?: string } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) return { ok: true, name: ((await r.json().catch(() => ({}))) as { name?: string }).name };
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: j.error || `Something went wrong (${r.status}).` };
  } catch {
    return { ok: false, error: 'The dashboard couldn\u2019t reach the server. Check your connection and try again.' };
  }
}


interface FormField { rowIndex: number; category: string; label: string; type: string; min: number | null; max: number | null; options: string[] | null }
type FormValue = string | boolean;

/** New scenario form: pre-filled from an existing scenario (the suggestion); saved by the dashboard as a new Client Input column, the way the HDFM's own save does it. */
function NewScenario({ code, projectName, scenarios, suggested, onCancel, onCreated, ask }: {
  code: string;
  projectName: string;
  scenarios: ProformaScenario[];
  suggested: string;
  onCancel: () => void;
  onCreated: (name: string) => void;
  ask: Ask;
}) {
  const [from, setFrom] = useState(suggested);
  const [fields, setFields] = useState<FormField[] | null>(null);
  const [base, setBase] = useState<Record<string, FormValue>>({});
  const [values, setValues] = useState<Record<string, FormValue>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!from) return;
    let live = true;
    setFields(null);
    setError('');
    fetch(`/api/proforma/scenarios?code=${encodeURIComponent(code)}&from=${encodeURIComponent(from)}`, { credentials: 'same-origin' })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { fields?: FormField[]; values?: Record<string, FormValue>; error?: string };
        if (!live) return;
        if (!r.ok || !j.fields) { setError(j.error || `Couldn\u2019t load the model\u2019s inputs (${r.status}).`); setFields([]); return; }
        setFields(j.fields);
        setBase(j.values ?? {});
        setValues(j.values ?? {});
      })
      .catch(() => { if (live) { setError('The dashboard couldn\u2019t reach the server.'); setFields([]); } });
    return () => { live = false; };
  }, [code, from]);

  const changed = Object.keys(values).filter((k) => values[k] !== base[k]).length;
  const groups: [string, FormField[]][] = [];
  for (const f of fields ?? []) {
    const g = groups.find(([c]) => c === f.category);
    if (g) g[1].push(f); else groups.push([f.category, [f]]);
  }
  const set = (k: string, v: FormValue) => setValues((o) => ({ ...o, [k]: v }));

  const create = async () => {
    if (!(await ask({
      title: `Create a new scenario for ${projectName}?`,
      detail: `${projectName} · ${changed} input${changed === 1 ? '' : 's'} changed from ${from}`,
      body: 'It is added to the HDFM as a new column next to this project\u2019s other scenarios and becomes the model\u2019s active scenario. The model names it from its loans (for example D.6). The HDFM is shared, so this changes the model for everyone using it.',
      confirm: 'Create and make active',
    }))) return;
    setBusy(true);
    setError('');
    const res = await send('/api/proforma/scenarios', 'POST', { code, values });
    setBusy(false);
    if (res.ok) onCreated(res.name || ''); else setError(res.error);
  };

  return (
    <div className="pt-pf-new" role="region" aria-label="New scenario">
      <div className="pt-pf-new-head">
        <label>Start from
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {scenarios.map((s, i) => <option key={`${s.name}-${i}`} value={s.name}>{s.name}</option>)}
          </select>
        </label>
        <span className="pt-pf-new-meta">
          {fields === null ? 'Loading the model\u2019s inputs…' : `Suggested inputs from ${from}${changed ? ` · ${changed} changed` : ''}`}
          {changed > 0 && <> · <button type="button" className="pt-pf-link" onClick={() => setValues(base)}>Reset</button></>}
        </span>
      </div>
      {error && <p className="pt-pf-note pt-pf-note-error" role="alert">{error}</p>}
      {fields && fields.length > 0 && (
        <div className="pt-pf-new-groups">
          {groups.map(([cat, list]) => (
            <fieldset key={cat} className="pt-pf-new-group">
              <legend>{cat}</legend>
              {list.map((f) => {
                const k = String(f.rowIndex);
                const v = values[k];
                const dirty = v !== base[k];
                const n = typeof v === 'string' && v !== '' ? parseFloat(v.replace(/,/g, '')) : NaN;
                const out = !isNaN(n) && ((f.min !== null && n < f.min) || (f.max !== null && n > f.max));
                return (
                  <label key={k} className={`pt-pf-new-field${dirty ? ' pt-pf-new-dirty' : ''}${f.type === 'yesno' ? ' pt-pf-new-check' : ''}`}>
                    {f.type === 'yesno' ? (
                      <><input type="checkbox" checked={v === true} onChange={(e) => set(k, e.target.checked)} /> {f.label}</>
                    ) : (
                      <>
                        <span>{f.label}{f.type === 'percentage' ? ' (%)' : f.type === 'currency' ? ' ($)' : ''}</span>
                        {f.type === 'dropdown' && f.options ? (
                          <select value={String(v ?? '')} onChange={(e) => set(k, e.target.value)}>
                            {!f.options.includes(String(v ?? '')) && <option value={String(v ?? '')}>{String(v ?? '') || '–'}</option>}
                            {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        ) : (
                          <input
                            type={f.type === 'monthyear' ? 'month' : 'text'}
                            inputMode={['percentage', 'currency', 'number'].includes(f.type) ? 'decimal' : undefined}
                            value={String(v ?? '')}
                            onChange={(e) => set(k, e.target.value)}
                            aria-invalid={out}
                          />
                        )}
                        {out && <em className="pt-pf-new-warn">Outside {f.min ?? '…'}–{f.max ?? '…'}</em>}
                      </>
                    )}
                  </label>
                );
              })}
            </fieldset>
          ))}
        </div>
      )}
      <div className="pt-pf-new-actions">
        <button type="button" className="pt-print-btn" onClick={create} disabled={!fields?.length || busy} aria-busy={busy}>
          {busy ? 'Creating… (the model saves it, about 20 s)' : 'Create and make active'}
        </button>
        <button type="button" className="pt-print-btn" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </div>
  );
}

interface ConfirmOpts { title: string; detail?: string; body: string; confirm: string; danger?: boolean }
type Ask = (o: ConfirmOpts) => Promise<boolean>;

/** An in-page confirm dialog (instead of the browser's plain popup). `ask` resolves true on confirm. */
function useConfirm(): [Ask, React.ReactNode] {
  const [req, setReq] = useState<(ConfirmOpts & { done: (ok: boolean) => void }) | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (req && d && !d.open) d.showModal();
  }, [req]);
  const ask: Ask = (o) => new Promise((resolve) => setReq({ ...o, done: resolve }));
  const close = (ok: boolean) => {
    ref.current?.close();
    req?.done(ok);
    setReq(null);
  };
  const node = req ? (
    <dialog ref={ref} className="pt-dialog" aria-labelledby="pt-dialog-title"
      onCancel={(e) => { e.preventDefault(); close(false); }}
      onClick={(e) => { if (e.target === e.currentTarget) close(false); }}>
      <div className="pt-dialog-box">
        <h3 id="pt-dialog-title" className="pt-dialog-title">{req.title}</h3>
        {req.detail && <p className="pt-dialog-detail">{req.detail}</p>}
        <p className="pt-dialog-body">{req.body}</p>
        <div className="pt-dialog-actions">
          <button type="button" className="pt-print-btn" onClick={() => close(false)} autoFocus>Cancel</button>
          <button type="button" className={`pt-dialog-go${req.danger ? ' pt-dialog-danger' : ''}`} onClick={() => close(true)}>{req.confirm}</button>
        </div>
      </div>
    </dialog>
  ) : null;
  return [ask, node];
}

