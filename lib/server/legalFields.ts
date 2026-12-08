// Connected fields in saved legal documents (Dec 8, 2026).
//
// After a filled-in NDA/LOI is saved as a Google Doc, every place a form value
// appears in the Doc is wrapped in a Docs named range called "hf:<field key>".
// Changing a field later (Saved documents → Edit fields) replaces the content
// of every range with that name in one batchUpdate, so all copies change
// together and keep their formatting; the PDF is then re-exported.
//
// Google Docs has no fields that update each other as you type, and the API
// can't create Docs "variables", so the edit happens from the dashboard.
// Matching is by whole token (not inside a longer word or number). Fields with
// the same value are merged into one; a value inside a longer one is skipped.

const DOCS_API = 'https://docs.googleapis.com/v1/documents';
export const FIELD_PREFIX = 'hf:';

export interface DocField {
  key: string;
  label: string;
  value: string;
}

async function docsFetch(path: string, token: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(`${DOCS_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init?.headers || {}) },
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message || `Google Docs request failed (${res.status}).`;
    throw new Error(msg);
  }
  return body;
}

interface Para { text: string; idx: number[] }

type El = {
  paragraph?: { elements?: { startIndex?: number; textRun?: { content?: string } }[] };
  table?: { tableRows?: { tableCells?: { content?: El[] }[] }[] };
};

/** Every paragraph's text, with each character's document index (UTF-16, as the Docs API counts). */
function paragraphs(content: El[], out: Para[] = []): Para[] {
  for (const el of content) {
    if (el.paragraph) {
      let text = '';
      const idx: number[] = [];
      for (const e of el.paragraph.elements || []) {
        const t = e.textRun?.content;
        if (typeof t !== 'string' || typeof e.startIndex !== 'number') continue;
        for (let i = 0; i < t.length; i++) idx.push(e.startIndex + i);
        text += t;
      }
      out.push({ text, idx });
    } else if (el.table) {
      for (const row of el.table.tableRows || []) for (const cell of row.tableCells || []) paragraphs(cell.content || [], out);
    }
  }
  return out;
}

const isWordChar = (c: string | undefined): boolean => !!c && /[\p{L}\p{N}]/u.test(c);

/** Character ranges [start, end) where `needle` appears as a whole token. */
export function tokenRanges(text: string, needle: string): [number, number][] {
  const out: [number, number][] = [];
  if (!needle) return out;
  let from = 0;
  for (;;) {
    const i = text.indexOf(needle, from);
    if (i < 0) break;
    const before = text[i - 1];
    const after = text[i + needle.length];
    const startsWord = isWordChar(needle[0]);
    const endsWord = isWordChar(needle[needle.length - 1]);
    if (!(startsWord && isWordChar(before)) && !(endsWord && isWordChar(after))) out.push([i, i + needle.length]);
    from = i + needle.length;
  }
  return out;
}

/**
 * Which fields can be tagged: values of 2+ characters. Fields that share a
 * value (e.g. a party's contact who is also its signer) become one field, so
 * the same text isn't claimed twice; editing it changes every copy.
 */
export function taggable(fields: DocField[]): DocField[] {
  const byValue = new Map<string, DocField>();
  for (const f of fields) {
    const v = f.value.trim();
    if (v.length < 2 || v.length > 2000 || !/^[\w.-]{1,100}$/.test(f.key)) continue;
    const seen = byValue.get(v);
    if (seen) { if (!seen.label.split(' / ').includes(f.label)) seen.label = `${seen.label} / ${f.label}`; continue; }
    byValue.set(v, { key: f.key, label: f.label, value: v });
  }
  // A value inside another tagged value (e.g. "Newark" in "Newark, NJ") would overlap it; keep the longer one.
  const list = [...byValue.values()];
  return list.filter((f) => !list.some((g) => g !== f && g.value.length > f.value.length && tokenRanges(g.value, f.value).length > 0));
}

/**
 * Tag every occurrence of each field value in the Doc with a named range.
 * Returns the fields that were found at least once (only those are editable
 * later). Best effort: the caller keeps the saved Doc if this throws.
 */
export async function tagFields(token: string, docId: string, fields: DocField[]): Promise<DocField[]> {
  const candidates = taggable(fields);
  if (!candidates.length) return [];
  const doc = await docsFetch(`/${encodeURIComponent(docId)}`, token);
  const content = ((doc.body as { content?: El[] } | undefined)?.content) || [];
  const paras = paragraphs(content);
  const requests: Record<string, unknown>[] = [];
  const found: DocField[] = [];
  for (const f of candidates) {
    const v = f.value.trim();
    let hits = 0;
    for (const p of paras) {
      for (const [s, e] of tokenRanges(p.text, v)) {
        const start = p.idx[s];
        const end = p.idx[e - 1] + 1;
        // Skip a match that runs across a gap in the index map (e.g. an inline object).
        if (end - start !== e - s) continue;
        requests.push({ createNamedRange: { name: `${FIELD_PREFIX}${f.key}`, range: { startIndex: start, endIndex: end } } });
        hits++;
      }
    }
    if (hits) found.push({ key: f.key, label: f.label, value: v });
  }
  if (requests.length) {
    await docsFetch(`/${encodeURIComponent(docId)}:batchUpdate`, token, { method: 'POST', body: JSON.stringify({ requests }) });
  }
  return found;
}

/** Replace every tagged copy of the changed fields. Returns the keys that had no ranges left in the Doc. */
export async function updateFields(token: string, docId: string, changes: { key: string; value: string }[]): Promise<string[]> {
  const doc = await docsFetch(`/${encodeURIComponent(docId)}?fields=namedRanges`, token);
  const named = (doc.namedRanges as Record<string, unknown> | undefined) || {};
  const missing: string[] = [];
  const requests: Record<string, unknown>[] = [];
  for (const c of changes) {
    const name = `${FIELD_PREFIX}${c.key}`;
    if (!named[name]) { missing.push(c.key); continue; }
    requests.push({ replaceNamedRangeContent: { namedRangeName: name, text: c.value } });
  }
  if (requests.length) {
    await docsFetch(`/${encodeURIComponent(docId)}:batchUpdate`, token, { method: 'POST', body: JSON.stringify({ requests }) });
  }
  return missing;
}
