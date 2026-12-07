// Made-up sample roster, CRM contacts, meeting notes and agenda notes, shaped like the
// projectRoster, crmContacts, meetings and agendaNotes loaders in reference/data-loaders.js.

import type { AgendaNoteRow, CrmContactRow, MeetingRow, ProformaFact, ProformaLine, ProformaMeta, ProformaScenario, ProformaSection, RosterRow } from '../types';
import { weekKey } from '../rules';

// Column layout of the sample Roster tab (the live one is read from the sheet's header row).
export const SAMPLE_ROSTER_HEADER = ['Row ID', 'Project', 'Tier 1', 'Tier 2', 'Role', 'Level', 'Firm', 'Contact', 'Contact Email', 'CRM Contact ID', 'Phone'];

type R = [string, string, string, string, string, string, string, string, string];
const P609 = 'HD609BRO-609 Broad St Mixed Use';
const P153 = 'UC153HAL-J04 Halsey Interior Fit-out';
const raw: [string, R][] = [
  [P609, ['Development', 'Sponsors', 'Managing Sponsor', 'Lead', 'Hanini Development', 'Sample Person A', 'person.a@example.com', '', '555-0101']],
  [P609, ['Development', 'Development', 'Project Manager', 'Lead', 'Hanini Development', 'Sample Person B', 'person.b@example.com', '', '555-0102']],
  [P609, ['Development', 'Development', 'Assistant PM', 'Support', 'Hanini Development', '', '', '', '']],
  [P609, ['Legal', 'Land Use', 'Land use counsel', 'Lead', 'Example Law LLP', 'Avery Example', 'avery@example-law.test', '', '555-0110']],
  [P609, ['Design', 'Architecture', 'Architect of record', 'Lead', 'Example Architects', 'Jordan Sample', 'jordan@example-arch.test', '', '555-0120']],
  [P609, ['Design', 'MEP', 'MEP engineer', 'Lead', 'Sample MEP Co', '', '', '', '']],
  [P609, ['Construction', 'General Contractor', 'GC', 'Lead', 'Urban Core Builders', 'Sample PM D', 'pm.d@example.com', '', '555-0130']],
  [P609, ['Lender Group', 'Construction Lender', 'Loan officer', 'Lead', 'Sample Community Bank', 'Casey Example', 'casey@example-bank.test', '', '555-0140']],
  [P153, ['Construction', 'Construction Manager', 'Superintendent', 'Lead', 'Urban Core Builders', 'Sample PM D', 'pm.d@example.com', '', '555-0130']],
  [P153, ['Design', 'Architecture', 'Interior architect', 'Lead', 'Example Interiors', 'Riley Placeholder', 'riley@example-int.test', '', '']],
];

const COLMAP = JSON.stringify({ _n: 11, row_id: 'A', project: 'B', tier1: 'C', tier2: 'D', role: 'E', level: 'F', firm: 'G', contact: 'H', contact_email: 'I', crm_id: 'J', phone: 'K' });

export function sampleRoster(): RosterRow[] {
  return raw.map(([project, r], i) => ({
    id: String(i + 1), sheet_row: i + 2, project,
    tier1: r[0], tier2: r[1], role: r[2], level: r[3], firm: r[4], contact: r[5], contact_email: r[6], crm_id: r[7], phone: r[8],
    colmap: COLMAP,
  }));
}

export const sampleCrmContacts: CrmContactRow[] = [
  { id: '7000000000001', name: 'Avery Example', company: 'Example Law LLP', title: 'Partner', email: 'avery@example-law.test', mobile: '555-0110' },
  { id: '7000000000002', name: 'Jordan Sample', company: 'Example Architects', title: 'Principal', email: 'jordan@example-arch.test', mobile: '555-0120' },
  { id: '7000000000003', name: 'Casey Example', company: 'Sample Community Bank', title: 'Vice President', email: 'casey@example-bank.test', mobile: '555-0140' },
  { id: '7000000000004', name: 'Riley Placeholder', company: 'Example Interiors', title: 'Designer', email: 'riley@example-int.test', mobile: '' },
  { id: '7000000000005', name: 'Morgan Sample', company: 'Sample MEP Co', title: 'Project Engineer', email: 'morgan@sample-mep.test', mobile: '555-0150' },
  { id: '7000000000006', name: 'Taylor Example', company: 'Sample MEP Co', title: 'Principal', email: 'taylor@sample-mep.test', mobile: '555-0151' },
  { id: '7000000000007', name: 'Quinn Testcase', company: 'Example Surveyors', title: 'Surveyor', email: 'quinn@example-survey.test', mobile: '' },
];

const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
const doc = (id: string) => 'https://docs.google.com/document/d/' + id + '/edit';

// Rows as the meetings loader produces them; `title` is kept so the route can filter like Drive's "title contains".
export const sampleMeetings: (MeetingRow & { title: string })[] = [
  { id: 'sample-doc-1', title: '609 Broad weekly - 2026/11/18 10:00 EST - Notes by Gemini', meeting: '609 Broad weekly', date: daysAgo(7), summary: 'The team reviewed the lender’s draft term sheet and agreed to push back on the completion guarantee. The architect will issue the 50% DD set next week.', next_steps: 'Sample Person B will send comments on the term sheet to the lender\nJordan Sample will circulate the DD set\nAvery Example will confirm the planning board hearing date', url: doc('sample-doc-1'), owner: 'Sample Person B' },
  { id: 'sample-doc-2', title: '609 Broad weekly - 2026/11/11 10:00 EST - Notes by Gemini', meeting: '609 Broad weekly', date: daysAgo(14), summary: 'Discussion focused on the MEP coordination schedule and the retail tenant LOI.', next_steps: 'Sample Person A will follow up on the LOI\nThe MEP engineer will send revised load calculations…', url: doc('sample-doc-2'), owner: 'Sample Person B' },
  { id: 'sample-doc-3', title: '609 Broad lender call - 2026/11/03 14:00 EST - Notes by Gemini', meeting: '609 Broad lender call', date: daysAgo(22), summary: 'The lender walked through the appraisal timeline and closing conditions.', next_steps: '', url: doc('sample-doc-3'), owner: 'Sample Person A' },
  { id: 'sample-doc-4', title: 'UC 609 Broad site logistics - 2026/11/20 08:30 EST - Notes by Gemini', meeting: 'UC 609 Broad site logistics', date: daysAgo(5), summary: 'Urban Core reviewed crane placement and street closure permits for 609 Broad.', next_steps: 'Sample PM D will file the street opening permit', url: doc('sample-doc-4'), owner: 'Sample PM D' },
  { id: 'sample-doc-5', title: 'UC 153 Halsey OAC - 2026/11/19 09:00 EST - Notes by Gemini', meeting: 'UC 153 Halsey OAC', date: daysAgo(6), summary: 'Owner-architect-contractor meeting: millwork submittals approved, two RFIs open on ceiling heights.', next_steps: 'Riley Placeholder will answer RFIs 14 and 15\nSample PM D will update the three-week lookahead', url: doc('sample-doc-5'), owner: 'Sample PM D' },
  { id: 'sample-doc-6', title: '12 Main kickoff - 2026/10/28 11:00 EST - Notes by Gemini', meeting: '12 Main kickoff', date: daysAgo(28), summary: 'Kickoff for the 12 Main St rehab: scope, budget and team roles.', next_steps: 'Sample Person B will set up the weekly meeting', url: doc('sample-doc-6'), owner: 'Sample Person B' },
];

/** Sample Agenda tab rows for this week and last week (so the "Last week" fallback is visible). */
export function sampleAgendaNotes(): AgendaNoteRow[] {
  const now = new Date();
  const wk = weekKey(now), prev = weekKey(now, 1);
  const rows: Omit<AgendaNoteRow, 'id'>[] = [
    { project: P609, week: prev, section: 'Schedule and critical path', item: 'Current phase and next milestone', last_week: '', this_week: 'Financing phase; term sheet due', upcoming: '', source: 'sample notes' },
    { project: P609, week: wk, section: 'Schedule and critical path', item: 'Current phase and next milestone', last_week: '', this_week: 'Term sheet received; DD set at 50%', upcoming: 'Lender appraisal kickoff', source: '609 Broad weekly' },
    { project: P609, week: wk, section: 'Schedule and critical path', item: 'Slipped phase dates and what’s driving them', last_week: 'Permitting moved two weeks', this_week: 'No new slips', upcoming: '', source: '609 Broad weekly' },
    { project: P609, week: wk, section: 'Entitlements and approvals', item: 'Planning board, zoning, landmarks/SHPO submissions and hearings', last_week: 'Application filed', this_week: 'Hearing date to be confirmed', upcoming: 'Planning board hearing', source: '609 Broad weekly' },
    { project: P609, week: wk, section: 'Design', item: 'Stage: schematic, DD, CDs, permit set', last_week: '', this_week: 'DD at 50%', upcoming: '100% DD in three weeks', source: '609 Broad weekly' },
    { project: P609, week: wk, section: 'Financing and capital', item: 'Debt: term sheets, appraisal, loan commitment, closing conditions', last_week: 'Waiting on lender', this_week: 'Comments on completion guarantee sent', upcoming: 'Appraisal', source: '609 Broad weekly' },
    { project: P609, week: wk, section: 'Risks and decisions needed', item: 'Decisions needed from sponsors this week', last_week: '', this_week: 'Approve guarantee position', upcoming: '', source: '609 Broad weekly' },
    { project: P153, week: wk, section: 'Construction, when active', item: 'Change orders and RFIs needing decisions', last_week: 'RFI 12 closed', this_week: 'RFIs 14 and 15 open', upcoming: 'CO 3 pricing', source: 'UC 153 Halsey OAC' },
  ];
  return rows.map((r, i) => ({ id: String(i + 2), ...r }));
}

/** Sample Sources & Uses (744 Broad, from the HDFM master model) for local dev without credentials. */
/** "$48,420,000" * 0.96 -> "$46,483,200" (sample data only). */
const scaleMoney = (v: string, f: number) => {
  const n = parseFloat(v.replace(/[^0-9.]/g, ''));
  return v.startsWith('$') && !isNaN(n) ? '$' + Math.round(n * f).toLocaleString('en-US') : v;
};

export function sampleProforma(): { sections: ProformaSection[]; meta: ProformaMeta } {
  const line = (label: string, pct: string, perGsf: string, perUnit: string, amount: string, isTotal = false): ProformaLine =>
    ({ label, pct, perGsf, perUnit, amount, ...(isTotal ? { isTotal: true } : {}) });
  const sections: ProformaSection[] = [
    {
      title: 'Uses',
      lines: [
        line('Acquisition Costs', '22.37%', '$77', '$106,652', '$48,420,000'),
        line('Financing & Legal Fees', '3.47%', '$12', '$16,532', '$7,505,653'),
        line('Hard Costs', '52.64%', '$181', '$250,992', '$113,950,150'),
        line('Soft Costs', '5.31%', '$18', '$25,302', '$11,486,936'),
        line('Developer Fee', '8.69%', '$30', '$41,444', '$18,815,563'),
        line('Reserves & Escrows', '1.45%', '$5', '$6,895', '$3,130,426'),
        line('Capitalized Interest', '6.08%', '$21', '$28,983', '$13,158,246'),
        line('Total Uses', '', '$344', '$476,800', '$216,466,975', true),
      ],
    },
    {
      title: 'Construction Sources',
      lines: [
        line('Ground lease', '0.0%', '$0', '–', '–'),
        line('C-pace', '0.0%', '$0', '–', '–'),
        line('Bank Construction', '67.4%', '$232', '$321,590', '$146,001,978'),
        line('LIHTC Bridge', '75.2%', '$27', '$37,125', '$16,854,681'),
        line('FHTC Bridge', '86.3%', '$38', '$52,912', '$24,022,116'),
        line('SHTC Bridge', '86.3%', '$0', '–', '–'),
        line('ASPIRE Bridge', '86.3%', '$0', '–', '–'),
        line('Pref Equity', '95.6%', '$32', '$44,053', '$20,000,000'),
        line('Deferred Developer Fee', '95.6%', '$0', '–', '–'),
        line('LP Equity', '95.6%', '$0', '–', '–'),
        line('GP Equity', '100.0%', '$15', '$21,119', '$9,588,200'),
        line('Total Sources', '', '$344', '$476,800', '$216,466,975', true),
      ],
    },
    {
      title: 'Perm Sources',
      lines: [
        line('Ground lease', '0.0%', '$0', '–', '–'),
        line('C-pace', '0.0%', '$0', '–', '–'),
        line('Freddie Loan', '67.4%', '$232', '$321,590', '$146,001,978'),
        line('LIHTC Proceeds', '75.6%', '$28', '$39,079', '$17,741,770'),
        line('FHTC Proceeds', '87.3%', '$40', '$55,697', '$25,286,438'),
        line('SHTC Proceeds', '87.3%', '$0', '–', '–'),
        line('ASPIRE', '87.3%', '$0', '–', '–'),
        line('Pref Equity', '87.3%', '$0', '–', '–'),
        line('Deferred Developer Fee', '87.3%', '$0', '–', '–'),
        line('LP Equity', '95.6%', '$28', '$39,314', '$17,848,590'),
        line('GP Equity', '100.0%', '$15', '$21,119', '$9,588,200'),
        line('Total Perm Sources', '', '$344', '$476,800', '$216,466,975', true),
      ],
    },
  ];
  // Metrics, building facts, timeline and scenarios below are made-up placeholders for local dev.
  const details: Record<string, ProformaFact[]> = {
    '24COMM': [
      { label: 'Address', value: '24 Sample St, Newark, NJ' }, { label: 'Type', value: 'Historic Rehab' }, { label: 'Uses', value: 'Multifamily, Retail' },
      { label: 'Units', value: '157' }, { label: 'Unit mix', value: '11 Studio · 121 1 BR · 18 2 BR · 7 3 BR' },
      { label: 'Gross SF', value: '201,600' }, { label: 'Residential SF', value: '120,000' }, { label: 'Retail SF', value: '6,600' },
      { label: 'Amenity/BOH SF', value: '75,000' }, { label: 'Stories', value: '20 · 2 buildings' }, { label: 'Land area', value: '17,638 SF' },
    ],
    '744BRO': [
      { label: 'Address', value: '1 Sample St, Newark, NJ' }, { label: 'Type', value: 'Historic Rehab' }, { label: 'Uses', value: 'Multifamily, Retail' },
      { label: 'Units', value: '470' }, { label: 'Unit mix', value: '73 Studio · 318 1 BR · 59 2 BR · 20 3 BR' },
      { label: 'Gross SF', value: '636,370' }, { label: 'Residential SF', value: '361,870' }, { label: 'Retail SF', value: '97,500' },
      { label: 'Amenity/BOH SF', value: '177,000' }, { label: 'Stories', value: '35' },
    ],
  };
  const sc = (code: string, name: string, summary: string, selected: boolean, inputs: Record<string, string>, websiteLive = true): ProformaScenario =>
    ({ code, name, summary, selected, inputs, websiteLive, details: details[code] });
  const scenarios: ProformaScenario[] = [
    sc('77UNIV', 'Base', 'Internal · Bank Sr Loan → Permanent Loan · $130', true,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Bank Sr Loan', 'Takeout Loan': 'Permanent Loan', Incentives: '', 'Closing Date': 'Aug 2026', 'Construction Period (Mo)': '18', 'Pref Equity': '$0', 'Deferred dev fee': '10%', 'Exit Cap Rate': '5.75%' }),
    sc('24COMM', 'Base', 'Internal · Bank Sr Loan → Permanent Loan · $110', false,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Bank Sr Loan', 'Takeout Loan': 'Permanent Loan', Incentives: '', 'Closing Date': 'Dec 2027', 'Construction Period (Mo)': '20', 'Pref Equity': '$0', 'Deferred dev fee': '100%', 'Exit Cap Rate': '5.00%' }),
    sc('24COMM', '$110', 'Internal · Bank Sr Loan → HUD 223(f) · $110 · 4% LIHTC+FHTC', false,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Bank Sr Loan', 'Takeout Loan': 'HUD 223(f)', Incentives: '4% LIHTC + FHTC', 'Closing Date': 'Dec 2027', 'Construction Period (Mo)': '20', 'Pref Equity': '$0', 'Deferred dev fee': '30%', 'Exit Cap Rate': '5.00%' }, false),
    sc('24COMM', 'Freddie', 'Sample Lender · Freddie → Freddie · $120 · 4% LIHTC+FHTC', true,
      { Source: 'Bank Quote', Lender: 'Sample Lender', 'Construction Loan': 'Freddie', 'Takeout Loan': 'Freddie', Incentives: '4% LIHTC + FHTC', 'Closing Date': 'Dec 2027', 'Construction Period (Mo)': '20', 'Pref Equity': '$2,000,000', 'Deferred dev fee': '0%', 'Exit Cap Rate': '5.00%' }),
    sc('744BRO', 'Base', 'Internal · Bank Sr Loan → Permanent Loan · $130 · 4% LIHTC+FHTC', false,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Bank Sr Loan', 'Takeout Loan': 'Permanent Loan', Incentives: '4% LIHTC + FHTC', 'Closing Date': 'Aug 2027', 'Construction Period (Mo)': '20', 'Pref Equity': '$0', 'Deferred dev fee': '50%', 'Exit Cap Rate': '6.00%' }),
    sc('744BRO', 'Freddie', 'Internal · Freddie → Freddie · $130 · 4% LIHTC+FHTC', true,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Freddie', 'Takeout Loan': 'Freddie', Incentives: '4% LIHTC + FHTC', 'Closing Date': 'Jun 2027', 'Construction Period (Mo)': '20', 'Pref Equity': '$20,000,000', 'Deferred dev fee': '0%', 'Exit Cap Rate': '6.00%' }),
    sc('260WAS', 'Base', 'Internal · Bank Sr Loan → Permanent Loan · $250', true,
      { Source: 'Internal', Lender: '', 'Construction Loan': 'Bank Sr Loan', 'Takeout Loan': 'Permanent Loan', Incentives: '', 'Closing Date': 'Mar 2027', 'Construction Period (Mo)': '24', 'Pref Equity': '$0', 'Deferred dev fee': '0%', 'Exit Cap Rate': '5.50%' }),
  ];
  const meta: ProformaMeta = {
    project: '744 Broad', code: '744BRO', scenario: 'Internal · Freddie → Freddie · $130 · 4% LIHTC+FHTC',
    scenarioName: 'Freddie', feedLive: true, settled: true,
    metrics: [
      { label: 'Forward Year NOI', value: '$14,000,000' }, { label: 'Cash on Cash', value: '4.00%' },
      { label: 'Stabilized Year NOI', value: '$12,000,000' }, { label: 'Non-Subsidized Yield (un-trended)', value: '5.50%' },
      { label: 'Exit Cap Rate', value: '6.00%' }, { label: 'Non-Subsidized Yield (trended)', value: '6.50%' },
      { label: 'Sales Cost', value: '4.00%' }, { label: 'Exit Value', value: '$240,000,000' },
      { label: 'Subsidized Yield (un-trended)', value: '7.00%' }, { label: 'MOIC', value: '3.0x' },
      { label: 'Subsidized Yield (trended)', value: '8.00%' }, { label: 'Profit', value: '$75,000,000' }, { label: 'IRR', value: '16.0%' },
    ],
    building: [
      { label: 'Address', value: '1 Sample St' }, { label: 'City, State', value: 'Newark, NJ' },
      { label: 'Uses', value: 'Multifamily, Retail' }, { label: 'Type', value: 'Historic Rehab' },
      { label: 'Gross Buildable Area', value: '630,000 SF' }, { label: 'Stories', value: '35' }, { label: 'Units', value: '450' },
    ],
    timeline: [
      { label: 'Predevelopment Start', month: 'Month -17', date: 'Jan-2026' },
      { label: 'Acquisition Closing (Month 0)', month: 'Month 0', date: 'Jun-2027' },
      { label: 'Construction Closing', month: 'Month 0', date: 'Jun-2027' },
      { label: 'Construction Start', month: 'Month 1', date: 'Jul-2027' },
      { label: 'Construction Complete', month: 'Month 20', date: 'Feb-2029' },
      { label: 'Lease Start', month: 'Month 21', date: 'Mar-2029' },
      { label: 'Stabilization', month: 'Month 34', date: 'Apr-2030' },
      { label: 'Disposition', month: 'Month 118', date: 'Apr-2037' },
    ],
    scenarios,
    snapshots: [{
      // A saved snapshot of the active project's other scenario, for the Compare table.
      code: '744BRO', name: 'Base', project: '744 Broad', scenario: 'Internal · Bank Sr Loan → Permanent Loan · $130 · 4% LIHTC+FHTC',
      savedAt: new Date(Date.now() - 3 * 3600 * 1000).toISOString(), savedBy: 'sample@hanini.com',
      sections: sections.map((sec) => ({ ...sec, lines: sec.lines.map((l) => ({ ...l, amount: scaleMoney(l.amount, 0.96) })) })),
      metrics: [{ label: 'IRR', value: '13.5%' }, { label: 'MOIC', value: '2.6x' }, { label: 'Profit', value: '$61,000,000' }, { label: 'Exit Value', value: '$232,000,000' }, { label: 'Stabilized Year NOI', value: '$11,600,000' }],
    }, {
      code: '24COMM', name: 'Freddie', project: '24 Commerce', scenario: 'Sample Lender · Freddie → Freddie · $120 · 4% LIHTC+FHTC',
      savedAt: new Date(Date.now() - 26 * 3600 * 1000).toISOString(),
      sections: [
        { title: 'Uses', lines: [
          line('Acquisition Costs', '20.0%', '$60', '$80,000', '$20,000,000'),
          line('Hard Costs', '55.0%', '$165', '$220,000', '$55,000,000'),
          line('Soft Costs', '10.0%', '$30', '$40,000', '$10,000,000'),
          line('Developer Fee', '10.0%', '$30', '$40,000', '$10,000,000'),
          line('Capitalized Interest', '5.0%', '$15', '$20,000', '$5,000,000'),
          line('Total Uses', '', '$300', '$400,000', '$100,000,000', true),
        ] },
        { title: 'Construction Sources', lines: [
          line('Bank Construction', '65.0%', '$195', '$260,000', '$65,000,000'),
          line('LIHTC Bridge', '80.0%', '$45', '$60,000', '$15,000,000'),
          line('Pref Equity', '90.0%', '$30', '$40,000', '$10,000,000'),
          line('GP Equity', '100.0%', '$30', '$40,000', '$10,000,000'),
          line('Total Sources', '', '$300', '$400,000', '$100,000,000', true),
        ] },
      ],
      metrics: [{ label: 'IRR', value: '14.0%' }, { label: 'MOIC', value: '2.5x' }, { label: 'Profit', value: '$30,000,000' }, { label: 'Exit Value', value: '$130,000,000' }],
      building: [{ label: 'Units', value: '250' }],
      timeline: [
        { label: 'Acquisition Closing (Month 0)', month: 'Month 0', date: 'May-2026' },
        { label: 'Construction Start', month: 'Month 1', date: 'Dec-2027' },
        { label: 'Stabilization', month: 'Month 34', date: 'Sep-2030' },
      ],
    }],
    inputLabels: ['Source', 'Lender', 'Construction Loan', 'Takeout Loan', 'Incentives', 'Closing Date', 'Construction Period (Mo)', 'Pref Equity', 'Deferred dev fee', 'Exit Cap Rate'],
  };
  return { sections, meta };
}
