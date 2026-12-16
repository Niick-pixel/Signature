import { TitleBarSpace } from '@/components/shell/TitleBar';
import { LabTabs } from '@/components/glass/LabTabs';

/** The Glass Lab (docs/liquid-glass.md): Settings → Appearance → Glass → Open the Glass Lab. Optics and Motion. */
export default function GlassLabPage() {
  return (
    <div className="flex h-dvh flex-col">
      <TitleBarSpace />
      <LabTabs />
    </div>
  );
}
