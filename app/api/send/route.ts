import { route, UserError } from '@/lib/api';
import { getEvent, q, type Attendee } from '@/lib/db';
import { sendTicket } from '@/lib/mail';
import { isEmail, newToken } from '@/lib/people';

export const maxDuration = 60;

export const POST = route<{ id?: number; test?: string; onlyPending?: boolean }>('admin', async (b) => {
  const ev = await getEvent();
  if (b.test) {
    if (!isEmail(b.test)) throw new UserError('Correo no válido');
    try {
      await sendTicket({ name: 'Persona de Prueba', dni: '00000000T', email: b.test, token: 'ESTEQRESDEPRUEBANOESVALIDO' }, ev);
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
       WHERE id = $1 AND NOT cancelled AND (sending_at IS NULL OR sending_at < now() - interval '90 seconds')
         AND ($2 = FALSE OR sent_at IS NULL) RETURNING *`,
      [Number(b.id), !!b.onlyPending, newToken()],
    )
  ).rows[0];
  if (!a) return { skipped: true };
  try {
    await sendTicket(a, ev);
  } catch (e) {
    const msg = (e as Error).message.slice(0, 300);
    await q('UPDATE attendees SET sending_at = NULL, send_error = $2 WHERE id = $1', [a.id, msg]);
    throw new UserError(msg, 502);
  }
  await q('UPDATE attendees SET sending_at = NULL, sent_at = now(), send_error = NULL WHERE id = $1', [a.id]);
  return { ok: true };
});
