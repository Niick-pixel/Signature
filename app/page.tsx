import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { TitleBarSpace } from '@/components/shell/TitleBar';
import { PREFERENCES_COOKIE, START_COOKIE, launchTarget } from '@/lib/launch';

/**
 * The whiteboard screen. The board itself is not drawn here: it lives in the
 * root layout and stays mounted across every screen (components/whiteboard/
 * PersistentBoard), so coming back to it is instant. This page is the title
 * bar and the space the board shows in.
 *
 * The desktop app opens on /?launch=1: the start screen is settled here, on
 * the server, before the first frame (lib/launch).
 */
export default async function WhiteboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await searchParams).launch != null) {
    const jar = await cookies();
    redirect(launchTarget(jar.get(PREFERENCES_COOKIE)?.value, jar.get(START_COOKIE)?.value));
  }
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <div className="min-h-0 flex-1" />
    </div>
  );
}
