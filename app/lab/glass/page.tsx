import { TitleBarSpace } from '@/components/shell/TitleBar';
import { GlassLab } from '@/components/glass/GlassLab';

/** The Glass Lab (docs/liquid-glass.md): Settings → Appearance → Glass → Open the Glass Lab. */
export default function GlassLabPage() {
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <GlassLab />
    </div>
  );
}
