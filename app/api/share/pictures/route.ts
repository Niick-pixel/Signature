import { NextResponse } from 'next/server';
import { listSharePictures, saveSharePicture } from '@/db/sharePictures';

const MAX = 30 * 1024 * 1024;

/** GET — your pictures for share cards, newest first. */
export async function GET() {
  return NextResponse.json({ pictures: listSharePictures() });
}

/** POST multipart { file } — one picture, kept in the data folder on this computer (never in the repo, never uploaded anywhere). */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a picture.' }, { status: 400 });
  if (file.size > MAX) return NextResponse.json({ error: 'Keep a picture under 30 MB.' }, { status: 400 });
  const saved = saveSharePicture(file.name, Buffer.from(await file.arrayBuffer()));
  if (!saved) return NextResponse.json({ error: 'PNG, JPG, WebP, GIF or AVIF.' }, { status: 400 });
  return NextResponse.json(saved, { status: 201 });
}
