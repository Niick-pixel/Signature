import Link from 'next/link';

/** An address with no screen behind it: an old link, or something since deleted. */
export default function NotFound() {
  return (
    <div className="grid h-dvh place-items-center p-8">
      <div className="glass lg-card w-full max-w-md rounded-[calc(24px*var(--rk))] p-7">
        <h1 className="text-[17px] font-semibold tracking-tight">Nothing here</h1>
        <p className="mt-2 text-[13px] leading-relaxed" style={{ color: 'var(--text-dim)' }}>This page does not exist, or what it showed was deleted. Your journal is untouched.</p>
        <div className="mt-5"><Link href="/dashboard" className="ui-btn ui-raw" data-variant="primary">Go to Home</Link></div>
      </div>
    </div>
  );
}
