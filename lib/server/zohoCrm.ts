import type { ApiRows, CrmContactRow, PeopleSection } from '../types';
import { PEOPLE_SECTIONS } from '../types';
import { sampleCrmContacts } from '../fixtures/people';
import { cached } from './cache';
import { parseCrmContacts } from './parse/zoho';
import { zohoApiDomain, zohoGet, zohoPost, zohoReady } from './zoho';

// Zoho CRM contact search (datasets.json -> crmContacts). Same Zoho Self Client as Zoho Projects.
const CRM_VERSION = process.env.ZOHO_CRM_API_VERSION || 'v8';
const FIELDS = 'Full_Name,First_Name,Last_Name,Email,Phone,Mobile,Account_Name,Title,Mailing_Street,Mailing_City,Mailing_State,Mailing_Zip';
// List fields: everything the People page needs, plus the grouping fields.
// "Department" is the standard free-text field the Nov 16 contacts review read
// (build_review.py) and the one that actually carries values on most records;
// "Department new" is the newer required multi-select. Either one can place a
// contact in a department. "Category" is the 21-value picklist.
const LIST_FIELDS = `${FIELDS},Department,Department_new,Category`;

/**
 * "Department new" values (lowercased) that put a contact in each People
 * department. Grounded in Samer's Nov 16, 2026 contacts review, which
 * resolved the CRM's codes the same way (UC -> Construction, HD -> Development,
 * BS -> Design; SK is Skye Property Management). A contact with several values
 * takes the first matching section in PEOPLE_SECTIONS order.
 */
const SECTION_VALUES: Record<PeopleSection, string[]> = {
  Development: ['development', 'hd'],
  Design: ['design', 'bs'],
  Construction: ['construction', 'uc'],
  'Property Management': ['property management', 'sk'],
};
/** "Department new" values that are not one of the four People departments. */
const EXCLUDED_VALUES = new Set(['hg team', 'ls', 'sa']);

/** Which People department a contact's department values put it in, or null.
 * Values come from both CRM fields: "Department new" first, then the standard
 * "Department" (the one the Nov 16 review read). A contact with several values
 * takes the first matching section in PEOPLE_SECTIONS order. */
export function sectionForDept(deptNew: string, dept = ''): PeopleSection | null {
  const values = [...deptNew.split(';'), ...dept.split(';')]
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (values.some((v) => EXCLUDED_VALUES.has(v))) return null;
  for (const section of PEOPLE_SECTIONS) {
    if (values.some((v) => SECTION_VALUES[section].includes(v))) return section;
  }
  return null;
}

/** Contacts matching a name, company or email (20 max). `q` is already checked against the crmq rule. */
export async function searchCrmContacts(q: string): Promise<ApiRows<CrmContactRow>> {
  if (!zohoReady()) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = sampleCrmContacts.filter((c) => words.every((w) => [c.name, c.company, c.email, c.title].join(' ').toLowerCase().includes(w)));
    return { rows: rows.slice(0, 20), truncated: rows.length > 20, source: 'sample' };
  }
  return cached(`zohocrm:contacts:${q.toLowerCase()}`, async () => {
    const ans = await zohoGet(`${await zohoApiDomain()}/crm/${CRM_VERSION}/Contacts/search`, { word: q, fields: FIELDS, per_page: 20 });
    const { rows, more } = parseCrmContacts(ans);
    return { rows, truncated: more, source: 'live' as const };
  });
}

/** Create one CRM contact (first + last name only). Needs ZohoCRM.modules.contacts.CREATE on the token. */
export async function createCrmContact(firstName: string, lastName: string): Promise<{ id: string; name: string }> {
  if (!zohoReady()) throw new Error('Zoho is not connected.');
  const ans = await zohoPost(`${await zohoApiDomain()}/crm/${CRM_VERSION}/Contacts`, {
    data: [{ ...(firstName ? { First_Name: firstName } : {}), Last_Name: lastName }],
  });
  const rec = (ans as { data?: Array<{ code?: string; message?: string; details?: { id?: string } }> }).data?.[0];
  if (!rec || rec.code !== 'SUCCESS' || !rec.details?.id) {
    throw new Error(`Zoho could not create the contact${rec?.message ? ': ' + rec.message : ''}.`);
  }
  return { id: String(rec.details.id), name: [firstName, lastName].filter(Boolean).join(' ') };
}

/**
 * Every CRM contact in one of the four People departments, live from Zoho
 * (paged through all records, 200 at a time). Contacts with no section —
 * personal contacts, LS, HG Team, To Sort — are counted in `unsectioned` and
 * never returned, so personals can never appear on the People page.
 */
export async function listCrmContacts(): Promise<ApiRows<CrmContactRow> & { unsectioned: number }> {
  if (!zohoReady()) return { rows: [], unsectioned: 0, source: 'sample' as const };
  return cached('zohocrm:all', async () => {
    const rows: CrmContactRow[] = [];
    let unsectioned = 0;
    let page = 1;
    for (;;) {
      const ans = await zohoGet(`${await zohoApiDomain()}/crm/${CRM_VERSION}/Contacts`, {
        fields: LIST_FIELDS,
        per_page: 200,
        page,
      });
      const { rows: batch, more } = parseCrmContacts(ans);
      for (const c of batch) {
        const section = sectionForDept(c.deptNew || '', c.dept || '');
        if (section) rows.push({ ...c, section });
        else unsectioned += 1;
      }
      if (!more) break;
      page += 1;
      if (page > 50) break; // safety cap: 10,000 records
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return { rows, unsectioned, source: 'live' as const };
  });
}
