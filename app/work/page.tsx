import { redirect } from 'next/navigation';

/** Work on lives in Analytics now: its flaws and drills are on the Overview board. */
export default function WorkPage() {
  redirect('/analytics?tab=overview');
}
