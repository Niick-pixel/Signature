'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useConfirm } from '@/components/ui/Confirm';
import { usePreferences } from '@/components/shell/PreferencesProvider';
import { press, springSnappy } from '@/lib/motion';

/** The longest side a card needs, with room to spare: a phone photo is kept at this, not at its full 12 megapixels. */
const KEEP = 2400;

async function fitted(file: File): Promise<File> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, KEEP / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.92));
  if (!b) throw new Error('no picture');
  return new File([b], 'picture.webp', { type: 'image/webp' });
}

/** Your own pictures for share cards: add as many as you like, click one to use it. They stay on this computer. */
export function SharePictures() {
  const { prefs, update } = usePreferences();
  const confirm = useConfirm();
  const [pics, setPics] = useState<Array<{ name: string }> | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const load = useCallback(() => fetch('/api/share/pictures').then((r) => r.json()).then((j: { pictures?: Array<{ name: string }> }) => setPics(j.pictures ?? [])).catch(() => setErr('Your pictures could not be read just now.')), []);
  useEffect(() => { void load(); }, [load]);

  const add = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); setErr(null);
    const failed: string[] = []; let last: string | null = null;
    for (const f of files) {
      try {
        const form = new FormData(); form.append('file', await fitted(f));
        const r = await fetch('/api/share/pictures', { method: 'POST', body: form });
        if (!r.ok) throw new Error();
        last = (await r.json() as { name: string }).name;
      } catch { failed.push(f.name); }
    }
    await load(); setBusy(false);
    if (last) update({ sharePicture: last });
    if (failed.length) setErr(`${failed.join(', ')} could not be read as a picture. JPG, PNG and WebP work.`);
  };
  const remove = async (name: string) => {
    if (!(await confirm({ title: 'Delete this picture?', body: 'It is removed from this computer. Cards you already saved stay as they are.', action: 'Delete picture' }))) return;
    await fetch(`/api/share/pictures/${name}`, { method: 'DELETE' });
    if (prefs.sharePicture === name) update({ sharePicture: null });
    void load();
  };

  return (
    <div data-share-pictures={pics?.length ?? ''}>
      <div className="flex gap-2 overflow-x-auto px-0.5 py-1.5"
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
        onDrop={(e) => { e.preventDefault(); void add([...e.dataTransfer.files]); }}>
        <motion.button type="button" whileTap={press} disabled={busy} onClick={() => input.current?.click()} data-share-picture-add
          className="grid h-14 w-[5.5rem] shrink-0 place-items-center rounded-[calc(14px*var(--rk))] border border-dashed text-[11.5px] font-medium" style={{ borderColor: 'var(--glass-stroke)', color: 'var(--text-dim)' }}>
          {busy ? 'Adding…' : '+ Add'}
        </motion.button>
        {pics?.map(({ name }, i) => {
          const on = prefs.sharePicture === name;
          return (
            <div key={name} className="group relative shrink-0">
              <motion.button type="button" whileTap={press} transition={springSnappy} onClick={() => update({ sharePicture: name })} aria-pressed={on} aria-label={`Use picture ${i + 1}`} data-share-picture={name}
                className="block h-14 w-[5.5rem] overflow-hidden rounded-[calc(14px*var(--rk))]" style={{ boxShadow: on ? '0 0 0 2px rgb(var(--accent)), 0 0 14px rgb(var(--accent) / 0.35)' : '0 0 0 1px var(--glass-stroke)' }}>
                <img src={`/api/share/pictures/${name}`} alt="" loading="lazy" draggable={false} className="size-full object-cover" />
              </motion.button>
              <button type="button" onClick={() => void remove(name)} aria-label={`Delete picture ${i + 1}`}
                className="absolute right-1 top-1 grid size-5 place-items-center rounded-full text-[10px] opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                style={{ background: 'var(--bg-raised)', color: 'var(--text)', boxShadow: 'var(--shadow-card)' }}>✕</button>
            </div>
          );
        })}
        {pics?.length === 0 && !busy && <p className="self-center text-[11.5px]" style={{ color: 'var(--text-faint)' }}>Add the pictures you want behind your cards. Drop them here or use Add; they stay on this computer.</p>}
      </div>
      {err && <p className="text-[11.5px]" style={{ color: 'rgb(var(--outcome-loss))' }}>{err}</p>}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; void add(fs); }} />
    </div>
  );
}
