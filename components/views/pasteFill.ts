/**
 * Fill a form from pasted text (an email, term sheet or notes). Runs in the browser, no AI service.
 *
 * Two passes:
 *  1. Labeled lines ("Purchase price: $12.5M", "Seller - ABC Holdings LLC") are matched to fields by label and aliases.
 *  2. For fields still empty, simple patterns: an email address, a street address for the property,
 *     a company name ending in LLC/Inc/LP, and amounts, percentages or day counts that sit next to a field's keywords
 *     ("a purchase price of $12.5 million", "60 days of due diligence", "15% ownership").
 * Anything it can't find is left as it was, for the user to fill in.
 */

export type FillKind = 'money' | 'pct' | 'days' | 'number' | 'date' | 'select' | 'text';

export type FillField = {
  key: string;
  label: string;
  kind: FillKind;
  aliases: string[];
  options?: string[];
};

export type FillResult = { values: Record<string, string>; filled: string[] };

const norm = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9%$ ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Words in a label that say nothing about which field it is. */
const NOISE = /\b(optional|the|of|per|year|yr|\$|%)\b/g;
const cleanLabel = (s: string) => norm(s).replace(NOISE, ' ').replace(/\s+/g, ' ').trim();

const hasWords = (hay: string, needle: string) => needle.length > 0 && (` ${hay} `).includes(` ${needle} `);

/** "$12.5 million" → "12,500,000"; "250k" → "250,000"; "36.00" → "36.00". */
export function parseMoney(raw: string): string | null {
  const m = raw.replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d+)?)\s*(billion|bn|million|mm|mil|m|thousand|k)?\b/i);
  if (!m) return null;
  let n = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'billion' || unit === 'bn') n *= 1e9;
  else if (['million', 'mm', 'mil', 'm'].includes(unit)) n *= 1e6;
  else if (unit === 'thousand' || unit === 'k') n *= 1e3;
  if (!Number.isFinite(n)) return null;
  const hasCents = !unit && /\.\d{1,2}$/.test(m[1]);
  return hasCents ? n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : Math.round(n).toLocaleString('en-US');
}

const firstNumber = (raw: string) => {
  const m = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? m[1] : null;
};

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';

/** "December 18, 2026", "12/18/2026", "2026-12-18" → "2026-12-18". */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  m = s.match(new RegExp(`\\b(${MONTHS})[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i'));
  if (m) {
    const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m[1].toLowerCase().slice(0, 3)) + 1;
    return `${m[3]}-${String(mon).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  return null;
}

function normalize(f: FillField, raw: string): string | null {
  const v = raw.trim().replace(/^[“"']|[”"'.;]$/g, '').trim();
  if (!v) return null;
  switch (f.kind) {
    case 'money': return parseMoney(v);
    case 'pct': { const m = v.match(/(\d+(?:\.\d+)?)\s*%?/); return m ? m[1] : null; }
    case 'days': case 'number': return firstNumber(v);
    case 'date': return parseDate(v);
    case 'select': {
      const o = (f.options || []).find((x) => norm(v).includes(norm(x)) || norm(x).includes(norm(v)));
      if (o) return o;
      if (f.options?.includes('Yes') && /^(y|yes|true)\b/i.test(v)) return 'Yes';
      if (f.options?.includes('No') && /^(n|no|false)\b/i.test(v)) return 'No';
      return null;
    }
    default: return v;
  }
}

/** How well a written label matches a field: 0 = not at all. */
function score(label: string, f: FillField): number {
  let best = 0;
  for (const a of [f.label, ...f.aliases]) {
    const al = cleanLabel(a);
    if (!al) continue;
    if (label === al) best = Math.max(best, 100 + al.length);
    else if (hasWords(label, al)) best = Math.max(best, 50 + al.length);
    else if (hasWords(al, label) && label.length >= 4) best = Math.max(best, 20 + label.length);
  }
  return best;
}

const LABELED = /^\s*(?:[-•*]|\d{1,2}[.)])?\s*([A-Za-z][A-Za-z0-9 /&()$%’'.,-]{1,48}?)\s*(?::|=|\s[–—-]\s)\s*(.+?)\s*$/;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const STREET = /\b\d{1,6}(?:-\d{1,6})?\s+(?:[A-Z][A-Za-z.'-]*\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Place|Pl|Drive|Dr|Way|Lane|Ln|Court|Ct|Parkway|Pkwy|Plaza|Terrace|Highway|Hwy)\b\.?(?:,\s*[A-Z][A-Za-z .]+)?(?:,\s*(?:New Jersey|NJ|New York|NY)\b(?:\s+\d{5})?)?/;
const COMPANY = /\b((?:[A-Z0-9][\w&.'-]*\s+){0,6}(?:LLC|L\.L\.C\.|Inc\.?|LP|L\.P\.|LLP|Corp\.?|Corporation))\b/g;

/** Text near a keyword: up to ~60 characters after it, in the same sentence. */
function near(text: string, alias: string, pattern: RegExp): string | null {
  const words = cleanLabel(alias).split(' ').filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return null;
  const re = new RegExp(`\\b${words.join('[\\s-]+')}\\b((?:[^.;\\n]|\\.(?=\\d)){0,60})`, 'gi');
  for (const m of text.matchAll(re)) {
    const hit = m[1].match(pattern);
    if (hit) return hit[0];
  }
  // Also "N days of due diligence", "15% ownership": the value before the keyword.
  const before = new RegExp(`(${pattern.source})[^.;\\n]{0,25}?\\b${words.join('[\\s-]+')}\\b`, 'i');
  const b = text.match(before);
  return b ? b[1] : null;
}

const MONEY_RE = /\$\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:billion|bn|million|mm|mil|m|k)\b)?|\b\d[\d,]*(?:\.\d+)?\s*(?:billion|million|mm)\b/i;
const PCT_RE = /\d+(?:\.\d+)?\s*%|\d+(?:\.\d+)?\s*percent/i;
const DAYS_RE = /\d+\s*(?:\(\w+\)\s*)?(?:business\s+|calendar\s+)?days?/i;
const YEARS_RE = /\d+(?:\.\d+)?\s*-?\s*(?:years?|yrs?)\b/i;
const MONTHS_RE = /\d+\s*-?\s*months?\b/i;
const SQFT_RE = /\d[\d,]*\s*(?:rsf|rentable square feet|square feet|sq\.?\s*ft\.?|sf)\b/i;
const DATE_RE = new RegExp(`(?:${MONTHS})[a-z]*\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4}|\\b\\d{1,2}/\\d{1,2}/\\d{2,4}\\b|\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b`, 'i');

/** The pattern that finds a value for a field in running text, or null for free-text fields (those need a label). */
function patternFor(f: FillField): RegExp | null {
  if (f.kind === 'money') return MONEY_RE;
  if (f.kind === 'pct') return PCT_RE;
  if (f.kind === 'days') return DAYS_RE;
  if (f.kind === 'date') return DATE_RE;
  if (f.kind === 'number') {
    if (/years/i.test(f.label)) return YEARS_RE;
    if (/months/i.test(f.label)) return MONTHS_RE;
    if (/sq ft/i.test(f.label)) return SQFT_RE;
  }
  return null;
}

/** Read the pasted text and return the fields it could fill. */
export function fillFromText(text: string, fields: FillField[], opts: { ourName?: RegExp } = {}): FillResult {
  const values: Record<string, string> = {};
  const src = text.replace(/\r/g, '');

  // Pass 1: "Label: value" lines.
  for (const line of src.split('\n')) {
    const m = line.match(LABELED);
    if (!m) continue;
    const label = cleanLabel(m[1]);
    if (!label) continue;
    let best: FillField | null = null;
    let bestScore = 0;
    for (const f of fields) {
      if (values[f.key]) continue;
      const s = score(label, f);
      if (s > bestScore) { best = f; bestScore = s; }
    }
    if (!best) continue;
    const v = normalize(best, m[2]);
    if (v) values[best.key] = v;
  }

  // Pass 2: patterns in running text.
  for (const f of fields) {
    if (values[f.key]) continue;
    const pat = patternFor(f);
    if (!pat) continue;
    if (pat === SQFT_RE) { const m = src.match(SQFT_RE); const v = m && normalize(f, m[0]); if (v) { values[f.key] = Number(v).toLocaleString('en-US'); continue; } }
    for (const a of [f.label, ...f.aliases]) {
      const hit = near(src, a, pat);
      const v = hit && normalize(f, hit);
      if (v) { values[f.key] = v; break; }
    }
  }

  const byKey = (k: string) => fields.find((f) => f.key === k);
  // "Mike Rosen, Managing Member" → name and title.
  for (const [nk, tk] of [['contactName', 'contactTitle'], ['signerB', 'titleB']]) {
    const m = values[nk]?.match(/^([^,]+),\s*(.+)$/);
    if (m && byKey(tk) && !values[tk]) { values[nk] = m[1].trim(); values[tk] = m[2].trim(); }
  }
  if (byKey('email') && !values.email) {
    const e = src.match(EMAIL);
    if (e) values.email = e[0];
  }
  if (byKey('property') && !values.property) {
    const p = src.match(STREET);
    if (p) values.property = p[0].trim();
  }
  const companyKey = ['company', 'partyB'].find((k) => byKey(k));
  if (companyKey && !values[companyKey]) {
    const ours = opts.ourName || /hanini/i;
    for (const m of src.matchAll(COMPANY)) {
      const name = m[1].replace(/^(?:and|with|from|to|by|between|the|of|for|dear)\s+/i, '').trim();
      if (!ours.test(name) && name.split(/\s+/).length >= 2) { values[companyKey] = name; break; }
    }
  }

  return { values, filled: Object.keys(values) };
}

/** Other words people use for each LOI field. */
const ALIASES: Record<string, string[]> = {
  date: ['letter date', 'dated'],
  expires: ['expires', 'expiration', 'expiration date', 'offer expires', 'valid until', 'deadline'],
  contactTitle: ['title', 'position', 'contact title'],
  street: ['address', 'street', 'street address', 'mailing address'],
  cityStateZip: ['city', 'city state zip', 'city state'],
  email: ['email', 'e mail', 'email address'],
  ourEntity: ['hanini entity', 'our entity', 'buyer entity', 'purchaser entity', 'sponsor entity'],
  signerName: ['hanini signer', 'signer', 'signed by', 'signatory'],
  signerTitle: ['signer title', 'signatory title'],
  property: ['property', 'property address', 'site', 'premises', 'location', 'building address', 'address of property'],
  blockLots: ['block', 'lot', 'lots', 'block lot', 'block and lot', 'block lots', 'tax lot'],
  improvements: ['improvements', 'building', 'existing building'],
  price: ['purchase price', 'price', 'offer price', 'sale price'],
  deposit1: ['deposit', 'initial deposit', 'earnest money', 'first deposit', 'good faith deposit'],
  deposit2: ['additional deposit', 'second deposit'],
  escrowAgent: ['escrow agent', 'escrow', 'escrow holder', 'title company'],
  ddDays: ['due diligence', 'due diligence period', 'diligence period', 'inspection period', 'dd period'],
  financing: ['financing', 'financing contingency'],
  closingDays: ['closing', 'closing date', 'close'],
  extensionDays: ['extension', 'closing extension'],
  paDays: ['purchase agreement', 'psa', 'contract signing'],
  project: ['project', 'project description', 'the project'],
  capital: ['capital', 'capital contributions', 'equity contributions', 'contributions'],
  ourPct: ['hanini keeps', 'hanini retains', 'hanini will own', 'hanini will retain', 'hanini ownership', 'hanini share', 'hanini interest', 'sponsor ownership', 'our ownership'],
  theirPct: ['partner ownership', 'partner share', 'partner interest', 'ownership', 'ownership interest', 'equity interest'],
  issued: ['issued', 'interest issued'],
  constructionCost: ['construction cost', 'construction contract', 'gmp', 'hard costs', 'construction budget'],
  distributions: ['distributions', 'waterfall', 'cash flow'],
  fees: ['fees', 'fee'],
  partnerIsGc: ['partner is gc', 'general contractor', 'gc'],
  feeSplit: ['fee split', 'gc fee split', 'gc fee'],
  management: ['management', 'major decisions', 'governance'],
  guarantees: ['guarantees', 'guarantee', 'guaranty', 'guaranties', 'overruns'],
  exit: ['exit', 'transfers', 'transfer', 'buyout'],
  suite: ['suite', 'space', 'unit', 'premises suite'],
  rsf: ['rsf', 'rentable square feet', 'square feet', 'sq ft', 'sf', 'size'],
  guarantor: ['guarantor', 'personal guaranty'],
  use: ['use', 'permitted use'],
  termYears: ['term', 'lease term', 'initial term'],
  options: ['renewal options', 'renewal', 'options', 'option to renew'],
  rentPsf: ['base rent', 'rent', 'rent psf', 'rental rate', 'base rent psf'],
  escalation: ['escalation', 'escalations', 'annual increase', 'annual escalation', 'increases', 'bumps'],
  netType: ['additional rent', 'lease type', 'nnn', 'net'],
  freeMonths: ['free rent', 'rent abatement', 'abatement'],
  tiPsf: ['ti allowance', 'ti', 'tenant improvement allowance', 'tenant improvements', 'tia'],
  delivery: ['delivery condition', 'condition'],
  deliveryDate: ['delivery date', 'delivery', 'possession date'],
  rentStartDays: ['rent commencement', 'rent start', 'rent starts'],
  securityMonths: ['security deposit', 'security'],
  totalCost: ['total project cost', 'total cost', 'project cost', 'total development cost', 'budget', 'tdc'],
  equityPct: ['equity share', 'equity', 'equity requirement'],
  investorPct: ['investor share', 'investor', 'lp share', 'investor equity'],
  developerPct: ['developer share', 'developer equity', 'gp share', 'sponsor share'],
  predev: ['pre development', 'predevelopment', 'predev', 'pre development costs'],
  devFee: ['developer fee', 'development fee', 'dev fee'],
  approvalDate: ['site plan approval', 'approvals', 'approval date'],
  startDate: ['construction start', 'start date', 'groundbreaking'],
  returns: ['returns', 'preferred return', 'pref', 'promote'],
  control: ['control', 'removal', 'control and removal'],
  exclusivityDays: ['exclusivity', 'exclusivity period', 'exclusive period'],
};

function kindOf(label: string, type?: string): FillKind {
  if (type === 'date') return 'date';
  if (type === 'select') return 'select';
  if (/\(\$/.test(label)) return 'money';
  if (/\(%\)/.test(label)) return 'pct';
  if (/days/i.test(label)) return 'days';
  if (/\((years|months)\)|sq ft/i.test(label)) return 'number';
  return 'text';
}

/** The fill list for an LOI: its fields, with aliases and the other party's role as a label for their name. */
export function loiFillFields(fields: { key: string; label: string; type?: string; options?: string[] }[], theirRole: string, ourRole: string): FillField[] {
  const role = theirRole.toLowerCase();
  const extra: Record<string, string[]> = {
    company: [role, `${role} entity`, `${role} name`, 'company', 'legal name', 'owner', 'entity'],
    contactName: [`${role} contact`, 'contact', 'contact name', 'attention', 'attn', 'name'],
    ourEntity: [ourRole.toLowerCase()],
  };
  return fields.map((f) => ({ key: f.key, label: f.label, kind: kindOf(f.label, f.type), options: f.options, aliases: [...(ALIASES[f.key] || []), ...(extra[f.key] || [])] }));
}

/** The fill list for the NDA. */
export const NDA_FILL_FIELDS: FillField[] = [
  { key: 'partyB', label: 'Other party', kind: 'text', aliases: ['party', 'counterparty', 'company', 'legal name', 'other party', 'disclosing party', 'recipient', 'entity'] },
  { key: 'signerB', label: 'Other party signer', kind: 'text', aliases: ['signer', 'contact', 'name', 'contact name', 'attention', 'attn'] },
  { key: 'titleB', label: 'Other party signer title', kind: 'text', aliases: ['title', 'signer title', 'position'] },
  { key: 'partyA', label: 'Hanini party', kind: 'text', aliases: ['hanini entity', 'our entity', 'hanini party'] },
  { key: 'signerA', label: 'Hanini signer', kind: 'text', aliases: ['hanini signer'] },
  { key: 'titleA', label: 'Hanini signer title', kind: 'text', aliases: ['hanini title'] },
  { key: 'project', label: 'Project', kind: 'text', aliases: ['project', 'property', 'deal', 'transaction', 'site'] },
  { key: 'purpose', label: 'Purpose', kind: 'text', aliases: ['purpose', 'reason', 'discussions'] },
  { key: 'effectiveDate', label: 'Effective date', kind: 'date', aliases: ['effective date', 'date', 'effective'] },
  { key: 'termYears', label: 'Term (years)', kind: 'number', aliases: ['term', 'years', 'duration'] },
  { key: 'governingLaw', label: 'Governing law', kind: 'text', aliases: ['governing law', 'law', 'jurisdiction'] },
];
