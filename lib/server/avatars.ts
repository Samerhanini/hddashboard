import { userGoogleAccess } from './userGoogle';
import { auth, ALLOWED_DOMAINS } from '@/auth';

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
// Only staff emails are looked up (the sign-in domains plus AVATAR_DOMAINS,
// comma-separated). Results, including "no photo", are kept in memory for a
// day per server instance; failures are not cached.

const PEOPLE_API = 'https://people.googleapis.com/v1/people:searchDirectoryPeople';
const DAY = 24 * 60 * 60 * 1000;
const MAX_BYTES = 512 * 1024;

export interface Photo { bytes: ArrayBuffer; type: string }
/** No photo (cacheable), or a lookup that failed right now (not cacheable, with a short reason). */
export type PhotoResult = { photo: Photo | null; error?: string };

const store = new Map<string, { at: number; photo: Photo | null }>();
const inflight = new Map<string, Promise<Photo | null>>();

export function staffDomains(): string[] {
  const extra = (process.env.AVATAR_DOMAINS || '').split(',').map((d) => d.trim().toLowerCase()).filter(Boolean);
  return [...new Set([...ALLOWED_DOMAINS, ...extra])];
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
  if (!res.ok) {
    // Google's error body names the cause (e.g. SERVICE_DISABLED, ACCESS_TOKEN_SCOPE_INSUFFICIENT);
    // keep only its short status/reason words, never anything token-like.
    const body = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: { reason?: string }[] } };
    const why = [body.error?.status, ...(body.error?.details || []).map((d) => d.reason)].filter((x) => x && /^[A-Z_]{3,60}$/.test(x)).join(' ');
    throw new Error(`directory lookup failed (${res.status}${why ? ' ' + why : ''})`);
  }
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

/** The photo for a staff email, or none (no photo or not staff), or an error that is not cached. */
export async function staffPhoto(rawEmail: string): Promise<PhotoResult> {
  const email = rawEmail.trim().toLowerCase();
  if (!isStaffEmail(email)) return { photo: null };
  const hit = store.get(email);
  if (hit && Date.now() - hit.at < DAY) return { photo: hit.photo };

  const session = await auth();
  const viewer = (session?.user?.email || '').toLowerCase();
  const ownImage = viewer === email ? session?.user?.image || null : null;

  let p = inflight.get(email);
  if (!p) {
    p = load(email, (await userGoogleAccess())?.token, ownImage).finally(() => inflight.delete(email));
    inflight.set(email, p);
  }
  try {
    const photo = await p;
    store.set(email, { at: Date.now(), photo });
    return { photo };
  } catch (e) {
    return { photo: null, error: e instanceof Error ? e.message : 'lookup failed' };
  }
}
