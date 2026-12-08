import { auth, ALLOWED_DOMAIN } from '@/auth';

// Staff photos for the round avatar icons (components/Avatar.tsx).
//
// Source: the Google Workspace directory. Each lookup uses the signed-in
// viewer's own Google token (auth.ts asks for directory.readonly), through the
// People API's searchDirectoryPeople. The photo itself is fetched here and
// streamed back by /api/avatar, so the browser never sees a Google photo URL:
// photos stay behind the dashboard's sign-in.
//
// The viewer's own photo also comes from their sign-in profile, so it shows
// even before they have signed in again with the directory permission.
//
// Only staff emails are looked up (the sign-in domain plus AVATAR_DOMAINS,
// comma-separated). Results, including "no photo", are kept in memory for a
// day per server instance; failures are not cached.

const PEOPLE_API = 'https://people.googleapis.com/v1/people:searchDirectoryPeople';
const DAY = 24 * 60 * 60 * 1000;
const MAX_BYTES = 512 * 1024;

export interface Photo { bytes: ArrayBuffer; type: string }

const store = new Map<string, { at: number; photo: Photo | null }>();
const inflight = new Map<string, Promise<Photo | null>>();

export function staffDomains(): string[] {
  const extra = (process.env.AVATAR_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
  return [...new Set([ALLOWED_DOMAIN, ...extra])];
}

export function isStaffEmail(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1 || !/^[^\s@]+@[^\s@]+$/.test(email)) return false;
  return staffDomains().includes(email.slice(at + 1));
}

/** Google photo URLs take a size suffix (=s96); ask for a small square. */
function sized(url: string, px: number): string {
  return url.replace(/=s\d+(-c)?$/, '') + `=s${px}-c`;
}

async function download(url: string): Promise<Photo | null> {
  const res = await fetch(sized(url, 128), { cache: 'no-store' });
  if (!res.ok) throw new Error(`photo download failed (${res.status})`);
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!type.startsWith('image/')) return null;
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > MAX_BYTES) return null;
  return { bytes, type };
}

interface DirectoryAnswer {
  people?: { emailAddresses?: { value?: string }[]; photos?: { url?: string; default?: boolean }[] }[];
}

/** The directory photo URL for one email, or null when the person has no custom photo. */
async function directoryPhotoUrl(email: string, accessToken: string): Promise<string | null> {
  const u = new URL(PEOPLE_API);
  u.searchParams.set('query', email);
  u.searchParams.set('readMask', 'emailAddresses,photos');
  u.searchParams.append('sources', 'DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE');
  u.searchParams.set('pageSize', '5');
  const res = await fetch(u, { headers: { Authorization: `Bearer ${accessToken}` }, cache: 'no-store' });
  // 403 = the viewer signed in before the directory permission was added (or the
  // People API is off for the project): not cacheable, the caller falls back to initials.
  if (!res.ok) throw new Error(`directory lookup failed (${res.status})`);
  const json = (await res.json()) as DirectoryAnswer;
  const person = (json.people || []).find((p) => (p.emailAddresses || []).some((e) => (e.value || '').toLowerCase() === email));
  const photo = person?.photos?.find((p) => p.url && !p.default);
  return photo?.url || null;
}

async function load(email: string, accessToken: string | undefined, ownImage: string | null): Promise<Photo | null> {
  if (ownImage) {
    const own = await download(ownImage).catch(() => null);
    if (own) return own;
  }
  if (!accessToken) throw new Error('no Google token');
  const url = await directoryPhotoUrl(email, accessToken);
  return url ? download(url) : null;
}

/** The photo for a staff email, or null (no photo, not staff, or not reachable right now). */
export async function staffPhoto(rawEmail: string): Promise<Photo | null> {
  const email = rawEmail.trim().toLowerCase();
  if (!isStaffEmail(email)) return null;
  const hit = store.get(email);
  if (hit && Date.now() - hit.at < DAY) return hit.photo;

  const session = await auth();
  const viewer = (session?.user?.email || '').toLowerCase();
  const ownImage = viewer === email ? session?.user?.image || null : null;

  let p = inflight.get(email);
  if (!p) {
    p = load(email, session?.accessToken, ownImage).finally(() => inflight.delete(email));
    inflight.set(email, p);
  }
  try {
    const photo = await p;
    store.set(email, { at: Date.now(), photo });
    return photo;
  } catch {
    return null;
  }
}
