import { redirect } from 'next/navigation';

/**
 * Stats became Analytics → Overview: the same board, editable there. The old
 * address forwards with everything it carried (board, open, edit, filters).
 */
export default async function StatsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const p = new URLSearchParams([['tab', 'overview']]);
  for (const [k, v] of Object.entries(params)) if (k !== 'tab' && typeof v === 'string') p.set(k, v);
  redirect(`/analytics?${p.toString()}`);
}
