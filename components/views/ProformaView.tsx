'use client';

import { useState } from 'react';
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
const time = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(+d) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

/** Headline metrics, in this order; the rest of the model's metrics go in the smaller row. */
const HEADLINE = ['IRR', 'MOIC', 'Profit', 'Exit Value', 'Stabilized Year NOI', 'Cash on Cash'];

/** Categorical slots for the segmented bars (globals.css --series-0..4); later parts fold into "Other". */
const SLOTS = 5;
const OTHER = 'Other';

/** Sources & Uses from the HDFM master model, laid out as a dashboard: headline
    metrics, timeline, a segmented bar per section and the full table. The model
    computes results for its active project only, so for any other project the tab
    shows the results saved the last time that project was active (or, if none were
    saved yet, its scenarios), and keeps the active project's live results behind a
    clearly labelled toggle. */
export default function ProformaView() {
  const { project } = useDashboard();
  const pf = useProforma();
  const [refreshing, setRefreshing] = useState(false);
  const meta = pf.proforma;
  const code = modelCodeOf(project?.name ?? '');
  const modelCodes = meta?.scenarios?.length ? [...new Set(meta.scenarios.map((s) => s.code))] : FALLBACK_CODES;
  const inModel = modelCodes.includes(code);
  const isActive = !!meta && !!meta.code && meta.code === code;
  const scenarios = (meta?.scenarios ?? []).filter((s) => s.code === code);

  // What the picker offers: the live scenario (when this is the model's active project),
  // then every saved scenario of this project, in Client Input column order.
  const order = (name: string) => { const i = scenarios.findIndex((s) => s.name === name); return i < 0 ? scenarios.length : i; };
  const saved = (meta?.snapshots ?? [])
    .filter((s) => s.code === code)
    .sort((a, b) => order(a.name) - order(b.name) || b.savedAt.localeCompare(a.savedAt));
  const views: ScenarioView[] = [
    ...(isActive && meta ? [{ key: 'live', name: meta.scenarioName || '', label: meta.scenarioName || 'In model now', live: true }] : []),
    ...saved.map((s) => ({ key: `${s.name}|${s.savedAt}`, name: s.name, label: s.name || 'Earlier save', live: false, snap: s })),
  ];
  // The pick is remembered per project; a pick that no longer exists falls back to the first view.
  const [picked, setPicked] = useState<{ code: string; key: string } | null>(null);
  // Default: the live scenario, else the most recently saved one.
  const latest = views.reduce<ScenarioView | undefined>((a, v) => (!a || (v.snap?.savedAt ?? '') > (a.snap?.savedAt ?? '') ? v : a), undefined);
  const shown = (picked && picked.code === code && views.find((v) => v.key === picked.key)) || views.find((v) => v.live) || latest;
  const pick = (key: string) => setPicked({ code, key });
  const pickName = (name: string) => { const v = views.find((x) => x.name === name); if (v) pick(v.key); };
  const snap: ProformaSnapshot | undefined = shown?.snap;
  const savedNames = new Set(saved.map((s) => s.name).filter(Boolean));
  const liveName = isActive ? meta?.scenarioName : undefined;

  // Refresh skips the server's 60-second cache, then lets SWR pick up the fresh answer.
  const refresh = async () => {
    setRefreshing(true);
    try { await fetch('/api/proforma?fresh=1', { credentials: 'same-origin' }); } catch { /* the revalidation below reports errors */ }
    pf.refresh();
    setRefreshing(false);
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
  } else if (shown?.live) {
    body = (
      <>
        <Picker views={views} shown={shown} onPick={pick} />
        <Results meta={meta} sections={pf.data} />
        {scenarios.length > 0 && <Scenarios list={scenarios} meta={meta} showing={shown.name} liveName={liveName} savedNames={savedNames} onPick={pickName} />}
      </>
    );
  } else if (snap) {
    // Saved results from the last time this scenario was the model's active one.
    const named = snap.name ? `${snap.name} scenario` : 'scenario';
    body = (
      <>
        <Picker views={views} shown={shown} onPick={pick} />
        <div className="pt-pf-banner pt-pf-banner-info" role="status">
          <b>Saved numbers from {when(snap.savedAt)}</b>, the last time the model calculated this {named}
          {!snap.name && snap.scenario ? ` (${snap.scenario})` : ''}.{' '}
          {isActive
            ? <>The model is calculating {meta.scenarioName ? `the ${meta.scenarioName} scenario` : 'another scenario'} right now, so these won&rsquo;t change until someone ticks this one again in Client Input.</>
            : <>The model is on {meta.project || meta.code || 'another project'} right now, so these won&rsquo;t change until someone switches it back.</>}
        </div>
        <Results meta={{ ...meta, metrics: snap.metrics, building: snap.building, timeline: snap.timeline }} sections={snap.sections} />
        {scenarios.length > 0 && <Scenarios list={scenarios} meta={meta} showing={snap.name} liveName={liveName} savedNames={savedNames} onPick={pickName} />}
        {!isActive && (
          <details className="pt-pf-other">
            <summary>Show {meta.project || 'the active project'}&rsquo;s live results (the model&rsquo;s active project)</summary>
            <Results meta={meta} sections={pf.data} />
          </details>
        )}
      </>
    );
  } else {
    body = (
      <>
        <div className="pt-pf-banner" role="status">
          <b>The model is set to {meta.project || meta.code || 'another project'} right now.</b>{' '}
          It only calculates results for its active project, so {project?.name ?? 'this project'}&rsquo;s IRR and
          Sources &amp; Uses aren&rsquo;t available yet. They&rsquo;ll be saved and shown here the next time
          someone switches the HDFM to this project. Its scenario inputs are below.
        </div>
        {scenarios.length > 0 && <Scenarios list={scenarios} meta={meta} />}
        <details className="pt-pf-other">
          <summary>Show {meta.project || 'the active project'}&rsquo;s results (the model&rsquo;s active project)</summary>
          <Results meta={meta} sections={pf.data} />
        </details>
      </>
    );
  }

  const live = pf.source === 'sample' ? 'sample data' : 'live from the HDFM master model';
  const sub = meta
    ? [meta.project ? `Model set to ${meta.project}` : '', meta.scenarioName || meta.scenario, live, pf.asOf ? `updated ${time(pf.asOf)}` : ''].filter(Boolean).join(' · ')
    : 'Sources & Uses from the HDFM master model';

  return (
    <section className="pt-card" id="project-proforma">
      <div className="pt-overview-head">
        <div>
          <h2 className="pt-h2">{project ? `${project.name} — proforma` : 'Proforma'}</h2>
          <p className="pt-sub">
            {sub}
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
      <div className={busy && pf.status === 'ok' ? 'pt-pf-body pt-pf-busy' : 'pt-pf-body'}>{body}</div>
    </section>
  );
}

function ProformaSkeleton() {
  return (
    <div className="dash-skeleton" aria-label="Loading Sources & Uses">
      <div className="pt-tiles">{HEADLINE.map((h) => <div key={h} className="pt-pf-skel pt-pf-skel-tile" />)}</div>
      <div className="pt-pf-skel pt-pf-skel-bar" />
      <div className="pt-pf-skel pt-pf-skel-bar" />
    </div>
  );
}

/** The active project's computed results: metrics, building facts, timeline, Sources & Uses. */
function Results({ meta, sections }: { meta: ProformaMeta; sections: ProformaSection[] }) {
  const [showZero, setShowZero] = useState(false);
  const metrics = meta.metrics ?? [];
  const head = HEADLINE.map((h) => metrics.find((m) => m.label.toLowerCase() === h.toLowerCase())).filter((m): m is ProformaFact => !!m);
  const rest = metrics.filter((m) => !head.includes(m));
  return (
    <>
      {head.length > 0 && (
        <div className="pt-tiles pt-pf-kpis">
          {head.map((m) => (
            <div key={m.label} className="pt-card pt-pf-kpi">
              <div className="pt-tile-label">{m.label}</div>
              <div className="pt-pf-kpi-value">{m.value}</div>
            </div>
          ))}
        </div>
      )}
      {(rest.length > 0 || (meta.building?.length ?? 0) > 0) && (
        <dl className="pt-pf-facts">
          {[...(meta.building ?? []), ...rest].map((f) => (
            <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>
          ))}
        </dl>
      )}
      {(meta.timeline?.length ?? 0) > 0 && <Timeline items={meta.timeline!} />}
      <div className="pt-pf-sections">
        {sections.map((s) => <SectionBlock key={s.title} section={s} showZero={showZero} />)}
      </div>
      <label className="pt-pf-toggle">
        <input type="checkbox" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} /> Show lines at $0
      </label>
    </>
  );
}

function Timeline({ items }: { items: ProformaMilestone[] }) {
  return (
    <ol className="pt-pf-timeline" aria-label="Project timeline">
      {items.map((m) => (
        <li key={m.label}>
          <span className="pt-pf-tl-date">{m.date || '–'}</span>
          <span className="pt-pf-tl-label">{m.label.replace(/\s*\(Month 0\)$/i, '')}</span>
          <span className="pt-pf-tl-month">{m.month}</span>
        </li>
      ))}
    </ol>
  );
}

interface Part { label: string; amount: number; share: number; slot: number }

/** One section: title + total, a segmented bar of where the money goes or comes from, the table. */
function SectionBlock({ section, showZero }: { section: ProformaSection; showZero: boolean }) {
  const totalLine = section.lines.find((l) => l.isTotal);
  const items = section.lines.filter((l) => !l.isTotal);
  const sum = items.reduce((a, l) => a + Math.max(0, num(l.amount)), 0);
  const total = num(totalLine?.amount) || sum;
  const isSources = /sources/i.test(section.title);

  // Colour follows the line in sheet order: the first five non-zero lines get a slot, the rest fold into Other.
  const nonZero = items.filter((l) => num(l.amount) > 0);
  const parts: Part[] = nonZero.slice(0, SLOTS).map((l, i) => ({ label: l.label, amount: num(l.amount), share: total ? num(l.amount) / total : 0, slot: i }));
  const otherAmt = nonZero.slice(SLOTS).reduce((a, l) => a + num(l.amount), 0);
  if (otherAmt > 0) parts.push({ label: OTHER, amount: otherAmt, share: total ? otherAmt / total : 0, slot: -1 });
  const slotOf = new Map(parts.map((p) => [p.label, p.slot]));

  const shown = showZero ? items : items.filter((l) => num(l.amount) !== 0);
  const hidden = items.length - shown.length;
  const money = (x: number) => '$' + Math.round(x).toLocaleString('en-US');

  return (
    <div className="pt-pf-section">
      <div className="pt-pf-section-head">
        <h3 className="pt-ph-phase">{section.title}</h3>
        <span className="pt-pf-section-total">{totalLine?.amount || money(total)}</span>
      </div>
      {parts.length > 0 && (
        <>
          <div className="pt-pf-bar" role="img" aria-label={`${section.title}: ` + parts.map((p) => `${p.label} ${money(p.amount)} (${pct(p.share)})`).join(', ')}>
            {parts.map((p) => (
              <div
                key={p.label}
                className={`pt-pf-seg ${p.slot < 0 ? 'pt-pf-seg-other' : `pt-pf-seg-${p.slot}`}`}
                style={{ flexGrow: p.amount }}
                title={`${p.label}: ${money(p.amount)} (${pct(p.share)})`}
              >
                {p.share >= 0.08 && <span>{pct(p.share)}</span>}
              </div>
            ))}
          </div>
          <ul className="pt-pf-legend">
            {parts.map((p) => (
              <li key={p.label}><i className={p.slot < 0 ? 'pt-pf-sw pt-pf-seg-other' : `pt-pf-sw pt-pf-seg-${p.slot}`} />{p.label}</li>
            ))}
          </ul>
        </>
      )}
      <table className="pt-pf-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="pt-num">Share</th>
            {isSources && <th className="pt-num" title="Running total of the capital stack, from the model">Stack</th>}
            <th className="pt-num">$/GSF</th>
            <th className="pt-num">$/Unit</th>
            <th className="pt-num">$</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((l: ProformaLine, i) => {
            const amt = num(l.amount);
            const slot = slotOf.has(l.label) ? slotOf.get(l.label)! : amt > 0 ? -1 : null;
            return (
              <tr key={`${l.label}-${i}`}>
                <td>{slot !== null && <i className={slot < 0 ? 'pt-pf-sw pt-pf-seg-other' : `pt-pf-sw pt-pf-seg-${slot}`} />}{l.label}</td>
                <td className="pt-num">{amt && total ? pct(amt / total) : '–'}</td>
                {isSources && <td className="pt-num">{l.pct || '–'}</td>}
                <td className="pt-num">{l.perGsf || '–'}</td>
                <td className="pt-num">{l.perUnit || '–'}</td>
                <td className="pt-num">{l.amount || '–'}</td>
              </tr>
            );
          })}
          {totalLine && (
            <tr className="pt-pf-total">
              <td>{totalLine.label}</td>
              <td className="pt-num">100%</td>
              {isSources && <td className="pt-num" />}
              <td className="pt-num">{totalLine.perGsf || '–'}</td>
              <td className="pt-num">{totalLine.perUnit || '–'}</td>
              <td className="pt-num">{totalLine.amount || '–'}</td>
            </tr>
          )}
        </tbody>
      </table>
      {hidden > 0 && <p className="pt-pf-hidden-note">{hidden} line{hidden === 1 ? '' : 's'} at $0 hidden</p>}
    </div>
  );
}

/** One choice in the scenario picker: the live scenario or a saved one. */
interface ScenarioView { key: string; name: string; label: string; live: boolean; snap?: ProformaSnapshot }

/** Buttons to switch between the live scenario and this project's saved ones. */
function Picker({ views, shown, onPick }: { views: ScenarioView[]; shown?: ScenarioView; onPick: (key: string) => void }) {
  if (views.length < 2) return null;
  return (
    <div className="pt-pf-picker" role="group" aria-label="Scenario">
      <span className="pt-pf-picker-label">Scenario</span>
      {views.map((v) => (
        <button key={v.key} type="button" className="pt-pf-pick" aria-pressed={v.key === shown?.key} onClick={() => onPick(v.key)}>
          <span className="pt-pf-pick-name">{v.label}</span>
          <span className="pt-pf-pick-meta">{v.live ? 'Live' : `Saved ${when(v.snap?.savedAt)}`}</span>
        </button>
      ))}
    </div>
  );
}

/** The project's scenario columns from Client Input, side by side. `showing` names the scenario
    whose numbers are shown above; scenarios with saved results can be picked from their header. */
function Scenarios({ list, meta, showing, liveName, savedNames, onPick }: {
  list: ProformaScenario[]; meta: ProformaMeta; showing?: string; liveName?: string;
  savedNames?: Set<string>; onPick?: (name: string) => void;
}) {
  const labels = (meta.inputLabels ?? Object.keys(list[0]?.inputs ?? {})).filter((l) => list.some((s) => s.inputs[l]));
  const isShown = (s: ProformaScenario) => !!showing && s.name === showing;
  const pickable = (s: ProformaScenario) => !!onPick && !isShown(s) && (s.name === liveName || !!savedNames?.has(s.name));
  return (
    <div className="pt-pf-scenarios">
      <h3 className="pt-ph-phase">Scenarios <span className="pt-ph-meta">· {list.length} in the model&rsquo;s Client Input tab</span></h3>
      <div className="pt-table-wrap">
        <table className="pt-table pt-pf-sc-table">
          <thead>
            <tr>
              <th />
              {list.map((s, i) => (
                <th key={`${s.name}-${i}`} className={isShown(s) ? 'pt-pf-sc-now' : undefined}>
                  {pickable(s)
                    ? <button type="button" className="pt-pf-sc-pick" onClick={() => onPick!(s.name)} title="Show these results">{s.name}</button>
                    : s.name}
                  {isShown(s) && <span className="pt-pill pt-pf-pill">Showing</span>}
                  {s.name === liveName && !isShown(s) && <span className="pt-pill pt-pf-pill pt-pf-pill-muted">In model now</span>}
                  {s.name !== liveName && !isShown(s) && savedNames?.has(s.name) && <span className="pt-pill pt-pf-pill pt-pf-pill-muted">Saved</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="pt-pf-sc-label">Summary</td>
              {list.map((s, i) => <td key={i} className={isShown(s) ? 'pt-pf-sc-now' : undefined}>{s.summary || '–'}</td>)}
            </tr>
            {labels.map((l) => (
              <tr key={l}>
                <td className="pt-pf-sc-label">{l}</td>
                {list.map((s, i) => <td key={i} className={isShown(s) ? 'pt-pf-sc-now' : undefined}>{s.inputs[l] || '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
