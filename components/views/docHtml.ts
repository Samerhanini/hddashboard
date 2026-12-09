/**
 * Turn the rendered letter preview (#form-doc) into self-contained HTML that
 * Google Drive converts into a Google Doc that looks like the preview
 * (Dec 8, 2026; made to scale Dec 9, 2026).
 *
 * Drive's HTML import keeps inline styles, tables, bold and images at public
 * URLs, but not CSS classes, CSS grid or `white-space: pre-line`, and it reads
 * CSS pixels as points at its own ratio. So the preview is copied to scale:
 *
 * - The body text becomes 11pt (as when the preview is printed) and every
 *   other pixel size (headings, spacing, borders, the logo) is scaled by the
 *   same factor and written in points. Page margins are 0.5in all round
 *   (Aldeeri, Dec 9, 2026) and table columns keep the preview's proportions
 *   of the text column.
 * - Line heights become Docs line spacing (Docs "single" is about 1.15 of the
 *   font size, so CSS 1.5 is Docs ~1.3).
 * - Tables get fixed column widths in points; the signature grid becomes a
 *   one-row, two-column table (blocks 1, 3, … on the left, 2, 4, … on the
 *   right, as in the grid) so every signature stays on one page; headings become plain paragraphs so Docs' own Heading
 *   styles don't replace the preview's font and colour.
 * - Text newlines become <br>; image sources become absolute URLs (the logos
 *   are served without sign-in; see proxy.ts).
 */

const KEEP = [
  'color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style',
  'text-align', 'letter-spacing', 'text-transform', 'vertical-align',
  'margin-top', 'margin-bottom', 'padding-top', 'padding-bottom', 'padding-left', 'padding-right',
  'border-top', 'border-bottom', 'border-left', 'border-right',
];

/** The letter's body text size in the Doc (the print stylesheet uses 11pt too). */
const BODY_PT = 11;
/** US Letter page width in points. */
const PAGE_PT = 612;
/** Page margins, all round (0.5in). */
const MARGIN_PT = 36;
/** Docs' single line spacing relative to the font size (Arial/Helvetica). */
const DOCS_SINGLE = 1.15;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** scale: points per CSS pixel; wscale: points per pixel of width, so the preview's text column fills the page's. */
type Ctx = { scale: number; wscale: number; pendingTop?: string };

const pt = (px: number, c: Ctx): string => `${Math.round(px * c.scale * 100) / 100}pt`;
/** Every `NNpx` in a CSS value, in points at the page scale. */
const toPt = (v: string, c: Ctx): string => v.replace(/(-?[\d.]+)px/g, (_, n: string) => pt(parseFloat(n), c));

function lineSpacing(cs: CSSStyleDeclaration): string {
  const fs = parseFloat(cs.fontSize);
  const lh = parseFloat(cs.lineHeight);
  if (!fs || !lh) return '';
  return `line-height:${Math.round((lh / fs / DOCS_SINGLE) * 100) / 100}`;
}

function styleOf(el: Element, c: Ctx, extra: string[] = []): string {
  const cs = getComputedStyle(el);
  const out: string[] = [];
  for (const p of KEEP) {
    const v = cs.getPropertyValue(p);
    if (!v) continue;
    if (p.startsWith('border') && /^0px|none/.test(v)) continue;
    if (p === 'background-color' && /rgba\(0, 0, 0, 0\)|transparent/.test(v)) continue;
    if (p === 'letter-spacing' && v === 'normal') continue;
    // Double quotes (font names) would end the style attribute.
    out.push(`${p}:${toPt(v, c).replace(/"/g, "'")}`);
  }
  const ls = lineSpacing(cs);
  if (ls) out.push(ls);
  return [...out, ...extra].join(';');
}

/** An element's rendered width as the same share of the page's text column, in points. */
const widthPt = (el: Element, c: Ctx): string => `${Math.round(el.getBoundingClientRect().width * c.wscale * 100) / 100}pt`;

function walk(node: Node, preLine: boolean, c: Ctx): string {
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
    const r = img.getBoundingClientRect();
    const h = r.height || parseFloat(cs.height) || 34;
    const w = r.width || (img.naturalWidth && img.naturalHeight ? (h * img.naturalWidth) / img.naturalHeight : 0);
    return `<p style="margin-top:0;margin-bottom:${toPt(cs.marginBottom, c)};line-height:1"><img src="${esc(src)}" alt="${esc(img.alt)}" style="${w ? `width:${pt(w, c)};` : ''}height:${pt(h, c)}"></p>`;
  }
  const kids = Array.from(el.childNodes);
  // The signature blocks are a CSS grid; Docs needs a table.
  if (cs.display === 'grid' && el.children.length) {
    const gap = parseFloat(cs.columnGap) || 0;
    const rowGap = parseFloat(cs.rowGap) || gap;
    const blocks = Array.from(el.children);
    const col = (side: number) => blocks.filter((_, i) => i % 2 === side);
    const cell = (side: number) => {
      const ks = col(side);
      const w = ks[0] ? widthPt(ks[0], c) : widthPt(el, c);
      // Each block's own content (not the block, which would be a second paragraph).
      const body = ks.map((k, i) => `<p style="${styleOf(k, c, ['margin-top:0', `margin-bottom:${i < ks.length - 1 ? pt(rowGap, c) : '0pt'}`])}">${Array.from(k.childNodes).map((n) => walk(n, true, c)).join('')}</p>`).join('');
      return `<td style="width:${w};vertical-align:top;padding:0 ${side ? '0' : pt(gap, c)} 0 0;border:none">${body}</td>`;
    };
    return `<table style="width:${widthPt(el, c)};border-collapse:collapse;border:none;margin-top:${toPt(cs.marginTop, c)};margin-bottom:${toPt(cs.marginBottom, c)}"><tr>${cell(0)}${cell(1)}</tr></table>`;
  }
  if (tag === 'br') return '<br>';
  // A block that only draws a rule under its content (the letterhead): Docs
  // turns a paragraph or div border into a loose horizontal line, so the
  // block becomes a one-cell table with only a bottom border, and the space
  // after the rule moves onto the next paragraph's space-above.
  if (tag === 'div' && cs.display === 'block' && cs.borderBottomStyle !== 'none' && parseFloat(cs.borderBottomWidth) > 0 && el.children.length) {
    const w = widthPt(el, c);
    const none = '0pt solid #ffffff';
    const cell = [`width:${w}`, `border-top:${none}`, `border-left:${none}`, `border-right:${none}`, `border-bottom:${toPt(cs.borderBottom, c).replace(/"/g, "'")}`, `padding:0 0 ${toPt(cs.paddingBottom, c)} 0`, 'vertical-align:top'];
    const html = `<table style="width:${w};border-collapse:collapse"><tr><td style="${cell.join(';')}">${kids.map((k) => walk(k, pre, c)).join('')}</td></tr></table>`;
    c.pendingTop = toPt(cs.marginBottom, c);
    return html;
  }
  const inner = kids.map((k) => walk(k, pre, c)).join('');
  if (tag === 'table') return `<table style="${styleOf(el, c, [`width:${widthPt(el, c)}`, 'border-collapse:collapse'])}">${inner}</table>`;
  // Cell text goes in its own zero-spaced paragraph, or Docs adds its default paragraph spacing.
  if (tag === 'th' || tag === 'td') return `<${tag} style="${styleOf(el, c, [`width:${widthPt(el, c)}`])}"><p style="margin:0;${lineSpacing(cs)}">${inner}</p></${tag}>`;
  // Headings become paragraphs: Docs maps h1–h6 onto its own Heading styles.
  const block = /^h[1-6]$/.test(tag) ? 'p' : tag;
  const allowed = ['p', 'strong', 'b', 'em', 'i', 'thead', 'tbody', 'tr', 'span'];
  // Plain blocks become paragraphs, which Docs styles as they are.
  const outTag = allowed.includes(block) ? block : (cs.display === 'inline' ? 'span' : 'p');
  const extra: string[] = [];
  if (outTag === 'p' && c.pendingTop) { extra.push(`margin-top:${c.pendingTop}`); c.pendingTop = undefined; }
  return `<${outTag} style="${styleOf(el, c, extra)}">${inner}</${outTag}>`;
}

/** The letter preview as a standalone HTML document, or '' when it isn't on the page. */
export function formDocHtml(title: string): string {
  const root = typeof document !== 'undefined' ? document.getElementById('form-doc') : null;
  if (!root) return '';
  const cs = getComputedStyle(root);
  // Body text is 11pt, as in the browser's Print / Save as PDF; everything else scales with it.
  const scale = BODY_PT / (parseFloat(cs.fontSize) || 13);
  const contentPx = root.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const textPt = PAGE_PT - 2 * MARGIN_PT;
  const c: Ctx = { scale, wscale: contentPx > 0 ? textPt / contentPx : scale };
  const margin = `${MARGIN_PT}pt`;
  const body = Array.from(root.childNodes).map((n) => walk(n, false, c)).join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title>`
    + `<style>@page{size:8.5in 11in;margin:${margin}}</style></head>`
    + `<body style="font-family:${cs.fontFamily};font-size:${toPt(cs.fontSize, c)};${lineSpacing(cs)};color:${cs.color}">${body}</body></html>`;
}
