'use client';

import { useState } from 'react';
import useSWR from 'swr';
import type { ForumPost } from '@/lib/server/zohoForums';

// Weekly forum updates on the Agenda (Dec 10, 2026, Mohammad: "some of our departments write
// weekly updates on projects in forums ... if its on and there is an update.. should prob show
// above the sanad items"). Turned on per department in Settings → Agenda. Shows the project's
// newest Zoho forum post from the last 7 days with its replies; people with edit rights can reply
// or post this week's update, which goes into the project's Zoho forum ("mapped 2 ways"). Posting is off
// until ZOHO_FORUM_WRITES=on (Mohammad, Dec 10: read only for now); any load failure shows nothing.

const WEEK = 7 * 864e5;

type Answer = { rows: ForumPost[]; source?: string; canPost?: boolean };
async function load(url: string): Promise<Answer> {
  const res = await fetch(url, { credentials: 'same-origin' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body && (body.message || body.error)) || 'Couldn’t load the forum updates.');
  return body as Answer;
}

function ago(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((Date.now() - t) / 864e5);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function AgendaForum({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const url = `/api/agenda/forums?project=${encodeURIComponent(projectId)}`;
  const { data, error, mutate } = useSWR<Answer>(url, load, { revalidateOnFocus: false });
  const [full, setFull] = useState(false);
  const [older, setOlder] = useState(false);
  const [allReplies, setAllReplies] = useState(false);
  const [box, setBox] = useState<'reply' | 'post' | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');

  // A load failure shows nothing on the Agenda (Dec 10, 2026, Mohammad); the card simply stays away.
  if (error) return null;
  if (!data) return null;

  const posts = data.rows || [];
  // Posting / replying only when the server allows it (ZOHO_FORUM_WRITES, off for now) and the person can edit.
  const canPost = canEdit && !!data.canPost;
  const latest = posts[0];
  const recent = latest && Date.now() - Date.parse(latest.at) < WEEK ? latest : null;
  // Nothing this week: nothing shows, unless posting is on (then one quiet line to post the update).
  if (!recent && !canPost) return null;

  const send = async () => {
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setErr('');
    try {
      const res = await fetch('/api/agenda/forums', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(box === 'reply' && recent ? { project: projectId, text: t, replyTo: recent.id } : { project: projectId, text: t }),
      });
      const b = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!res.ok) throw new Error(b.message || b.error || 'Couldn’t post.');
      setText('');
      setBox(null);
      setAllReplies(true);
      await mutate();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Couldn’t post.');
    } finally {
      setSending(false);
    }
  };

  const editor = box && (
    <div className="pt-ag2-forum-edit">
      <textarea
        className="pt-ag2-forum-ta" rows={box === 'post' ? 5 : 3} value={text} autoFocus disabled={sending}
        placeholder={box === 'post' ? 'What happened this week, what’s next, anything blocked…' : 'Write a reply…'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send(); if (e.key === 'Escape') setBox(null); }}
      />
      <div className="pt-ag2-forum-btns">
        <span className="pt-sn-meta">Goes to this project’s forum in Zoho, signed with your name.</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="pt-print-btn" disabled={sending} onClick={() => { setBox(null); setErr(''); }}>Cancel</button>
        <button type="button" className="pt-print-btn pt-ag2-go" disabled={sending || !text.trim()} onClick={() => void send()}>
          {sending ? 'Posting…' : box === 'post' ? 'Post update' : 'Send reply'}
        </button>
      </div>
      {err && <p className="pt-note-err" role="alert">{err}</p>}
    </div>
  );

  if (!recent) {
    return (
      <div className="pt-ag2-forum pt-ag2-forum-thin">
        <span className="pt-ag2-forum-tag">Forum</span>
        <span className="pt-sn-meta">No forum update this week{latest ? ` · last one ${ago(latest.at)} by ${latest.by}` : ''}.</span>
        {!box && <button type="button" className="pt-sn-chip" onClick={() => setBox('post')}>Post this week’s update</button>}
        {editor && <div style={{ flexBasis: '100%' }}>{editor}</div>}
      </div>
    );
  }

  const long = recent.text.length > 420 || recent.text.split('\n').length > 6;
  const shownReplies = allReplies ? recent.replies : recent.replies.slice(-2);
  const hiddenReplies = recent.replies.length - shownReplies.length;
  const earlier = posts.slice(1);

  return (
    <div className="pt-ag2-forum">
      <div className="pt-ag2-forum-h">
        <span className="pt-ag2-forum-tag">Forum update</span>
        <b className="pt-ag2-forum-title">{recent.title}</b>
        <span className="pt-sn-meta">{recent.by} · {ago(recent.at)}{data.source === 'sample' ? ' · sample' : ''}</span>
        <span style={{ flex: 1 }} />
        {recent.link && <a className="pt-sn-chip" href={recent.link} target="_blank" rel="noreferrer">Open in Zoho</a>}
      </div>
      <div className={'pt-ag2-forum-text' + (long && !full ? ' pt-ag2-forum-clamp' : '')}>{recent.text}</div>
      {long && <button type="button" className="pt-ag2-forum-more" onClick={() => setFull((v) => !v)}>{full ? 'Show less' : 'Show all'}</button>}
      {(recent.replies.length > 0 || recent.replyCount > 0) && (
        <div className="pt-ag2-forum-replies">
          {hiddenReplies > 0 && <button type="button" className="pt-ag2-forum-more" onClick={() => setAllReplies(true)}>{hiddenReplies} earlier {hiddenReplies === 1 ? 'reply' : 'replies'}</button>}
          {shownReplies.map((r) => (
            <div key={r.id} className="pt-ag2-forum-reply">
              <span className="pt-ag2-forum-who">{r.by}</span> <span className="pt-sn-meta">{ago(r.at)}</span>
              <div className="pt-ag2-forum-rtext">{r.text}</div>
            </div>
          ))}
        </div>
      )}
      {canPost && !box && (
        <div className="pt-ag2-forum-btns">
          <button type="button" className="pt-sn-chip" onClick={() => setBox('reply')}>Reply</button>
          <button type="button" className="pt-sn-chip" onClick={() => setBox('post')}>Post a new update</button>
          {earlier.length > 0 && <button type="button" className="pt-ag2-forum-more" onClick={() => setOlder((v) => !v)}>{older ? 'Hide earlier updates' : `Earlier updates · ${earlier.length}`}</button>}
        </div>
      )}
      {!canPost && earlier.length > 0 && <button type="button" className="pt-ag2-forum-more" onClick={() => setOlder((v) => !v)}>{older ? 'Hide earlier updates' : `Earlier updates · ${earlier.length}`}</button>}
      {editor}
      {older && (
        <div className="pt-ag2-forum-older">
          {earlier.map((p) => (
            <details key={p.id}>
              <summary><b>{p.title}</b> <span className="pt-sn-meta">{p.by} · {ago(p.at)}{p.replyCount ? ` · ${p.replyCount} ${p.replyCount === 1 ? 'reply' : 'replies'}` : ''}</span></summary>
              <div className="pt-ag2-forum-text">{p.text}</div>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
