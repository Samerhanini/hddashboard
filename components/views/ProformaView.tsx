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
    calculates one scenario at a time. From this tab people can switch the model to
    another scenario (it asks first, because that changes the model for everyone),
    save the live results as a snapshot, view saved snapshots and compare them. */
export default function ProformaView() {
  const { project } = useDashboard();
  const pf = useProforma();
  const [refreshing, setRefreshing] = useState(false);
  const [switching, setSwitching] = useState<{ code: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [creating, setCreating] = useState(false);
  /** The scenario picked in the dropdown, per project (a view choice; it doesn't change the model). */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const alive = useRef(true);
  const [ask, confirmDialog] = useConfirm();
  useEffect(() => () => { alive.current = false; }, []);

  const meta = pf.proforma;
  const code = modelCodeOf(project?.name ?? '');
  const modelCodes = meta?.scenarios?.length ? [...new Set(meta.scenarios.map((s) => s.code))] : FALLBACK_CODES;
  const inModel = modelCodes.includes(code);
  const isActive = !!meta && !!meta.code && meta.code === code;
  const scenarios = (meta?.scenarios ?? []).filter((s) => s.code === code);
  const order = (name: string) => {
    const i = scenarios.findIndex((s) => s.name.toLowerCase() === name.toLowerCase());
    return i < 0 ? scenarios.length : i;
  };
  const snaps = (meta?.snapshots ?? []).filter((s) => s.code === code).sort((a, b) => order(a.name) - order(b.name));
  const liveName = isActive ? meta?.scenarioName : undefined;
  const pickedName = picked[code] ?? liveName ?? '';
  const pickedScenario = scenarios.find((s) => s.name.toLowerCase() === pickedName.toLowerCase());
  const pickedIsLive = !!liveName && pickedName.toLowerCase() === liveName.toLowerCase();
  const pickedSnap = snaps.find((s) => s.name.toLowerCase() === pickedName.toLowerCase());

  // Columns of Compare: the live model (when it is on this project) and every saved snapshot.
  const views: View[] = [
    ...(isActive && meta ? [{ key: LIVE, name: liveName || meta.scenario || 'Live', live: true as const }] : []),
    ...snaps.map((s) => ({ key: viewKey(s), name: s.name, live: false as const, snap: s })),
  ];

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
        if (m && m.code === sCode && (m.scenarioName ?? '').toLowerCase() === name.toLowerCase() && m.settled) break;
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
      body: 'Its saved numbers are removed from Compare. The model itself isn\u2019t changed.',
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
  const saveTitle = !isActive ? 'The model is on another project. Switch it to one of this project\u2019s scenarios to save a snapshot.'
    : !meta?.scenarioName ? 'No scenario of this project is ticked in the model.'
    : !meta?.settled ? 'The model is still recalculating.'
    : pf.source !== 'live' ? 'Snapshots can only be saved from the live model.'
    : `Save the live results of ${meta.scenarioName} to compare later`;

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
    body = (
      <>
        {isActive && !meta.settled && !switching && (
          <div className="pt-pf-banner" role="status">
            <b>The model is still recalculating.</b> The project workbook hasn&rsquo;t caught up with the switch yet, so
            these numbers may still change.
          </div>
        )}
        {pickedIsLive && <Results meta={meta} sections={pf.data} />}
        {!pickedIsLive && pickedSnap && !switching && (
          <>
            <div className="pt-pf-saved">
              <span>Saved {when(pickedSnap.savedAt)}{pickedSnap.savedBy ? ` by ${pickedSnap.savedBy}` : ''}</span>
              {pickedScenario && (
                <button type="button" className="pt-print-btn" onClick={() => switchTo(pickedScenario)}>Recalculate live</button>
              )}
            </div>
            <Results meta={{ ...meta, metrics: pickedSnap.metrics, building: pickedSnap.building, timeline: pickedSnap.timeline }} sections={pickedSnap.sections} />
          </>
        )}
        {!pickedIsLive && !pickedSnap && !switching && (
          <div className="pt-pf-pick-prompt">
            {pickedScenario ? (
              <>
                <p>{pickedScenario.name} has no saved numbers yet.</p>
                <button type="button" className="pt-print-btn" onClick={() => switchTo(pickedScenario)}>Calculate live</button>
              </>
            ) : (
              <p>Pick one of {project?.name ?? 'this project'}&rsquo;s scenarios above to see its numbers.</p>
            )}
          </div>
        )}
        {snaps.length > 0 && <Compare views={views} meta={meta} live={pf.data} onDelete={removeSnap} />}
        {scenarios.length > 0 && (
          <Scenarios list={scenarios} meta={meta} activeName={liveName} snaps={snaps} switching={switching} onSwitch={switchTo} />
        )}
      </>
    );
  }

  const live = pf.source === 'sample' ? 'sample data' : 'live from the HDFM master model';
  const sub = meta && isActive
    ? [meta.scenarioName || meta.scenario, live, pf.asOf ? `updated ${time(pf.asOf)}` : ''].filter(Boolean).join(' · ')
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
          {inModel && (
            <button type="button" className="pt-print-btn" onClick={saveSnap} disabled={!canSave || saving} aria-busy={saving} title={saveTitle}>
              {saving ? 'Saving…' : 'Save snapshot'}
            </button>
          )}
          <button type="button" className="pt-print-btn" onClick={refresh} disabled={busy} aria-busy={busy}>
            {busy ? 'Refreshing…' : 'Refresh'}
          </button>
          <a className="pt-print-btn" href={HDFM_URL} target="_blank" rel="noreferrer">Open model</a>
        </div>
      </div>
      {inModel && scenarios.length > 0 && meta && (
        <div className="pt-pf-switchbar">
          <span className="pt-pf-switchbar-label" id="pt-pf-scenario-label">Scenario</span>
          <ScenarioPicker
            scenarios={scenarios}
            value={switching && switching.code === code ? switching.name : pickedScenario?.name ?? ''}
            disabled={!!switching}
            tagOf={(s) => liveName && s.name.toLowerCase() === liveName.toLowerCase() ? 'live'
              : snaps.some((x) => x.name.toLowerCase() === s.name.toLowerCase()) ? 'saved' : ''}
            onPick={(name) => setPicked((p) => ({ ...p, [code]: name }))}
          />
          {switching && <span className="pt-pf-switching">Switching…</span>}
          <button type="button" className="pt-print-btn" onClick={() => setCreating((c) => !c)} aria-expanded={creating}
            disabled={!!switching} title="Make a new scenario for this project, starting from an existing one">
            {creating ? 'Close new scenario' : '+ New scenario'}
          </button>
        </div>
      )}
      {creating && inModel && meta && (
        <NewScenario
          code={code}
          projectName={project?.name ?? code}
          scenarios={scenarios}
          suggested={liveName ?? scenarios.find((s) => /^base$/i.test(s.name))?.name ?? scenarios[0]?.name ?? ''}
          onCancel={() => setCreating(false)}
          onCreated={(name) => { setCreating(false); setNote(null); pf.refresh(); void waitForModel(code, name); }}
          ask={ask}
        />
      )}
      {confirmDialog}
      {switching && (
        <div className="pt-pf-banner pt-pf-banner-info" role="status" aria-live="polite">
          <b>Switching the model to {switching.name}…</b> The numbers below update as soon as the model has
          recalculated, usually within a few seconds.
        </div>
      )}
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

/** POST/DELETE JSON to one of the tab's write routes; the error text comes from the route. */
async function send(url: string, method: 'POST' | 'DELETE', body: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) return { ok: true };
    const j = (await r.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: j.error || `Something went wrong (${r.status}).` };
  } catch {
    return { ok: false, error: 'The dashboard couldn\u2019t reach the server. Check your connection and try again.' };
  }
}

/** Metrics and Sources & Uses of the live model and the saved snapshots, side by side. */
function Compare({ views, meta, live, onDelete }: { views: View[]; meta: ProformaMeta; live: ProformaSection[]; onDelete: (s: ProformaSnapshot) => void }) {
  const cols = views.map((v) => v.live
    ? { key: v.key, name: v.name, tag: 'Live', metrics: meta.metrics ?? [], sections: live, snap: undefined }
    : { key: v.key, name: v.name, tag: `Saved ${when(v.snap.savedAt)}`, metrics: v.snap.metrics ?? [], sections: v.snap.sections, snap: v.snap });
  const labels = <T,>(lists: T[][], label: (t: T) => string) => {
    const out: string[] = [];
    for (const l of lists) for (const t of l) if (!out.includes(label(t))) out.push(label(t));
    return out;
  };
  // Headline metrics first (IRR, MOIC, …), then the rest in sheet order.
  const rank = (l: string) => { const i = HEADLINE.findIndex((h) => h.toLowerCase() === l.toLowerCase()); return i < 0 ? HEADLINE.length : i; };
  const metricRows = labels(cols.map((c) => c.metrics), (m) => m.label).map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  const sectionTitles = labels(cols.map((c) => c.sections), (s) => s.title);
  const metric = (c: typeof cols[number], l: string) => c.metrics.find((m) => m.label === l)?.value || '–';
  const lineOf = (c: typeof cols[number], title: string, label: string) =>
    c.sections.find((s) => s.title === title)?.lines.find((x) => x.label === label);
  return (
    <details className="pt-pf-scenarios pt-pf-fold">
      <summary className="pt-ph-phase">Compare <span className="pt-ph-meta">· live model and saved snapshots</span></summary>
      <div className="pt-table-wrap">
        <table className="pt-table pt-pf-sc-table pt-pf-cmp">
          <thead>
            <tr>
              <th />
              {cols.map((c) => (
                <th key={c.key} className="pt-num">
                  {c.name}
                  <span className="pt-pf-cmp-tag">
                    {c.tag}
                    {c.snap && <> · <button type="button" className="pt-pf-link" onClick={() => onDelete(c.snap!)}>Delete</button></>}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {metricRows.map((l) => (
              <tr key={`m-${l}`}>
                <td className="pt-pf-sc-label">{l}</td>
                {cols.map((c) => <td key={c.key} className="pt-num">{metric(c, l)}</td>)}
              </tr>
            ))}
            {sectionTitles.map((title) => {
              const lines = labels(cols.map((c) => c.sections.find((s) => s.title === title)?.lines ?? []), (x) => x.label)
                .filter((label) => cols.some((c) => { const x = lineOf(c, title, label); return !!x && (x.isTotal || num(x.amount) !== 0); }));
              return (
                <Fragment key={`s-${title}`}>
                  <tr className="pt-pf-cmp-group"><td colSpan={cols.length + 1}>{title}</td></tr>
                  {lines.map((label) => {
                    const total = cols.some((c) => lineOf(c, title, label)?.isTotal);
                    return (
                      <tr key={`l-${title}-${label}`} className={total ? 'pt-pf-total' : undefined}>
                        <td className="pt-pf-sc-label">{label}</td>
                        {cols.map((c) => <td key={c.key} className="pt-num">{lineOf(c, title, label)?.amount || '–'}</td>)}
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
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

/** The project's scenario columns from Client Input, side by side, each with a button that
    makes it the model's active scenario and a note of its saved snapshot. */
function Scenarios({ list, meta, activeName, snaps, switching, onSwitch }: {
  list: ProformaScenario[];
  meta: ProformaMeta;
  /** Name of the scenario the model is calculating, when it is on this project. */
  activeName?: string;
  snaps: ProformaSnapshot[];
  switching: { code: string; name: string } | null;
  onSwitch: (s: ProformaScenario) => void;
}) {
  const labels = (meta.inputLabels ?? Object.keys(list[0]?.inputs ?? {})).filter((l) => list.some((s) => s.inputs[l]));
  const isNow = (s: ProformaScenario) => !!activeName && s.name.toLowerCase() === activeName.toLowerCase();
  const snapOf = (s: ProformaScenario) => snaps.find((x) => x.name.toLowerCase() === s.name.toLowerCase());
  return (
    <details className="pt-pf-scenarios pt-pf-fold">
      <summary className="pt-ph-phase">Scenarios <span className="pt-ph-meta">· {list.length} in the model&rsquo;s Client Input tab</span></summary>
      <div className="pt-table-wrap">
        <table className="pt-table pt-pf-sc-table">
          <thead>
            <tr>
              <th />
              {list.map((s, i) => {
                const saved = snapOf(s);
                return (
                  <th key={`${s.name}-${i}`} className={isNow(s) ? 'pt-pf-sc-now' : undefined}>
                    {s.name}
                    {isNow(s) && <span className="pt-pill pt-pf-pill">In model now</span>}
                    {saved && <span className="pt-pill pt-pf-pill pt-pf-pill-muted" title={saved.savedBy ? `Saved by ${saved.savedBy}` : undefined}>Saved {when(saved.savedAt)}</span>}
                    {!isNow(s) && !s.name.startsWith('__') && (
                      <button type="button" className="pt-pf-make" onClick={() => onSwitch(s)} disabled={!!switching}
                        title="Make this the model's active scenario (changes the model for everyone)">
                        {switching && switching.code === s.code && switching.name === s.name ? 'Switching…' : 'Make active'}
                      </button>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="pt-pf-sc-label">Summary</td>
              {list.map((s, i) => <td key={i} className={isNow(s) ? 'pt-pf-sc-now' : undefined}>{s.summary || '–'}</td>)}
            </tr>
            {labels.map((l) => (
              <tr key={l}>
                <td className="pt-pf-sc-label">{l}</td>
                {list.map((s, i) => <td key={i} className={isNow(s) ? 'pt-pf-sc-now' : undefined}>{s.inputs[l] || '–'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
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
  const [name, setName] = useState('');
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

  const taken = scenarios.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());
  const nameOk = !!name.trim() && !taken && !/^base$/i.test(name.trim()) && !name.trim().startsWith('__');
  const changed = Object.keys(values).filter((k) => values[k] !== base[k]).length;
  const groups: [string, FormField[]][] = [];
  for (const f of fields ?? []) {
    const g = groups.find(([c]) => c === f.category);
    if (g) g[1].push(f); else groups.push([f.category, [f]]);
  }
  const set = (k: string, v: FormValue) => setValues((o) => ({ ...o, [k]: v }));

  const create = async () => {
    const n = name.trim();
    if (!(await ask({
      title: `Create the scenario \u201c${n}\u201d?`,
      detail: `${projectName} · ${changed} input${changed === 1 ? '' : 's'} changed from ${from}`,
      body: 'It is added to the HDFM as a new column next to this project\u2019s other scenarios and becomes the model\u2019s active scenario. The HDFM is shared, so this changes the model for everyone using it.',
      confirm: 'Create and make active',
    }))) return;
    setBusy(true);
    setError('');
    const res = await send('/api/proforma/scenarios', 'POST', { code, name: n, values });
    setBusy(false);
    if (res.ok) onCreated(n); else setError(res.error);
  };

  return (
    <div className="pt-pf-new" role="region" aria-label="New scenario">
      <div className="pt-pf-new-head">
        <label>Name<input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Freddie $125" aria-invalid={!!name && !nameOk} /></label>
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
      {taken && <p className="pt-pf-note pt-pf-note-warn">{projectName} already has a scenario called {name.trim()}.</p>}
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
        <button type="button" className="pt-print-btn" onClick={create} disabled={!nameOk || !fields?.length || busy} aria-busy={busy}>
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

/** A scenario summary ("Lender · A → B · $120 · …") split into equal fixed-width boxes, so the parts line up from row to row. */
function SummaryCells({ text }: { text?: string }) {
  const parts = (text || '').split('·').map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  return (
    <span className="pt-pf-opt-sum">
      {parts.map((x, i) => <span key={i} className="pt-pf-cell" title={x}>{x}</span>)}
    </span>
  );
}

/** The scenario dropdown: each option shows the name in bold, a live / saved tag, and its summary as a row of boxes. */
function ScenarioPicker({ scenarios, value, disabled, tagOf, onPick }: {
  scenarios: ProformaScenario[];
  value: string;
  disabled: boolean;
  tagOf: (s: ProformaScenario) => '' | 'live' | 'saved';
  onPick: (name: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const current = scenarios.find((s) => s.name === value);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  const choose = (i: number) => { const s = scenarios[i]; if (s) onPick(s.name); setOpen(false); };
  const openList = () => { setHi(Math.max(0, scenarios.findIndex((s) => s.name === value))); setOpen(true); };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openList(); return; }
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(scenarios.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(hi); }
  };
  const Tag = ({ s }: { s: ProformaScenario }) => {
    const t = tagOf(s);
    return t ? <span className={`pt-pf-tag pt-pf-tag-${t}`}>{t === 'live' ? 'Live' : 'Saved'}</span> : null;
  };
  return (
    <div className="pt-pf-picker" ref={box}>
      <button type="button" id="pt-pf-scenario" className="pt-pf-picker-btn" aria-haspopup="listbox" aria-expanded={open}
        aria-labelledby="pt-pf-scenario-label pt-pf-scenario" disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())} onKeyDown={onKey}>
        {current ? (
          <span className="pt-pf-opt-text">
            <span className="pt-pf-opt-name">{current.name}<Tag s={current} /></span>
            <SummaryCells text={current.summary} />
          </span>
        ) : <span className="pt-pf-opt-placeholder">Pick a scenario…</span>}
        <span className="pt-pf-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <ul className="pt-pf-picker-list" role="listbox" aria-labelledby="pt-pf-scenario-label">
          {scenarios.map((s, i) => (
            <li key={`${s.name}-${i}`} role="option" aria-selected={s.name === value}
              className={`pt-pf-opt${i === hi ? ' pt-pf-opt-hi' : ''}${s.name === value ? ' pt-pf-opt-on' : ''}`}
              onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); choose(i); }}>
              <span className="pt-pf-opt-name">{s.name}<Tag s={s} /></span>
              <SummaryCells text={s.summary} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
