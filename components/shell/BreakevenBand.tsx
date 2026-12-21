import { connection } from 'next/server';
import { breakevenBand } from '@/db/breakeven';
import { breakevenScript } from '@/lib/edge/metrics';

/**
 * Sets the breakeven band (Settings → Analytics) on the page before anything is drawn, so a
 * number worked out in the browser classes a trade the same way the server did.
 */
export async function BreakevenBand() {
  await connection();
  return <script dangerouslySetInnerHTML={{ __html: breakevenScript(breakevenBand()) }} />;
}
