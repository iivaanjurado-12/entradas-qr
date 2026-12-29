import { route } from '@/lib/api';
import { q } from '@/lib/db';

export const GET = route('door', async (_b, _s, req) => {
  const id = Number(new URL(req.url).searchParams.get('id'));
  const { rows } = await q<{ poster: Buffer | null }>('SELECT poster FROM events WHERE id = $1', [Number.isInteger(id) ? id : 0]);
  if (!rows[0]?.poster) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(rows[0].poster), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=31536000, immutable' },
  });
});
