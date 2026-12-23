import { BAR_PANE } from '@/lib/glass/client';

/**
 * One piece of glass under a group of controls, instead of glass on each (docs/liquid-glass.md, Glass rules).
 * The glass is its own layer behind the controls, reaching 3px past them, so nothing moves, and a popover opened
 * from one of them is not held inside it. The controls lie flat on it (globals.css, [data-strip]); New trade, the one tinted
 * button, keeps its own. With Classic, Solid or the Frost level the layer is empty and each control is as it was.
 */
export function GlassStrip({ children, className = '', ...rest }: { children: React.ReactNode; className?: string } & Record<`data-${string}`, string | undefined>) {
  return (
    <div className={`relative ${className}`} {...rest} data-strip>
      <span aria-hidden data-liquid={BAR_PANE} data-strip-glass />
      {children}
    </div>
  );
}
