'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from 'react';
import { listKey, type AgendaMap } from '@/lib/agendaSettings';

// Settings → Agenda (Dec 10, 2026, Mohammad): "2 columns, left side the task lists
// from zoho projects, right side the topics i type in, then i connect and match what i
// want. if i leave one unconnected, means dont show it". Each task list connects to
// one topic (several lists can share a topic). Connect by clicking a task list then a
// topic, or by dragging the list onto the topic. Click a line (or the × on a list) to
// disconnect. Lines are drawn between the two columns.

export interface TaskListInfo { name: string; projects: number; tasks: number }

const DRAG = 'application/x-agenda-tasklist';

export default function AgendaTopicMapper({ lists, map, color, onChange, deptName }: {
  lists: TaskListInfo[];
  map: AgendaMap;
  color: string;
  deptName: string;
  onChange: (next: AgendaMap) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const leftRefs = useRef(new Map<string, HTMLElement>());
  const rightRefs = useRef(new Map<string, HTMLElement>());
  const [lines, setLines] = useState<{ list: string; topic: string; d: string }[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [picked, setPicked] = useState<string | null>(null);
  const [hot, setHot] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [newTopic, setNewTopic] = useState('');
  const [renaming, setRenaming] = useState<{ from: string; text: string } | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const topicOf = (list: string) => map.links.find(([l]) => listKey(l) === listKey(list))?.[1] || '';
  // Every Zoho task list, plus any saved connection whose list has no open tasks right now.
  const all: TaskListInfo[] = [
    ...lists,
    ...map.links.filter(([l]) => !lists.some((x) => listKey(x.name) === listKey(l))).map(([l]) => ({ name: l, projects: 0, tasks: 0 })),
  ];
  const connected = all.filter((l) => topicOf(l.name)).length;

  const link = (list: string, topic: string) => {
    const rest = map.links.filter(([l]) => listKey(l) !== listKey(list));
    const same = listKey(topicOf(list)) === listKey(topic);
    onChange({ ...map, links: same ? rest : [...rest, [list, topic]] });
    setPicked(null);
  };
  const unlink = (list: string) => onChange({ ...map, links: map.links.filter(([l]) => listKey(l) !== listKey(list)) });

  const addTopic = () => {
    const t = newTopic.trim().replace(/→/g, '-').slice(0, 80);
    if (!t || map.topics.some((x) => listKey(x) === listKey(t))) { setNewTopic(''); return; }
    onChange({ ...map, topics: [...map.topics, t] });
    setNewTopic('');
  };
  const rename = () => {
    if (!renaming) return;
    const t = renaming.text.trim().replace(/→/g, '-').slice(0, 80);
    setRenaming(null);
    if (!t || t === renaming.from || map.topics.some((x) => x !== renaming.from && listKey(x) === listKey(t))) return;
    onChange({
      topics: map.topics.map((x) => (x === renaming.from ? t : x)),
      links: map.links.map(([l, x]) => [l, x === renaming.from ? t : x] as [string, string]),
    });
  };
  const remove = (topic: string) => {
    setRemoving(null);
    onChange({ topics: map.topics.filter((x) => x !== topic), links: map.links.filter(([, x]) => x !== topic) });
  };
  const move = (topic: string, by: number) => {
    const i = map.topics.indexOf(topic);
    const j = i + by;
    if (i < 0 || j < 0 || j >= map.topics.length) return;
    const ts = map.topics.slice();
    [ts[i], ts[j]] = [ts[j], ts[i]];
    onChange({ ...map, topics: ts });
  };

  // Draw the lines from each connected task list to its topic.
  const draw = useCallback(() => {
    const box = wrap.current?.getBoundingClientRect();
    if (!box) return;
    setSize({ w: box.width, h: box.height });
    const out: { list: string; topic: string; d: string }[] = [];
    for (const [list, topic] of map.links) {
      const a = [...leftRefs.current.entries()].find(([k]) => listKey(k) === listKey(list))?.[1];
      const b = rightRefs.current.get(topic);
      if (!a || !b) continue;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const x1 = ra.right - box.left, y1 = ra.top + ra.height / 2 - box.top;
      const x2 = rb.left - box.left, y2 = rb.top + rb.height / 2 - box.top;
      const mid = (x1 + x2) / 2;
      out.push({ list, topic, d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}` });
    }
    setLines(out);
  }, [map.links]);
  useLayoutEffect(() => { draw(); }, [draw, lists, map.topics, renaming, removing]);
  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  const lit = (list: string, topic: string) => hot === list || hot === `t:${topic}` || picked === list;

  return (
    <div className="pt-tm">
      <p className="pt-tm-sum">
        {map.topics.length === 0
          ? `No topics yet, so ${deptName}’s Agenda shows every task list as its own card. Type a topic on the right to start.`
          : `${connected} of ${all.length} task lists connected. ${all.length - connected ? `The other ${all.length - connected} won’t show on ${deptName}’s Agenda.` : 'Every task list shows on the Agenda.'}`}
      </p>
      <div className="pt-tm-grid" ref={wrap}>
        <svg className="pt-tm-lines" width={size.w} height={size.h} aria-hidden="true">
          {lines.map((l) => (
            <g key={l.list} onMouseEnter={() => setHot(l.list)} onMouseLeave={() => setHot(null)} onClick={() => unlink(l.list)}>
              <title>{`${l.list} → ${l.topic} (click to disconnect)`}</title>
              <path d={l.d} className="pt-tm-hit" />
              <path d={l.d} className={'pt-tm-line' + (lit(l.list, l.topic) ? ' pt-tm-line-hot' : '')} style={{ stroke: color }} />
            </g>
          ))}
        </svg>
        <div className="pt-tm-col">
          <div className="pt-tm-head">Task lists in Zoho</div>
          {all.length === 0 && <p className="pt-set-empty">No open tasks in {deptName}’s projects right now.</p>}
          {all.map((l) => {
            const t = topicOf(l.name);
            return (
              <div key={l.name} ref={(el) => { if (el) leftRefs.current.set(l.name, el); else leftRefs.current.delete(l.name); }}
                className={'pt-tm-item pt-tm-list' + (t ? ' pt-tm-on' : ' pt-tm-off') + (picked === l.name ? ' pt-tm-picked' : '')}
                style={t || picked === l.name ? { borderColor: color } : undefined}
                draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG, l.name); e.dataTransfer.effectAllowed = 'link'; setPicked(l.name); }}
                onDragEnd={() => { setDropOn(null); }}
                onMouseEnter={() => setHot(l.name)} onMouseLeave={() => setHot(null)}
                onClick={() => setPicked(picked === l.name ? null : l.name)}
                role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPicked(picked === l.name ? null : l.name); } }}
                title={t ? `Shows under “${t}”` : 'Not shown on the Agenda. Click it, then click a topic.'}>
                <span className="pt-tm-name">{l.name}</span>
                <span className="pt-tm-meta">{l.projects ? `${l.projects} project${l.projects === 1 ? '' : 's'}` : 'no open tasks now'}</span>
                {t && (
                  <button type="button" className="pt-tm-x" aria-label={`Disconnect ${l.name}`} title="Disconnect"
                    onClick={(e) => { e.stopPropagation(); unlink(l.name); }}>×</button>
                )}
              </div>
            );
          })}
        </div>
        <div className="pt-tm-gap" />
        <div className="pt-tm-col">
          <div className="pt-tm-head">Your topics</div>
          {map.topics.map((t, i) => {
            const n = map.links.filter(([, x]) => x === t).length;
            return (
              <div key={t} ref={(el) => { if (el) rightRefs.current.set(t, el); else rightRefs.current.delete(t); }}
                className={'pt-tm-item pt-tm-topic' + (picked ? ' pt-tm-target' : '') + (dropOn === t ? ' pt-tm-drop' : '')}
                style={{ borderColor: color }}
                onMouseEnter={() => setHot(`t:${t}`)} onMouseLeave={() => setHot(null)}
                onClick={() => { if (picked) link(picked, t); }}
                onDragOver={(e: DragEvent) => { if (e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); setDropOn(t); } }}
                onDragLeave={() => setDropOn((x) => (x === t ? null : x))}
                onDrop={(e: DragEvent) => { const l = e.dataTransfer.getData(DRAG); setDropOn(null); if (l) { e.preventDefault(); link(l, t); } }}>
                {renaming && renaming.from === t ? (
                  <input className="pt-acc-input pt-tm-rename" autoFocus value={renaming.text} maxLength={80}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenaming({ from: t, text: e.target.value })}
                    onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} />
                ) : (
                  <span className="pt-tm-name" title="Click the pencil to rename">{t}</span>
                )}
                <span className="pt-tm-meta">{n ? `${n} list${n === 1 ? '' : 's'}` : 'empty'}</span>
                {removing === t ? (
                  <span className="pt-tm-confirm" onClick={(e) => e.stopPropagation()}>
                    Remove?
                    <button type="button" className="pt-set-link" onClick={() => remove(t)}>Yes</button>
                    <button type="button" className="pt-set-link" onClick={() => setRemoving(null)}>No</button>
                  </span>
                ) : (
                  <span className="pt-tm-tools" onClick={(e) => e.stopPropagation()}>
                    <button type="button" className="pt-tm-tool" title="Move up" aria-label={`Move ${t} up`} disabled={i === 0} onClick={() => move(t, -1)}>↑</button>
                    <button type="button" className="pt-tm-tool" title="Move down" aria-label={`Move ${t} down`} disabled={i === map.topics.length - 1} onClick={() => move(t, 1)}>↓</button>
                    <button type="button" className="pt-tm-tool" title="Rename" aria-label={`Rename ${t}`} onClick={() => setRenaming({ from: t, text: t })}>✎</button>
                    <button type="button" className="pt-tm-tool" title="Remove topic" aria-label={`Remove ${t}`} onClick={() => setRemoving(t)}>×</button>
                  </span>
                )}
              </div>
            );
          })}
          <form className="pt-tm-add" onSubmit={(e) => { e.preventDefault(); addTopic(); }}>
            <input className="pt-acc-input" value={newTopic} maxLength={80} placeholder="Type a topic, e.g. Permits"
              onChange={(e) => setNewTopic(e.target.value)} />
            <button type="submit" className="pt-print-btn" disabled={!newTopic.trim()}>Add</button>
          </form>
        </div>
      </div>
      <p className="pt-tm-help">
        {picked ? `Now click the topic “${picked}” should go under.` : 'To connect, click a task list and then a topic, or drag the list onto the topic. Click a line to disconnect it.'}
      </p>
    </div>
  );
}
