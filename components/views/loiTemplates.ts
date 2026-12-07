/**
 * Hanini LOI master template: one letter layout (letterhead, addressee, terms table,
 * non-binding and expiration paragraphs, two signature blocks) with four sets of terms.
 * Mirrors the "Hanini LOI Master Template" Google Doc and the sample PDFs.
 */

export type LoiKind = 'psa' | 'jv' | 'lease' | 'dev';

export type FieldDef = {
  key: string;
  label: string;
  placeholder?: string;
  initial?: string;
  type?: 'text' | 'date' | 'select';
  options?: string[];
  /** Filled from the CRM contact picker. */
  crm?: boolean;
};

export type LoiValues = Record<string, string>;

export type LoiSpec = {
  card: string;
  cardSub: string;
  /** Hanini's role in the letter, e.g. "Purchaser". */
  ourRole: string;
  /** The other party's role, e.g. "Seller". */
  theirRole: string;
  re: (v: LoiValues) => string;
  intro: (v: LoiValues) => string;
  terms: (v: LoiValues) => [string, string][];
  nonBinding: (v: LoiValues) => string;
  fields: FieldDef[];
};

const B = '__________';
export const val = (v: LoiValues, k: string) => (v[k] || '').trim();
const b = (v: LoiValues, k: string) => val(v, k) || B;
const money = (v: LoiValues, k: string) => {
  const x = val(v, k);
  if (!x) return '$' + B;
  return /^[\d,.]+$/.test(x) ? '$' + x : x;
};

export function fmtDate(iso: string): string {
  if (!iso.trim()) return B;
  const d = new Date(iso.trim() + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return iso.trim();
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Fields every LOI shares: dates and the property. The people come from the parties list (FormsView), not flat fields. */
const common = (): FieldDef[] => [
  { key: 'date', label: 'Letter date', type: 'date', initial: today() },
  { key: 'expires', label: 'Offer expires', type: 'date', initial: inDays(14) },
  { key: 'property', label: 'Property address', placeholder: 'e.g. 744 Broad Street, Newark, New Jersey' },
  { key: 'projectName', label: 'Project Name', placeholder: 'Search Zoho projects…' },
];

/** The people fields the LOIs used to render flat, now filled from the parties list. Kept for paste-fill: pasted names and companies land on the parties. */
export function loiPeopleFields(theirRole: string, ourRole: string): FieldDef[] {
  return [
    { key: 'contactName', label: `${theirRole} contact name`, placeholder: 'Pick from CRM or type', crm: true },
    { key: 'contactTitle', label: `${theirRole} contact title`, placeholder: 'e.g. Managing Member', crm: true },
    { key: 'company', label: `${theirRole} legal name`, placeholder: 'e.g. ABC Holdings LLC', crm: true },
    { key: 'street', label: `${theirRole} street address`, crm: true },
    { key: 'cityStateZip', label: `${theirRole} city, state ZIP`, placeholder: 'e.g. Newark, NJ 07102', crm: true },
    { key: 'email', label: `${theirRole} email`, crm: true },
    { key: 'ourEntity', label: 'Hanini entity', placeholder: 'e.g. 744 Broad Urban Renewal LLC' },
    { key: 'signerName', label: 'Hanini signer', initial: 'Samer Hanini' },
    { key: 'signerTitle', label: 'Hanini signer title', initial: 'Managing Member' },
  ];
}

const NB = (doc: string) =>
  `This letter is a statement of intent only. Except for the Exclusivity, Brokers and Confidentiality paragraphs, which bind the parties once this letter is signed, neither party is bound unless and until both have signed and delivered ${doc}. Either party may end negotiations before then without liability.`;

const brokers = 'Each party represents that no broker is involved, and shall indemnify the other against claims by any broker it engaged.';
const confid = 'The parties shall keep the terms of this letter and all information exchanged confidential, except as disclosed to their lenders, investors, advisors and attorneys, or as required by law.';

export const LOI_SPECS: Record<LoiKind, LoiSpec> = {
  psa: {
    card: 'Purchase LOI',
    cardSub: 'Letter of intent to purchase (PSA)',
    ourRole: 'Purchaser',
    theirRole: 'Seller',
    re: (v) => `Letter of Intent, Proposed Purchase of ${b(v, 'property')}`,
    intro: (v) => `${b(v, 'ourEntity')} (“Purchaser”) is pleased to submit this letter of intent to purchase the Property described below from ${b(v, 'company')} (“Seller”). This letter sets out the principal terms on which Purchaser is prepared to proceed toward a definitive Purchase and Sale Agreement (the “Purchase Agreement”).`,
    terms: (v) => [
      ['Property', `${b(v, 'property')}${val(v, 'blockLots') ? `, known as ${val(v, 'blockLots')}` : ''}${val(v, 'improvements') ? `, ${val(v, 'improvements')}` : ''}, together with all improvements, fixtures, leases, permits, plans and intangible property relating to it (the “Property”).`],
      ['Purchaser', `${b(v, 'ourEntity')}, or its permitted assignee.`],
      ['Seller', `${b(v, 'company')}.`],
      ['Purchase Price', `${money(v, 'price')}, payable in cash at Closing, subject to customary prorations and adjustments.`],
      ['Deposit', `${money(v, 'deposit1')} within five (5) business days after the Purchase Agreement is signed, held in escrow by ${b(v, 'escrowAgent')}.${val(v, 'deposit2') ? ` A further ${money(v, 'deposit2')} when the Due Diligence Period ends, if Purchaser proceeds.` : ''} The Deposit is fully refundable until the Due Diligence Period ends.`],
      ['Due Diligence Period', `${b(v, 'ddDays')} days after Purchaser receives the Seller Deliveries, to review title, survey, zoning, environmental, physical condition, leases and financial records. Purchaser may end the Purchase Agreement for any reason during this period and receive the full Deposit back.`],
      ['Seller Deliveries', 'Within five (5) business days after the Purchase Agreement is signed: current rent roll, all leases and amendments, trailing twelve months operating statements, real estate tax bills, service contracts, existing surveys, title policy, environmental and engineering reports, and plans and permits in Seller’s possession.'],
      ['Financing', b(v, 'financing')],
      ['Title and Survey', 'Seller shall convey good and marketable fee simple title by bargain and sale deed with covenants, insurable at regular rates, free of liens and encumbrances other than permitted exceptions approved by Purchaser.'],
      ['Closing', `On or before ${b(v, 'closingDays')} days after the Due Diligence Period ends (the “Closing”)${val(v, 'extensionDays') ? `, with one (1) extension of ${val(v, 'extensionDays')} days at Purchaser’s option` : ''}.`],
      ['Closing Costs', 'Each party pays its own legal fees. Seller pays the New Jersey realty transfer fee; Purchaser pays its title insurance premium, any mansion tax and recording fees. Rents, taxes and operating expenses are prorated as of Closing.'],
      ['Condition of Property', 'The Property is sold in its “as is” condition, subject to Seller’s representations and warranties customary for a transaction of this kind, to be set out in the Purchase Agreement.'],
      ['Purchase Agreement', `Purchaser’s counsel will prepare the Purchase Agreement. The parties will work in good faith to sign it within ${b(v, 'paDays')} days after this letter is accepted.`],
      ['Exclusivity', 'While the parties negotiate the Purchase Agreement, Seller shall not market the Property or negotiate with or accept offers from any other party.'],
      ['Brokers', brokers],
      ['Confidentiality', confid],
    ],
    nonBinding: () => NB('the Purchase Agreement'),
    fields: [
      { key: 'blockLots', label: 'Block / lots', placeholder: 'e.g. Block 900, Lots 1 and 2' },
      { key: 'improvements', label: 'Improvements', placeholder: 'e.g. a 48,000 sq ft mixed-use building' },
      { key: 'price', label: 'Purchase price ($)', placeholder: 'e.g. 12,500,000' },
      { key: 'deposit1', label: 'Initial deposit ($)', placeholder: 'e.g. 250,000' },
      { key: 'deposit2', label: 'Additional deposit ($, optional)', placeholder: 'e.g. 250,000' },
      { key: 'escrowAgent', label: 'Escrow agent', placeholder: 'e.g. ABC Title Agency' },
      { key: 'ddDays', label: 'Due diligence (days)', initial: '60' },
      { key: 'financing', label: 'Financing', initial: 'No financing contingency.' },
      { key: 'closingDays', label: 'Closing (days after due diligence)', initial: '30' },
      { key: 'extensionDays', label: 'Closing extension (days, optional)', initial: '30' },
      { key: 'paDays', label: 'Sign Purchase Agreement within (days)', initial: '21' },
    ],
  },
  jv: {
    card: 'JV LOI',
    cardSub: 'Letter of intent to joint venture',
    ourRole: 'Hanini',
    theirRole: 'Partner',
    re: (v) => `Letter of Intent to Joint Venture, ${b(v, 'property')}`,
    intro: (v) => `${b(v, 'ourEntity')} (“Hanini”) is pleased to set out the principal terms of a proposed joint venture with ${b(v, 'company')} (“Partner”) for the development of the Project described below. This letter is a basis for negotiating a definitive operating agreement (the “Operating Agreement”).`,
    terms: (v) => {
      const t: [string, string][] = [
        ['Venture and Purpose', `A joint venture to develop and own ${b(v, 'property')}${val(v, 'project') ? `, ${val(v, 'project')}` : ''} (the “Project”), held through a single-purpose limited liability company (the “Company”).`],
        ['Members', `${b(v, 'ourEntity')} (“Hanini”) and ${b(v, 'company')} (“Partner”).`],
        ['Capital Contributions', b(v, 'capital')],
        ['Ownership Interests', `Hanini ${b(v, 'ourPct')}%; Partner ${b(v, 'theirPct')}%${val(v, 'issued') ? `, issued ${val(v, 'issued')}` : ''}.`],
      ];
      if (val(v, 'constructionCost')) t.push(['Project Construction Costs', `Approximately ${money(v, 'constructionCost')} in hard costs, per the approved budget.`]);
      t.push(
        ['Distributions', b(v, 'distributions')],
        ['Fees', b(v, 'fees')],
      );
      if (val(v, 'partnerIsGc') !== 'No') t.push(['Construction Contract', `Partner is engaged as general contractor under a Guaranteed Maximum Price contract on AIA A102-2017, at a market fee${val(v, 'feeSplit') ? `, with the fee split ${val(v, 'feeSplit')}` : ''}, signed with the Operating Agreement.`]);
      t.push(
        ['Management and Major Decisions', b(v, 'management')],
        ['Guarantees', b(v, 'guarantees')],
        ['Transfers and Exit', b(v, 'exit')],
        ['Exclusivity', 'While the parties negotiate the Operating Agreement, neither party shall discuss a similar arrangement for the Project with anyone else.'],
        ['Brokers', brokers],
        ['Confidentiality', confid],
      );
      return t;
    },
    nonBinding: () => NB('the Operating Agreement'),
    fields: [
      { key: 'project', label: 'Project description', placeholder: 'e.g. a planned 120-unit residential building' },
      { key: 'capital', label: 'Capital contributions', initial: 'Hanini contributes the land and pre-development work. Additional capital, if needed, is called in proportion to ownership.' },
      { key: 'ourPct', label: 'Hanini ownership (%)', placeholder: 'e.g. 85' },
      { key: 'theirPct', label: 'Partner ownership (%)', placeholder: 'e.g. 15' },
      { key: 'issued', label: 'Partner interest issued when', placeholder: 'e.g. at substantial completion of the Project' },
      { key: 'constructionCost', label: 'Construction cost ($, optional)', placeholder: 'e.g. 25,500,000' },
      { key: 'distributions', label: 'Distributions', initial: 'Cash flow is paid first to return capital, then an 8% preferred return, then split in proportion to ownership.' },
      { key: 'fees', label: 'Fees', initial: 'Development fee of 4% of hard and soft costs to Hanini. All fees are paid by the Company.' },
      { key: 'partnerIsGc', label: 'Partner is the GC (GMP)', type: 'select', options: ['Yes', 'No'], initial: 'Yes' },
      { key: 'feeSplit', label: 'GC fee split (optional)', placeholder: 'e.g. Partner 80%, Hanini 20%' },
      { key: 'management', label: 'Management and major decisions', initial: 'Hanini is the managing member. Major decisions (sale, refinancing, budget changes over 5%, new members) need both Members’ approval.' },
      { key: 'guarantees', label: 'Guarantees', initial: 'Construction loan guarantees are provided by Hanini. Partner provides payment and performance bonds.' },
      { key: 'exit', label: 'Transfers and exit', initial: 'No transfer without the other Member’s consent. After five (5) years, either Member may start a buy-sell.' },
    ],
  },
  lease: {
    card: 'Lease LOI',
    cardSub: 'Letter of intent to lease (commercial)',
    ourRole: 'Landlord',
    theirRole: 'Tenant',
    re: (v) => `Letter of Intent to Lease, ${b(v, 'suite')}, ${b(v, 'property')}`,
    intro: (v) => `${b(v, 'ourEntity')} (“Landlord”) is pleased to set out the principal terms on which it would lease the Premises described below to ${b(v, 'company')} (“Tenant”). This letter is a basis for negotiating a definitive lease (the “Lease”).`,
    terms: (v) => [
      ['Premises', `${b(v, 'suite')} at ${b(v, 'property')}, about ${b(v, 'rsf')} rentable square feet (the “Premises”).`],
      ['Landlord', `${b(v, 'ourEntity')}.`],
      ['Tenant', `${b(v, 'company')}.${val(v, 'guarantor') ? ` Guarantor: ${val(v, 'guarantor')}.` : ''}`],
      ['Permitted Use', `${b(v, 'use')}, and no other use without Landlord’s consent.`],
      ['Term and Options', `${b(v, 'termYears')} years${val(v, 'options') ? `, with ${val(v, 'options')}` : ''}.`],
      ['Base Rent', `${money(v, 'rentPsf')} per rentable square foot per year, increasing ${b(v, 'escalation')}% each year, paid monthly in advance.`],
      ['Additional Rent', val(v, 'netType') === 'Base year' ? 'Tenant pays its share of increases in real estate taxes and operating expenses over a base year of the first lease year, and its own utilities.' : 'Tenant pays its share of real estate taxes, insurance and common area charges on a triple net basis, and its own utilities.'],
      ['Free Rent and Allowance', `${b(v, 'freeMonths')} months of free base rent; tenant improvement allowance of ${money(v, 'tiPsf')} per rentable square foot.`],
      ['Delivery Condition', `${b(v, 'delivery')}, on or about ${fmtDate(val(v, 'deliveryDate'))}. Rent starts ${b(v, 'rentStartDays')} days after delivery.`],
      ['Security Deposit', `${b(v, 'securityMonths')} months of base rent.`],
      ['Signage', 'Storefront or building sign per Landlord’s criteria and local law, at Tenant’s cost.'],
      ['Assignment', 'No assignment or subletting without Landlord’s consent, not to be unreasonably withheld.'],
      ['Lease Form', 'Landlord’s standard lease form.'],
      ['Brokers', brokers],
      ['Confidentiality', confid],
    ],
    nonBinding: () => 'This letter is a statement of intent only. Except for the Brokers and Confidentiality paragraphs, which bind the parties once this letter is signed, neither party is bound unless and until both have signed and delivered the Lease. Landlord may continue to market the Premises until then.',
    fields: [
      { key: 'suite', label: 'Suite / space', placeholder: 'e.g. Retail Suite 1A' },
      { key: 'rsf', label: 'Rentable sq ft', placeholder: 'e.g. 2,400' },
      { key: 'guarantor', label: 'Guarantor (optional)', placeholder: 'e.g. Jane Smith, personally, for three lease years' },
      { key: 'use', label: 'Permitted use', placeholder: 'e.g. Cafe and bakery with on-site seating' },
      { key: 'termYears', label: 'Term (years)', initial: '10' },
      { key: 'options', label: 'Renewal options (optional)', initial: 'one (1) renewal option of five (5) years at fair market rent' },
      { key: 'rentPsf', label: 'Base rent ($ per sq ft per year)', placeholder: 'e.g. 36.00' },
      { key: 'escalation', label: 'Annual increase (%)', initial: '3' },
      { key: 'netType', label: 'Additional rent', type: 'select', options: ['Triple net', 'Base year'], initial: 'Triple net' },
      { key: 'freeMonths', label: 'Free rent (months)', initial: '3' },
      { key: 'tiPsf', label: 'TI allowance ($ per sq ft)', placeholder: 'e.g. 40.00' },
      { key: 'delivery', label: 'Delivery condition', initial: 'Vanilla box' },
      { key: 'deliveryDate', label: 'Delivery date', type: 'date' },
      { key: 'rentStartDays', label: 'Rent starts (days after delivery)', initial: '90' },
      { key: 'securityMonths', label: 'Security deposit (months)', initial: '2' },
    ],
  },
  dev: {
    card: 'Development LOI',
    cardSub: 'Development partnership with a capital partner',
    ourRole: 'Developer',
    theirRole: 'Investor',
    re: (v) => `Letter of Intent, Development Partnership for ${b(v, 'property')}`,
    intro: (v) => `${b(v, 'ourEntity')} (“Developer”) is pleased to set out the principal terms of a proposed development partnership with ${b(v, 'company')} (“Investor”) for the Project described below. This letter is a basis for negotiating a definitive joint venture agreement (the “JV Agreement”).`,
    terms: (v) => [
      ['Project', `${b(v, 'project')} at ${b(v, 'property')} (the “Project”).`],
      ['Developer', `${b(v, 'ourEntity')}.`],
      ['Capital Partner', `${b(v, 'company')}.`],
      ['Project Budget', `Total project cost of about ${money(v, 'totalCost')}, funded ${b(v, 'equityPct')}% by equity and the rest by a construction loan.`],
      ['Equity', `Investor ${b(v, 'investorPct')}% and Developer ${b(v, 'developerPct')}% of required equity.`],
      ['Pre-Development Costs', `Developer’s pre-development costs of about ${money(v, 'predev')} are credited as Developer capital at closing of the construction loan.`],
      ['Developer Fee', `${b(v, 'devFee')}% of total project cost excluding land and financing costs, paid 25% at loan closing and the rest monthly during construction.`],
      ['Entitlements and Schedule', `Developer obtains final site plan approval by ${fmtDate(val(v, 'approvalDate'))}; construction starts by ${fmtDate(val(v, 'startDate'))}.`],
      ['Returns', b(v, 'returns')],
      ['Guarantees and Cost Overruns', b(v, 'guarantees')],
      ['Control and Removal', b(v, 'control')],
      ['Exclusivity', `For ${b(v, 'exclusivityDays')} days after this letter is signed, Developer shall not seek other equity for the Project.`],
      ['Brokers', brokers],
      ['Confidentiality', confid],
    ],
    nonBinding: () => NB('the JV Agreement'),
    fields: [
      { key: 'project', label: 'Project description', placeholder: 'e.g. Ground-up 200-unit multifamily with 8,000 sq ft retail' },
      { key: 'totalCost', label: 'Total project cost ($)', placeholder: 'e.g. 80,000,000' },
      { key: 'equityPct', label: 'Equity share of cost (%)', initial: '35' },
      { key: 'investorPct', label: 'Investor share of equity (%)', initial: '90' },
      { key: 'developerPct', label: 'Developer share of equity (%)', initial: '10' },
      { key: 'predev', label: 'Pre-development costs ($)', placeholder: 'e.g. 1,500,000' },
      { key: 'devFee', label: 'Developer fee (%)', initial: '3.5' },
      { key: 'approvalDate', label: 'Site plan approval by', type: 'date' },
      { key: 'startDate', label: 'Construction start by', type: 'date' },
      { key: 'returns', label: 'Returns', initial: '8% preferred return to all equity, then 80/20 to Investor and Developer up to a 15% IRR, then 70/30 after that.' },
      { key: 'guarantees', label: 'Guarantees and overruns', initial: 'Completion and carve-out guarantees from Developer’s principal. Overruns above contingency are funded by Developer up to its fee, then pro rata.' },
      { key: 'control', label: 'Control and removal', initial: 'Developer manages day to day. Investor approves budget, schedule, financing and sale. Investor may remove Developer for cause.' },
      { key: 'exclusivityDays', label: 'Exclusivity (days)', initial: '60' },
    ],
  },
};

/** The four input groups on the Forms page, in order. */
export type FormSection = 'people' | 'property' | 'financials' | 'terms';
export const FORM_SECTIONS: { id: FormSection; title: string }[] = [
  { id: 'people', title: 'People' },
  { id: 'property', title: 'Property or Project Description' },
  { id: 'financials', title: 'Financials' },
  { id: 'terms', title: 'Terms' },
];
const PEOPLE_KEYS = new Set(['guarantor']);
const PROPERTY_KEYS = new Set(['property', 'projectName', 'blockLots', 'improvements', 'project', 'rsf', 'suite', 'use']);
const FINANCIAL_KEYS = new Set([
  'price', 'deposit1', 'deposit2', 'escrowAgent', 'financing',
  'capital', 'ourPct', 'theirPct', 'constructionCost', 'distributions', 'fees', 'feeSplit',
  'rentPsf', 'escalation', 'netType', 'freeMonths', 'tiPsf', 'securityMonths',
  'totalCost', 'equityPct', 'investorPct', 'developerPct', 'predev', 'devFee', 'returns',
]);
export const sectionOf = (key: string): FormSection => (PEOPLE_KEYS.has(key) ? 'people' : PROPERTY_KEYS.has(key) ? 'property' : FINANCIAL_KEYS.has(key) ? 'financials' : 'terms');

/** A form's fields grouped by section; Terms opens with the letter dates. */
export function fieldsBySection(kind: LoiKind): Record<FormSection, FieldDef[]> {
  const out: Record<FormSection, FieldDef[]> = { people: [], property: [], financials: [], terms: [] };
  for (const f of allFields(kind)) out[sectionOf(f.key)].push(f);
  const first = ['date', 'expires'];
  out.terms.sort((a, z) => (first.includes(a.key) ? first.indexOf(a.key) : 99) - (first.includes(z.key) ? first.indexOf(z.key) : 99));
  return out;
}

export function allFields(kind: LoiKind): FieldDef[] {
  const s = LOI_SPECS[kind];
  return [...common(), ...s.fields];
}

export function initialValues(kind: LoiKind): LoiValues {
  const v: LoiValues = {};
  for (const f of allFields(kind)) v[f.key] = f.initial || '';
  return v;
}

/** One party to an LOI, as the parties list in FormsView stores it. */
export type LoiParty = { contactName: string; company: string; street: string; cityStateZip: string; email: string; signer: string; signerTitle: string };

function joinNames(names: string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** The whole letter as plain text, for "Copy text". The people come from the parties list: parties[0] is Hanini, the rest are the other side. */
export function loiPlainText(kind: LoiKind, v: LoiValues, parties: LoiParty[], brandName = 'Hanini Group'): string {
  const s = LOI_SPECS[kind];
  const pb = (x: string) => (x || '').trim() || B;
  const to = parties.slice(1).map((p) => [
    p.contactName.trim() && `${p.contactName.trim()}${p.signerTitle.trim() ? ', ' + p.signerTitle.trim() : ''}`,
    p.company.trim(), p.street.trim(), p.cityStateZip.trim(), p.email.trim(),
  ].filter(Boolean).join('\n')).join('\n\n');
  const dear = joinNames(parties.slice(1).map((p) => p.contactName.trim()).filter(Boolean)) || B;
  const ours = parties[0];
  const terms = s.terms(v).map(([k, t], i) => `${i + 1}. ${k}. ${t}`).join('\n\n');
  return [
    `${brandName.toUpperCase()}\n87 Halsey Street, Newark, New Jersey 07102`,
    fmtDate(val(v, 'date')),
    'VIA EMAIL\n' + (to || B),
    'Re: ' + s.re(v),
    `Dear ${dear}:`,
    s.intro(v),
    'PROPOSED TERMS',
    terms,
    'Non-Binding. ' + s.nonBinding(v),
    `Expiration. This letter expires at 5:00 p.m. Eastern Time on ${fmtDate(val(v, 'expires'))} unless ${s.theirRole} signs and returns a copy before then.`,
    'We look forward to working with you.\n\nSincerely,',
    `${s.ourRole.toUpperCase()}\n${pb(ours?.company || '')}\nBy: ____________________\nName: ${pb(ours?.signer || '')}\nTitle: ${pb(ours?.signerTitle || '')}\nDate: ____________`,
    ...parties.slice(1).map((p) => `AGREED AND ACCEPTED: ${s.theirRole.toUpperCase()}\n${pb(p.company)}\nBy: ____________________\nName: ${pb(p.contactName)}\nTitle: ${pb(p.signerTitle)}\nDate: ____________`),
  ].join('\n\n');
}
