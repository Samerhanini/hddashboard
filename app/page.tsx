import { redirect } from 'next/navigation';
import { auth, signOut } from '@/auth';
import Dashboard from '@/components/Dashboard';

export default async function Page() {
  // proxy.ts already sends signed-out visitors to /signin; this is a second check.
  const session = await auth();
  if (!session?.user?.email) redirect('/signin');

  return (
    <Dashboard userEmail={session.user.email} userName={session.user.name || ''} userbar={(
      <div className="pt-userbar">
        <form action={async () => { 'use server'; await signOut({ redirectTo: '/signin' }); }}>
          <button type="submit" className="pt-nav-toggle" aria-label="Sign out" title="Sign out">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></svg>
          </button>
        </form>
      </div>
    )} />
  );
}
