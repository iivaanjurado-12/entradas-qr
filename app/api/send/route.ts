import { route, UserError } from '@/lib/api';
import { sees } from '@/lib/auth';
import { q, type Attendee } from '@/lib/db';
import { getParty } from '@/lib/events';
import { sendTicket } from '@/lib/mail';
import { isEmail, newToken } from '@/lib/people';

export const maxDuration = 60;

export const POST = route<{ eventId: number; id?: number; test?: string; onlyPending?: boolean }>('send', async (b, who) => {
  const ev = await getParty(Number(b.eventId));
  if (!ev || !sees(who, ev.id)) throw new UserError('Esa fiesta ya no existe', 404);
  if (ev.past && !b.test) throw new UserError('Esa fiesta ya ha pasado');
  if (!ev.starts) throw new UserError('Pon antes la fecha de la fiesta en Ajustes');
  const poster = ev.has_poster ? (await q<{ poster: Buffer }>('SELECT poster FROM events WHERE id = $1', [ev.id])).rows[0].poster : null;
  if (b.test) {
    if (!who.owner) throw new UserError('No tienes permiso para esto', 403);
    if (!isEmail(b.test)) throw new UserError('Correo no válido');
    try {
      await sendTicket({ name: 'Persona de Prueba', dni: '00000000T', email: b.test, token: 'ESTEQRESDEPRUEBANOESVALIDO' }, ev, poster, ev.types[0]);
    } catch (e) {
      throw new UserError((e as Error).message, 502);
    }
    return { ok: true };
  }
  // Se reserva antes de enviar para que dos pestañas no manden el correo dos veces.
  // Si ya se había enviado, es un reenvío: estrena QR y el anterior deja de valer.
  const a = (
    await q<Attendee>(
      `UPDATE attendees SET sending_at = now(),
         token = CASE WHEN sent_at IS NULL THEN token ELSE $3 END,
         sent_at = NULL
       WHERE id = $1 AND event_id = $4 AND status = 'approved' AND NOT cancelled AND (sending_at IS NULL OR sending_at < now() - interval '90 seconds')
         AND ($2 = FALSE OR sent_at IS NULL) RETURNING *`,
      [Number(b.id), !!b.onlyPending, newToken(), ev.id],
    )
  ).rows[0];
  if (!a) return { skipped: true };
  try {
    await sendTicket(a, ev, poster, ev.types.find((x) => x.id === a.type_id));
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await q('UPDATE attendees SET sending_at = NULL, send_error = $2 WHERE id = $1', [a.id, msg]);
    throw new UserError(msg, 502);
  }
  await q('UPDATE attendees SET sending_at = NULL, sent_at = now(), send_error = NULL WHERE id = $1', [a.id]);
  return { ok: true };
});
