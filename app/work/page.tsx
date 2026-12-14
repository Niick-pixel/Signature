import { redirect } from 'next/navigation';

/** Work on lives in Analytics now: its flaws and drills are on the Insights tab. */
export default function WorkPage() {
  redirect('/analytics?tab=insights');
}
