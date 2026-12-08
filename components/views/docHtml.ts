/**
 * Turn the rendered letter preview (#form-doc) into self-contained HTML that
 * Google Drive can convert into a Google Doc with the same look (Dec 8, 2026).
 *
 * Drive's HTML import keeps inline styles, tables, headings, bold and images
 * at public URLs, but not CSS classes, CSS grid or `white-space: pre-line`. So
 * each element is copied with the computed styles that matter inlined, text
 * newlines become <br>, the signature grid becomes a two-column table, and
 * image sources become absolute URLs (the logos are served without sign-in;
 * see proxy.ts).
 */

const KEEP = [
  'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'text-align', 'letter-spacing', 'line-height', 'text-transform', 'vertical-align',
  'margin-top', 'margin-bottom', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border-top', 'border-bottom', 'border-left', 'border-right', 'width',
];

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function styleOf(el: Element, tag: string): string {
  const cs = getComputedStyle(el);
  const out: string[] = [];
  for (const p of KEEP) {
    const v = cs.getPropertyValue(p);
    if (!v) continue;
    if (p.startsWith('border') && /^0px|none/.test(v)) continue;
    if (p === 'background-color' && /rgba\(0, 0, 0, 0\)|transparent/.test(v)) continue;
    // Widths only matter on table cells (the terms table's label column).
    if (p === 'width' && tag !== 'th' && tag !== 'td' && tag !== 'table') continue;
    if (p === 'width' && tag === 'table') { out.push('width:100%'); continue; }
    out.push(`${p}:${v}`);
  }
  if (tag === 'table') out.push('border-collapse:collapse');
  return out.join(';');
}

function walk(node: Node, preLine: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const t = esc(node.textContent || '');
    return preLine ? t.replace(/\n/g, '<br>') : t;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  const cs = getComputedStyle(el);
  if (cs.display === 'none') return '';
  const pre = preLine || /pre/.test(cs.whiteSpace);
  if (tag === 'img') {
    const img = el as HTMLImageElement;
    const src = new URL(img.getAttribute('src') || '', window.location.origin).href;
    const h = Math.round(img.getBoundingClientRect().height) || parseInt(cs.height, 10) || 34;
    // Keep the logo's own proportions; without a loaded image, give only the height.
    const w = img.naturalWidth && img.naturalHeight ? Math.round((h * img.naturalWidth) / img.naturalHeight) : 0;
    return `<p style="margin-top:0;margin-bottom:${cs.marginBottom}"><img src="${esc(src)}" alt="${esc(img.alt)}"${w ? ` width="${w}"` : ''} height="${h}"></p>`;
  }
  const kids = Array.from(el.childNodes);
  // The signature blocks are a CSS grid; Docs needs a table.
  if (cs.display === 'grid' && el.children.length) {
    const cells = Array.from(el.children).map((c) => `<td style="${styleOf(c, 'td')};vertical-align:top;width:50%;padding:0 12px 12px 0;border:none">${walk(c, true)}</td>`);
    const rows: string[] = [];
    for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>${cells[i]}${cells[i + 1] || '<td style="border:none"></td>'}</tr>`);
    return `<table style="width:100%;border-collapse:collapse;border:none;margin-top:${cs.marginTop}">${rows.join('')}</table>`;
  }
  const inner = kids.map((k) => walk(k, pre)).join('');
  const allowed = ['p', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'br', 'span'];
  const outTag = allowed.includes(tag) ? tag : (cs.display === 'inline' ? 'span' : 'div');
  if (outTag === 'br') return '<br>';
  return `<${outTag} style="${styleOf(el, outTag)}">${inner}</${outTag}>`;
}

/** The letter preview as a standalone HTML document, or '' when it isn't on the page. */
export function formDocHtml(title: string): string {
  const root = typeof document !== 'undefined' ? document.getElementById('form-doc') : null;
  if (!root) return '';
  const cs = getComputedStyle(root);
  const body = Array.from(root.childNodes).map((n) => walk(n, false)).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head>`
    + `<body style="font-family:${cs.fontFamily};font-size:${cs.fontSize};line-height:${cs.lineHeight};color:${cs.color}">${body}</body></html>`;
}
