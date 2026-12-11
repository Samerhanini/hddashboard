import type { ContactIssue } from '../types';

// MOCK DATA — Dec 10, 2026 pilot only. These issues are placeholders Samer
// asked for to see the shape ("use mock up issues for now"): the same three
// issues, with the same mock tasks, are shown for every pilot contact. They
// are NOT read from Zoho, Gmail or any sheet, and must be replaced with real
// issues before the cards roll out beyond the pilot. Do not treat any of
// these titles, tasks or statuses as real work.

export const MOCK_CONTACT_ISSUES: ContactIssue[] = [
  {
    title: 'Planning',
    tasks: [
      { title: 'Submit planning board application', status: 'In Progress' },
      { title: 'Planning board hearing', status: 'Open' },
    ],
  },
  {
    title: 'Lending',
    tasks: [
      { title: 'Send updated financials to lender', status: 'In Progress' },
      { title: 'Lender site visit', status: 'Open' },
    ],
  },
  {
    title: 'Tenants',
    tasks: [
      { title: 'Lease renewal — Suite 400', status: 'Open' },
      { title: 'Tenant improvement allowance sign-off', status: 'In Review' },
    ],
  },
];
