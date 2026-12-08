// Staff vs invited guests (Dec 8, 2026). Staff are Google accounts on the
// company Workspace domain (AUTH_ALLOWED_DOMAIN, hanini.com by default).
// Anyone else may sign in only when an admin has put their email on the
// Settings access list (the Access tab), and gets least access by default:
// see guestRole below and lib/server/guest.ts. Server-only (reads env).

export const STAFF_DOMAIN = (process.env.AUTH_ALLOWED_DOMAIN || 'hanini.com').trim().toLowerCase();

/** True for an account on the staff Workspace domain. */
export function isStaffEmail(email: string | null | undefined): boolean {
  return String(email || '').trim().toLowerCase().endsWith('@' + STAFF_DOMAIN);
}

/** API routes a signed-in guest may call (GET only). Everything else is 403. */
const GUEST_API: RegExp[] = [
  /^\/api\/projects$/,
  /^\/api\/projects\/[^/]+\/(tasks|phases)$/,
  /^\/api\/(features|access|my-tasks|avatar)$/,
];

export function guestMayCall(pathname: string, method: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  return GUEST_API.some((re) => re.test(pathname));
}

export const GUEST_DENIED_MESSAGE = 'This part of Hanini Hub isn’t open to guest accounts.';
