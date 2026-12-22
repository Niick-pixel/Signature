import { NextResponse } from 'next/server';
import { readBackground } from '@/db/backgrounds';
import { deleteSharePicture, sharePictureFile } from '@/db/sharePictures';

type Ctx = { params: Promise<{ name: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const f = sharePictureFile((await ctx.params).name);
  if (!f) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(new Uint8Array(readBackground(f.full)), {
    headers: { 'Content-Type': f.type, 'Content-Length': String(f.size), 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
}

export async function DELETE(_request: Request, ctx: Ctx) {
  return deleteSharePicture((await ctx.params).name)
    ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'No such picture.' }, { status: 404 });
}
