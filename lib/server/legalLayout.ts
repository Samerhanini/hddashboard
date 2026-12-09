// Page layout for saved legal documents (Dec 9, 2026).
//
// Drive's HTML import ignores the page size and margins the letter preview
// asks for (`@page` in the HTML from components/views/docHtml.ts) and squeezes
// every table into its default 6.5in text column. After the import, this sets
// the page to US Letter with the preview's margins, widens each table to the
// new text column (keeping the preview's column proportions), and keeps each
// table row on one page (the signatures are one row, so they never split)
// and keeps the line above each table with it, before the PDF is
// exported. Works with the signed-in person's Drive scope or the service
// account's Docs scope.

const DOCS_API = 'https://docs.googleapis.com/v1/documents';
const PAGE_W = 612;
const PAGE_H = 792;

type Dim = { magnitude?: number; unit?: string };
type BodyEl = {
  startIndex?: number;
  endIndex?: number;
  paragraph?: { elements?: { textRun?: { content?: string } }[] };
  table?: { rows?: number; columns?: number; tableStyle?: { tableColumnProperties?: { width?: Dim }[] } };
};
export type DocJson = { body?: { content?: BodyEl[] }; tabs?: { documentTab?: { body?: { content?: BodyEl[] } } }[] };

/** The page margins in the HTML's `@page` rule (top right bottom left, in pt), or null. */
export function pageMargins(html: string): [number, number, number, number] | null {
  const m = /@page\s*\{[^}]*margin:\s*([^;}]+)/.exec(html);
  if (!m) return null;
  const v = m[1].trim().split(/\s+/).map((x) => parseFloat(x));
  if (!v.length || v.some((n) => !Number.isFinite(n) || n < 0 || n > 200)) return null;
  const [t, r = t, b = t, l = r] = v;
  return [t, r, b, l];
}

const pt = (n: number) => ({ magnitude: Math.round(n * 100) / 100, unit: 'PT' });

/** The batchUpdate requests that lay the imported Doc out like the preview. */
export function layoutRequests(doc: DocJson, margins: [number, number, number, number]): Record<string, unknown>[] {
  const [t, r, b, l] = margins;
  const text = PAGE_W - l - r;
  const reqs: Record<string, unknown>[] = [{
    updateDocumentStyle: {
      documentStyle: { pageSize: { width: pt(PAGE_W), height: pt(PAGE_H) }, marginTop: pt(t), marginRight: pt(r), marginBottom: pt(b), marginLeft: pt(l) },
      fields: 'pageSize,marginTop,marginRight,marginBottom,marginLeft',
    },
  }];
  const content = doc.body?.content || doc.tabs?.[0]?.documentTab?.body?.content || [];
  // A Doc can't start with a table, so the import puts an empty line above
  // the letterhead; shrink it to nothing.
  const first = content.find((el) => el.paragraph || el.table);
  const next = first ? content[content.indexOf(first) + 1] : undefined;
  const firstText = (first?.paragraph?.elements || []).map((e) => e.textRun?.content || '').join('');
  if (first?.paragraph && firstText === '\n' && next?.table && typeof first.startIndex === 'number' && typeof first.endIndex === 'number') {
    const range = { startIndex: first.startIndex, endIndex: first.endIndex };
    reqs.push(
      { updateTextStyle: { range, textStyle: { fontSize: pt(1) }, fields: 'fontSize' } },
      { updateParagraphStyle: { range, paragraphStyle: { spaceAbove: pt(0), spaceBelow: pt(0), lineSpacing: 100 }, fields: 'spaceAbove,spaceBelow,lineSpacing' } },
    );
  }
  content.forEach((el, n) => {
    if (!el.table || typeof el.startIndex !== 'number') return;
    const tableStartLocation = { index: el.startIndex };
    // The line just above a table ("Proposed Terms", "Sincerely,") stays on the table's page.
    const before = content[n - 1];
    if (before?.paragraph && before !== first && typeof before.startIndex === 'number' && typeof before.endIndex === 'number') {
      reqs.push({ updateParagraphStyle: { range: { startIndex: before.startIndex, endIndex: before.endIndex }, paragraphStyle: { keepWithNext: true }, fields: 'keepWithNext' } });
    }
    const cols = el.table.tableStyle?.tableColumnProperties || [];
    const widths = cols.map((c) => c.width?.magnitude || 0);
    const total = widths.reduce((a, z) => a + z, 0);
    if (total > 0) {
      widths.forEach((w, i) => reqs.push({
        updateTableColumnProperties: {
          tableStartLocation, columnIndices: [i],
          tableColumnProperties: { widthType: 'FIXED_WIDTH', width: pt((w / total) * text) },
          fields: 'widthType,width',
        },
      }));
    }
    const rows = el.table.rows || 0;
    if (rows > 0) {
      reqs.push({
        updateTableRowStyle: {
          tableStartLocation, rowIndices: Array.from({ length: rows }, (_, i) => i),
          tableRowStyle: { preventOverflow: true }, fields: 'preventOverflow',
        },
      });
    }
  });
  return reqs;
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

/** Lay the imported Doc out like the preview. Does nothing when the HTML has no `@page` margins. */
export async function fitDocToPage(token: string, docId: string, html: string): Promise<void> {
  const margins = pageMargins(html);
  if (!margins) return;
  const doc = (await docsFetch(`/${encodeURIComponent(docId)}?fields=body(content(startIndex,endIndex,paragraph(elements(textRun(content))),table(rows,columns,tableStyle)))`, token)) as DocJson;
  await docsFetch(`/${encodeURIComponent(docId)}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({ requests: layoutRequests(doc, margins) }),
  });
}
