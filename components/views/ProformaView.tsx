'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { HDFM_URL } from '@/lib/types';
import type { ProformaFact, ProformaMeta, ProformaMilestone, ProformaScenario, ProformaSection, ProformaSnapshot } from '@/lib/types';
import { area as d3area, curveMonotoneX, line as d3line } from 'd3';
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


/** The Proforma tab, kept simple. Top to bottom: project facts; the project's scenarios as
    tier-style squares; a bar for the picked scenario with its one next step (switch the model to
    it, save a snapshot); then boxes for Results (with the Schedule inside), Sources & Uses (cards) and Compare
    (read-only cards). Switching the model always asks first, because the HDFM is shared. */
export default function ProformaView() {
  const { project } = useDashboard();
  const pf = useProforma();
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState<{ code: string; name: string } | null>(null);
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

  /** Each pick gets a number, so a newer pick stops an older one's waiting. */
  const pickRun = useRef(0);

  /** Picking a scenario: show its saved numbers at once, switch the model to it (no confirm,
      Aldeeri's call, Dec 7), and load the live numbers underneath once the model has them. */
  const pick = async (s: ProformaScenario) => {
    setNote(null);
    setPicked((p) => ({ ...p, [s.code]: s.name }));
    if (same(s.name, liveName) && meta?.settled) return;
    const run = ++pickRun.current;
    setSwitching({ code: s.code, name: s.name });
    const res = await send('/api/proforma/activate', 'POST', { code: s.code, name: s.name });
    if (run !== pickRun.current) return;
    if (!res.ok) {
      setSwitching(null);
      setNote({ kind: 'error', text: res.error });
      return;
    }
    await waitForModel(s.code, s.name, run);
  };

  /** Poll the model (skipping the cache) until it reports `name`, has recalculated, and two reads in a row agree. */
  const waitForModel = async (sCode: string, name: string, run = ++pickRun.current) => {
    setSwitching({ code: sCode, name });
    setPicked((p) => ({ ...p, [sCode]: name }));
    const until = Date.now() + SWITCH_WAIT_MS;
    let last = '';
    let done = false;
    while (alive.current && run === pickRun.current && Date.now() < until) {
      await sleep(SWITCH_POLL_MS);
      try {
        const r = await fetch('/api/proforma?fresh=1', { credentials: 'same-origin' });
        const d = r.ok ? ((await r.json()) as { rows?: unknown; proforma?: ProformaMeta }) : undefined;
        const m = d?.proforma;
        if (m && m.code === sCode && same(m.scenarioName, name) && m.settled) {
          const key = JSON.stringify([d?.rows, m.metrics, m.timeline]);
          if (key === last) { done = true; break; }
          last = key;
        }
      } catch { /* keep polling */ }
    }
    if (!alive.current || run !== pickRun.current) return;
    pf.refresh();
    setSwitching(null);
    if (!done) setNote({ kind: 'warn', text: `The model is taking longer than usual with ${name}. The numbers will update on their own.` });
  };

  const busy = refreshing || !!pf.validating;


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
    const loadingHere = !!switching && switching.code === code;
    const shown = loadingHere
      ? { metrics: pickedSnap?.metrics ?? [], timeline: undefined, sections: [] as ProformaSection[] }
      : pickedIsLive ? { metrics: meta.metrics ?? [], timeline: meta.timeline, sections: pf.data }
      : pickedSnap ? { metrics: pickedSnap.metrics ?? [], timeline: pickedSnap.timeline, sections: pickedSnap.sections }
      : null;
    body = (
      <>
        {shown && <Results metrics={shown.metrics} timeline={shown.timeline} sections={shown.sections} loading={loadingHere ? pickedName : ''} />}
        {!shown && (
          <div className="pt-pf-pick-prompt">
            {pickedScenario
              ? <p>{pickedScenario.name} has no saved numbers yet. Pick it to load it from the model.</p>
              : <p>Pick one of {project?.name ?? 'this project'}&rsquo;s scenarios above to see its numbers.</p>}
          </div>
        )}
        {!loadingHere && views.length > 1 && <Compare views={views} meta={meta} scenarios={scenarios} />}
        {!loadingHere && views.length === 1 && (
          <p className="pt-pf-muted pt-pf-compare-hint">Compare fills in after the nightly update at midnight US Eastern.</p>
        )}
      </>
    );
  }


  return (
    <section className="pt-card" id="project-proforma">
      <div className="pt-overview-head">
        <div>
          <h2 className="pt-h2">{project ? `${project.name} — Proforma` : 'Proforma'}</h2>
          <p className="pt-sub">
            Numbers from the HDFM model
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


      {inModel && details.length > 0 && <ProjectFacts facts={details} />}

      {inModel && scenarios.length > 0 && meta && (
        <div className="pt-pf-scenario-row">
          <div className="pt-pf-row-label" id="pt-pf-scenario-label">Scenarios</div>
          <div className="pt-pf-squares" role="radiogroup" aria-labelledby="pt-pf-scenario-label">
            <button type="button" className={`pt-square pt-square-blank pt-pf-sq-new${creating ? ' pt-square-on' : ''}`} onClick={() => setCreating((c) => !c)}
              aria-expanded={creating} aria-label="New scenario" title="Make a new scenario for this project, starting from an existing one">
              +
            </button>
            {[...scenarios.filter((s) => !same(s.name, pickedName)), ...scenarios.filter((s) => same(s.name, pickedName))].map((s) => {
              const on = same(s.name, pickedName);
              const isLive = same(s.name, liveName);
              /* The picked square takes the highlight the moment it is clicked; the old live one
                 drops it at once (Aldeeri, Dec 7). Its dot pulses until the model has switched. */
              const loading = on && (!isLive || (!!switching && same(switching.name, s.name)));
              return (
                <Fragment key={s.name}>
                  <button type="button" role="radio" aria-checked={on}
                    className={`pt-square pt-pf-sq${on ? ' pt-square-on pt-pf-sq-picked pt-pf-sq-live' : ''}`}
                    title={`${s.name}${s.summary ? ` · ${s.summary}` : ''}${on && !loading ? ' · in the model now' : ''}${loading ? ' · switching the model' : ''}`}
                    aria-label={`${s.name}${on && !loading ? ', in the model now' : ''}${loading ? ', switching the model' : ''}`}
                    onClick={() => { if (!(on && isLive)) void pick(s); }}>
                    {squareText(s.name)}
                    {on && <i className={`pt-pf-sq-dot pt-pf-sq-dot-live${loading ? ' pt-pf-sq-dot-wait' : ''}`} aria-hidden="true" />}
                  </button>
                  {on && (
                    <div className="pt-pf-sq-desc">
                      <span className="pt-pf-sq-desc-top">
                        <b>{s.name}</b>
                        <span className="pt-pf-sq-desc-state">{loading ? 'Switching the model…' : 'In the model now'}</span>
                      </span>
                      {s.summary && (
                        <span className="pt-pf-sq-desc-tags">
                          {s.summary.split(' · ').filter(Boolean).map((t) => <span key={t} className="pt-pf-tag">{t}</span>)}
                        </span>
                      )}
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          <div className="pt-pf-legend-mini" aria-hidden="true">
            <span><i className="pt-pf-sq-dot pt-pf-sq-dot-live" /> In the model now</span>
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
      <div className={busy && !switching && pf.status === 'ok' ? 'pt-pf-body pt-pf-busy' : 'pt-pf-body'}>{body}</div>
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


/** Read only: one card per scenario with the headline numbers. The best number in each row is
    green. Nothing here changes the model. */
function Compare({ views, meta, scenarios }: { views: View[]; meta: ProformaMeta; scenarios: ProformaScenario[] }) {
  const cards = views.map((v) => ({
    key: v.key, name: v.name, live: v.live,
    summary: scenarios.find((s) => same(s.name, v.name))?.summary ?? '',
    metrics: v.live ? meta.metrics ?? [] : v.snap.metrics ?? [],
  }));
  const value = (c: typeof cards[number], l: string) => c.metrics.find((m) => same(m.label, l))?.value ?? '';
  const best: Record<string, number> = {};
  for (const l of HEADLINE) {
    const nums = cards.map((c) => value(c, l)).filter((v) => v && !/^[-–—]$/.test(v.trim())).map(num);
    if (nums.length > 1 && new Set(nums).size > 1) best[l] = Math.max(...nums);
  }
  // One number on the chart at a time (Aldeeri, Dec 7): clicking a row swaps the chart to it.
  const togglePick = (l: string) => setPicked([l]);
  const [picked, setPicked] = useState<string[]>(['IRR']);
  return (
    <Box id="compare" title="Compare" note="click a row to chart it · the best number in each row is green">
      <CompareChart picked={picked} rows={cards.map((c) => ({ key: c.key, name: c.name, live: c.live, values: Object.fromEntries(HEADLINE.map((l) => [l, value(c, l)])) }))} />
      <div className="pt-pf-cmp-cards">
        {cards.map((c) => (
          <div key={c.key} className={`pt-pf-cmp-card${picked[0] in best && num(value(c, picked[0])) === best[picked[0]] && !!value(c, picked[0]) ? ' pt-pf-cmp-winner' : ''}`}>
            <div className="pt-pf-cmp-card-head">
              <span className={`pt-square pt-pf-sq${c.live ? ' pt-pf-sq-live' : ''}`} aria-hidden="true">{squareText(c.name)}</span>
              <span className="pt-pf-cmp-card-name">
                <b>{c.name}</b>
                <span className="pt-pf-muted">{c.live ? 'In the model now' : 'Saved'}</span>
                {picked[0] in best && !!value(c, picked[0]) && num(value(c, picked[0])) === best[picked[0]] && <span className="pt-pf-cmp-win-tag">★ Best {plain(picked[0]).toLowerCase()}</span>}
              </span>
            </div>
            {c.summary && <p className="pt-pf-cmp-card-sum" title={c.summary}>{c.summary}</p>}
            <dl className="pt-pf-cmp-card-rows">
              {HEADLINE.map((l) => {
                const v = value(c, l);
                const isBest = l in best && !!v && num(v) === best[l];
                const on = picked.includes(l);
                return (
                  <div key={l} role="button" tabIndex={0} aria-pressed={on} title={`${l}: click to show it on the chart`}
                    className={`pt-pf-cmp-row${isBest ? ' pt-pf-cmp-best' : ''}${on ? ' pt-pf-cmp-row-on' : ''}`}
                    style={on ? ({ '--pf-row': lineColor(l) } as React.CSSProperties) : undefined}
                    onClick={() => togglePick(l)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePick(l); } }}>
                    <dt>{plain(l)}</dt>
                    <dd>{v ? shortMoney(v) : '–'}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ))}
      </div>
    </Box>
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

/** Unit of each headline number, so lines that share a unit can share a real-value axis. */
const UNIT: Record<string, '%' | 'x' | '$'> = { IRR: '%', 'Cash on Cash': '%', MOIC: 'x', Profit: '$', 'Exit Value': '$', 'Stabilized Year NOI': '$' };
const LINE_COLORS = ['#2f6fbd', '#3d9970', '#d9822b', '#800020', '#7b61c4', '#4a9bb5'];
const lineColor = (l: string) => LINE_COLORS[HEADLINE.indexOf(l) % LINE_COLORS.length];
const isBlank = (v: string | undefined) => !v || /^[-–—]$/.test(v.trim());
const tickText = (n: number, unit: string) =>
  unit === '%' ? `${+n.toFixed(1)}%` : unit === 'x' ? `${+n.toFixed(2)}x` : unit === '$' ? shortMoney(`$${Math.round(n)}`) : `${Math.round(n)}`;

/** One line chart across the scenarios (Aldeeri, Dec 7): x = the scenarios, spread over the whole
    Compare box; y = the one number picked by clicking its row in the cards. Smooth line, soft fill,
    best scenario in green. */
function CompareChart({ rows, picked }: { rows: { key: string; name: string; live: boolean; values: Record<string, string> }[]; picked: string[] }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(320, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const label = picked.find((l) => rows.some((r) => !isBlank(r.values[l])));
  if (!label) return <div className="pt-pf-chart" ref={wrap}><p className="pt-pf-muted pt-pf-chart-empty">Click a row in the cards below to chart it</p></div>;
  const color = lineColor(label);
  const unit = UNIT[label] ?? '';
  const vals = rows.map((r) => (isBlank(r.values[label]) ? NaN : num(r.values[label])));
  const known = vals.filter((n) => !isNaN(n));
  const bestVal = Math.max(...known);
  const bestIdx = vals.indexOf(bestVal);
  const lowIdx = vals.indexOf(Math.min(...known));
  let lo = Math.min(...known), hi = bestVal;
  const pad = (hi - lo) * 0.25 || Math.abs(hi) * 0.1 || 1;
  lo -= pad; hi += pad * 0.9;
  const H = 150, L = 52, R = 20, T = 26, B = 24, IN = 40;
  const x = (i: number) => (rows.length === 1 ? (L + width - R) / 2 : L + IN + (i * (width - L - R - 2 * IN)) / (rows.length - 1));
  const y = (v: number) => T + ((hi - v) * (H - T - B)) / (hi - lo);
  const pts = vals.map((v, i) => [x(i), v] as [number, number]).filter(([, v]) => !isNaN(v));
  const path = d3line<[number, number]>().x((p) => p[0]).y((p) => y(p[1])).curve(curveMonotoneX)(pts) ?? '';
  const fill = d3area<[number, number]>().x((p) => p[0]).y0(H - B).y1((p) => y(p[1])).curve(curveMonotoneX)(pts) ?? '';
  const ticks = [lo + (hi - lo) * 0.15, (lo + hi) / 2, hi - (hi - lo) * 0.15];
  const gid = `pf-grad-${label.replace(/\W/g, '')}`;
  const shown = (i: number) => shortMoney(rows[i].values[label]);
  return (
    <div className="pt-pf-chart" ref={wrap}>
      <div className="pt-pf-chart-head">
        <span className="pt-pf-chart-title"><i style={{ background: color }} aria-hidden="true" />{plain(label)}</span>
        {known.length > 1 && (
          <span className="pt-pf-chart-pills">
            <span className="pt-pf-chart-best">★ Winner: <b>{rows[bestIdx].name}</b> · {shown(bestIdx)}</span>
            <span className="pt-pf-chart-range">Lowest: {rows[lowIdx].name} · {shown(lowIdx)}</span>
          </span>
        )}
      </div>
      <svg width={width} height={H} role="img" aria-label={`${plain(label)} by scenario`}>
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.22} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={width - R} y1={y(t)} y2={y(t)} className="pt-pf-chart-grid" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="pt-pf-chart-tick">{tickText(t, unit)}</text>
          </g>
        ))}
        {rows.map((r, i) => (
          <g key={r.key}>
            <line x1={x(i)} x2={x(i)} y1={T - 6} y2={H - B} className="pt-pf-chart-guide" />
            <text x={x(i)} y={H - 6} textAnchor="middle" className={`pt-pf-chart-x${r.live ? ' pt-pf-chart-x-live' : ''}`}>{r.name}{r.live ? ' · now' : ''}</text>
          </g>
        ))}
        <path d={fill} fill={`url(#${gid})`} />
        <path d={path} fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" />
        {vals.map((v, i) => {
          if (isNaN(v)) return null;
          const best = i === bestIdx && known.length > 1;
          const c = best ? 'var(--color-good, #3d9970)' : color;
          return (
            <g key={i}>
              {best && <circle cx={x(i)} cy={y(v)} r={11} fill={c} opacity={0.16} />}
              <circle cx={x(i)} cy={y(v)} r={best ? 6 : 4.5} fill={best ? c : 'var(--color-panel, #fff)'} stroke={c} strokeWidth={2.5}>
                <title>{`${rows[i].name} · ${label}: ${rows[i].values[label]}`}</title>
              </circle>
              <text x={x(i)} y={y(v) - (best ? 14 : 11)} textAnchor="middle" className="pt-pf-chart-val" fill={c}>{best ? `★ ${shown(i)}` : shown(i)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Plain names for the metric boxes (the model's own name is the tooltip). */
const PLAIN: Record<string, string> = {
  IRR: 'Yearly return', MOIC: 'Money back', Profit: 'Profit', 'Exit Value': 'Sale price',
  'Stabilized Year NOI': 'Yearly income', 'Cash on Cash': 'Cash return',
};
const plain = (label: string) => PLAIN[label] ?? label;

/** Plain names for the Sources & Uses cards. */
function cardTitle(title: string): string {
  if (/uses/i.test(title)) return 'What it costs';
  if (/constr/i.test(title)) return 'Who pays during construction';
  if (/perm|takeout/i.test(title)) return 'Who pays after construction';
  return title;
}

/** One scenario's results: metric boxes, schedule, Sources & Uses cards, each in its own box. */
function Results({ metrics, timeline, sections, loading = '' }: {
  metrics: ProformaFact[];
  timeline?: ProformaMilestone[];
  sections: ProformaSection[];
  /** Name of the scenario being loaded from the model: the metrics show its saved numbers (if any) and the rest shows loading. */
  loading?: string;
}) {
  const head = HEADLINE.map((h) => metrics.find((m) => same(m.label, h)) ?? { label: h, value: '' });
  return (
    <>
      <Box id="results" title="Results" note={loading && metrics.length > 0 ? 'saved numbers until the model is ready' : undefined}>
        <div className="pt-pf-kpis">
          {head.map((m) => (
            <div key={m.label} className="pt-pf-kpi" title={m.value ? `${m.label}: ${m.value}` : m.label}>
              <span className={`pt-square pt-pf-kpi-sq${(BADGE[m.label] ?? '').length > 3 ? ' pt-pf-kpi-sq-long' : ''}`} aria-hidden="true">{BADGE[m.label] ?? initials(m.label)}</span>
              <span className="pt-pf-kpi-text">
                <span className="pt-pf-kpi-label">{plain(m.label)}</span>
                <span className="pt-pf-kpi-value">{m.value ? shortMoney(m.value) : loading ? <i className="pt-pf-shimmer pt-pf-shimmer-val" aria-label="Loading" /> : '–'}</span>
              </span>
            </div>
          ))}
        </div>
        {/* The Schedule sits inside Results, so minimizing Results hides it too (Aldeeri, Dec 7). */}
        {loading ? (
          <div className="pt-pf-subsection" aria-busy="true">
            <h4 className="pt-pf-subtitle">Schedule</h4>
            <div className="pt-pf-shimmer" />
          </div>
        ) : (timeline?.length ?? 0) > 0 && (
          <div className="pt-pf-subsection">
            <h4 className="pt-pf-subtitle">Schedule</h4>
            <Timeline items={timeline!} />
          </div>
        )}
      </Box>
      {loading && (
        <>
          <LoadingBox title="Sources & Uses" name={loading} tall />
          <LoadingBox title="Compare" name={loading} />
        </>
      )}
      {!loading && <Box id="su" title="Sources & Uses">
        <div className="pt-pf-sections" style={{ gridTemplateColumns: `repeat(${Math.max(1, sections.length)}, minmax(0, 1fr))` }}>
          {sections.map((sec) => <SectionCard key={sec.title} section={sec} />)}
        </div>
      </Box>}
    </>
  );
}

/** A section box with a minimize/expand toggle in its title (Aldeeri, Dec 7). The choice is remembered in this browser. */
function Box({ id, title, note, children }: { id: string; title: string; note?: string; children: React.ReactNode }) {
  const key = `pt-pf-open-${id}`;
  const [open, setOpen] = useState(true);
  useEffect(() => { try { if (localStorage.getItem(key) === '0') setOpen(false); } catch { /* private mode */ } }, [key]);
  const toggle = () => setOpen((o) => {
    try { localStorage.setItem(key, o ? '0' : '1'); } catch { /* private mode */ }
    return !o;
  });
  return (
    <div className={`pt-pf-box${open ? '' : ' pt-pf-box-closed'}`}>
      <h3 className="pt-pf-box-title">
        <button type="button" className="pt-pf-box-toggle" onClick={toggle} aria-expanded={open} aria-controls={`pt-pf-box-${id}`}>
          <span className="pt-pf-chev" aria-hidden="true">{open ? '\u25BE' : '\u25B8'}</span>
          <span>{title}</span>
          {note && open && <span className="pt-pf-muted"> · {note}</span>}
          <span className="pt-pf-box-hint">{open ? 'Minimize' : 'Expand'}</span>
        </button>
      </h3>
      {open && <div id={`pt-pf-box-${id}`}>{children}</div>}
    </div>
  );
}

/** A box that is waiting for the model: its title, a calm shimmer, and what it is waiting for. */
function LoadingBox({ title, name, tall }: { title: string; name: string; tall?: boolean }) {
  return (
    <div className="pt-pf-box pt-pf-loading" aria-busy="true">
      <h3 className="pt-pf-box-title">{title}</h3>
      <div className={`pt-pf-shimmer${tall ? ' pt-pf-shimmer-tall' : ''}`} />
      <p className="pt-pf-muted pt-pf-loading-text"><i className="pt-pf-spin" aria-hidden="true" /> Loading {name} from the model…</p>
    </div>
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
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface Part { label: string; amount: number; share: number; slot: number }

/** One Sources & Uses card: plain title, the total in big type, a coloured bar, and each line with its amount. Lines at $0 are left out. */
function SectionCard({ section }: { section: ProformaSection }) {
  const totalLine = section.lines.find((l) => l.isTotal);
  const items = section.lines.filter((l) => !l.isTotal && num(l.amount) > 0);
  const total = totalOf(section);
  const money = (x: number) => '$' + Math.round(x).toLocaleString('en-US');

  // Colour follows the line in sheet order: the first five lines get a slot, the rest fold into Other.
  const parts: Part[] = items.slice(0, SLOTS).map((l, i) => ({ label: l.label, amount: num(l.amount), share: total ? num(l.amount) / total : 0, slot: i }));
  const otherAmt = items.slice(SLOTS).reduce((a, l) => a + num(l.amount), 0);
  if (otherAmt > 0) parts.push({ label: OTHER, amount: otherAmt, share: total ? otherAmt / total : 0, slot: -1 });
  const slotOf = new Map(parts.map((p) => [p.label, p.slot]));

  return (
    <div className="pt-pf-section" title={section.title}>
      <h4 className="pt-pf-section-title">{cardTitle(section.title)}</h4>
      <div className="pt-pf-section-total">{shortMoney(totalLine?.amount || money(total))}</div>
      {parts.length > 0 && (
        <div className="pt-pf-bar" role="img" aria-label={`${section.title}: ` + parts.map((p) => `${p.label} ${money(p.amount)} (${pct(p.share)})`).join(', ')}>
          {parts.map((p) => (
            <div key={p.label} className={`pt-pf-seg ${p.slot < 0 ? 'pt-pf-seg-other' : `pt-pf-seg-${p.slot}`}`} style={{ flexGrow: p.amount }}
              title={`${p.label}: ${money(p.amount)} (${pct(p.share)})`} />
          ))}
        </div>
      )}
      <ul className="pt-pf-card-lines">
        {items.map((l, i) => {
          const slot = slotOf.has(l.label) ? slotOf.get(l.label)! : -1;
          return (
            <li key={`${l.label}-${i}`} title={`${l.label}: ${l.amount}${total ? ` (${pct(num(l.amount) / total)})` : ''}`}>
              <i className={slot < 0 ? 'pt-pf-sw pt-pf-seg-other' : `pt-pf-sw pt-pf-seg-${slot}`} />
              <span className="pt-pf-card-line-label">{l.label}</span>
              <span className="pt-pf-card-line-amt">{shortMoney(l.amount)}</span>
            </li>
          );
        })}
      </ul>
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

