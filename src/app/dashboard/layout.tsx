import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { Sidebar } from '@/components/sidebar';
import { auth } from '@/lib/auth';

export default async function DashboardLayout({
  children,
}: LayoutProps<'/dashboard'>) {
  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session) {
    redirect('/sign-in');
  }

  return (
    <div className="min-h-screen">
      <Sidebar email={session.user.email} />
      <div className="pl-60">{children}</div>
    </div>
  );
}
