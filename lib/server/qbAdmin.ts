import type { NextRequest } from 'next/server';
import { auth } from '@/auth';
import { canManageAccessRole, loadAccessRules, roleFor } from './access';

/** The signed-in Super Admin / Admin's email, or null for anyone else. */
export async function qbAdminEmail(): Promise<string | null> {
  const session = await auth();
  const email = (session?.user?.email || '').toLowerCase();
  if (!email) return null;
  const { rows } = await loadAccessRules().catch(() => ({ rows: [] }));
  return canManageAccessRole(roleFor(email, rows)) ? email : null;
}

/** The OAuth return address registered on the QuickBooks app (QBO_REDIRECT_URI overrides). */
export function qbRedirectUri(req: NextRequest): string {
  return (process.env.QBO_REDIRECT_URI || '').trim() || `${req.nextUrl.origin}/api/quickbooks/callback`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A small plain page shown in the sign-in tab after connecting (the Settings tab refreshes on focus). */
export function qbResultPage(ok: boolean, text: string): Response {
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QuickBooks · Hanini Hub</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;color:#222}h1{font-size:20px;color:${ok ? '#3d9970' : '#b03030'}}</style></head>
<body><h1>${ok ? 'Connected' : 'Not connected'}</h1><p>${esc(text)}</p><p>You can close this tab and go back to Settings → Connections.</p></body></html>`;
  return new Response(html, { status: ok ? 200 : 400, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}
