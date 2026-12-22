import 'server-only';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { SHARE_PICTURES_DIR } from '../lib/paths';
import { BG_TYPES } from '../lib/backgrounds';
import { backgroundFile, deleteBackground } from './backgrounds';

/*
  Your own pictures for share cards (components/share). A folder of its own, so the app's backgrounds
  (Settings → Personalization) and these never mix: deleting one never breaks the other.
*/

const isPicture = (name: string) => BG_TYPES[path.extname(name).toLowerCase()]?.startsWith('image/') ?? false;

/** Newest first. */
export function listSharePictures(): Array<{ name: string }> {
  if (!fs.existsSync(SHARE_PICTURES_DIR)) return [];
  return fs.readdirSync(SHARE_PICTURES_DIR).filter(isPicture)
    .map((name) => ({ name, at: fs.statSync(path.join(SHARE_PICTURES_DIR, name)).mtimeMs }))
    .sort((a, b) => b.at - a.at || a.name.localeCompare(b.name)).map(({ name }) => ({ name }));
}

/** Keeps a picture; null when its type is not one. */
export function saveSharePicture(original: string, bytes: Buffer): { name: string } | null {
  if (!isPicture(original)) return null;
  fs.mkdirSync(SHARE_PICTURES_DIR, { recursive: true });
  const name = `${crypto.randomUUID()}${path.extname(original).toLowerCase()}`;
  fs.writeFileSync(path.join(SHARE_PICTURES_DIR, name), bytes);
  return { name };
}

export const sharePictureFile = (name: string) => (isPicture(name) ? backgroundFile(name, SHARE_PICTURES_DIR) : null);
export function deleteSharePicture(name: string): boolean {
  const f = sharePictureFile(name);
  if (f) deleteBackground(f.full);
  return f != null;
}
