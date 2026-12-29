import { route, UserError } from '@/lib/api';
import { q } from '@/lib/db';
import { addGuests, openLink } from '@/lib/signup';
import type { Guest } from '@/lib/validate';

/** El cartel, para la página pública y la vista previa del enlace en WhatsApp. */
export const GET = route(null, async (_b, _w, req) => {
  const link = await openLink(new URL(req.url).searchParams.get('t') ?? '');
  const poster = link && (await q<{ poster: Buffer | null }>('SELECT poster FROM events WHERE id = $1', [link.party.id])).rows[0]?.poster;
  if (!poster) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(poster), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=3600' } });
});

export const POST = route<{ token?: string; guests?: Guest[]; consent?: boolean; web?: string }>(null, async (b, _w, req) => {
  if (b.web) return { ok: true }; // campo trampa: solo lo rellenan los robots
  const ip = `apuntarse:${req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? '?'}`;
  await q(`DELETE FROM login_fails WHERE at < now() - interval '15 minutes'`);
  // Margen amplio: en el móvil mucha gente comparte la misma dirección.
  if ((await q<{ n: number }>('SELECT count(*)::int AS n FROM login_fails WHERE ip = $1', [ip])).rows[0].n >= 40) throw new UserError('Demasiados envíos seguidos. Prueba dentro de un rato.', 429);
  await q('INSERT INTO login_fails (ip) VALUES ($1)', [ip]);

  const link = await openLink(String(b.token ?? ''));
  if (!link) throw new UserError('Este enlace ya no está activo', 404);
  await addGuests(link.party, link.promoter.id, b.guests, b.consent);
  // No se dice si alguien ya estaba: sería contarle a cualquiera quién va a la fiesta.
  return { ok: true };
});
