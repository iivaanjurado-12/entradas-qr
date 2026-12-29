import { route, UserError } from '@/lib/api';
import { q, tx } from '@/lib/db';
import { newToken } from '@/lib/people';
import { openLink } from '@/lib/signup';
import { checkGuest, cleanDni, MAX_GUESTS, type Guest } from '@/lib/validate';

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
  if (b.consent !== true) throw new UserError('Falta aceptar el uso de los datos');
  const list = Array.isArray(b.guests) ? b.guests : [];
  if (!list.length || list.length > MAX_GUESTS) throw new UserError(`Puedes apuntar de 1 a ${MAX_GUESTS} personas a la vez`);
  const guests = list.map((g) => ({ name: String(g?.name ?? '').trim().replace(/\s+/g, ' '), dni: cleanDni(String(g?.dni ?? '')), email: String(g?.email ?? '').trim().toLowerCase(), passport: g?.passport === true }));
  guests.forEach((g, i) => {
    const bad = Object.values(checkGuest(g))[0];
    if (bad) throw new UserError(`Persona ${i + 1}: ${bad}`);
  });
  if (new Set(guests.map((g) => g.dni)).size < guests.length) throw new UserError('Has puesto el mismo DNI dos veces');

  const { promoter, party } = link;
  await tx(async (c) => {
    // El bloqueo evita que dos envíos a la vez se salten el máximo del RRPP.
    const p = (await c.query('SELECT active, quota FROM promoters WHERE id = $1 FOR UPDATE', [promoter.id])).rows[0];
    if (!p?.active) throw new UserError('Este enlace ya no está activo', 404);
    if (p.quota !== null) {
      const { rows } = await c.query(
        `SELECT count(*) FILTER (WHERE promoter_id = $1 AND status <> 'rejected' AND NOT cancelled)::int AS used,
           count(*) FILTER (WHERE dni = ANY ($3::text[]))::int AS already FROM attendees WHERE event_id = $2`,
        [promoter.id, party.id, guests.map((g) => g.dni)],
      );
      const left = Math.max(0, p.quota - rows[0].used);
      if (guests.length - rows[0].already > left) throw new UserError(left ? `Con este enlace solo quedan ${left} ${left === 1 ? 'plaza' : 'plazas'}` : 'Con este enlace ya no quedan plazas');
    }
    await c.query(
      `INSERT INTO attendees (event_id, promoter_id, status, type_id, name, dni, email, token)
       SELECT $1::int, $2::int, 'pending', $3::int, * FROM unnest($4::text[], $5::text[], $6::text[], $7::text[])
       ON CONFLICT (event_id, dni) DO NOTHING`,
      [party.id, promoter.id, promoter.type_id ?? party.types[0]?.id ?? null, guests.map((g) => g.name), guests.map((g) => g.dni), guests.map((g) => g.email), guests.map(newToken)],
    );
  });
  // No se dice si alguien ya estaba: sería contarle a cualquiera quién va a la fiesta.
  return { ok: true };
});
