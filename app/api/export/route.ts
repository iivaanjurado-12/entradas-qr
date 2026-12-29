import { route } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '');
// La comilla inicial evita que Excel ejecute como fórmula un texto que empiece por = + - @
const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

export const GET = route('admin', async (_b, _s, req) => {
  const id = Number(new URL(req.url).searchParams.get('event'));
  const { rows } = await q<Attendee>('SELECT * FROM attendees WHERE event_id = $1 ORDER BY name, id', [Number.isInteger(id) ? id : 0]);
  const lines = [
    ['Nombre', 'DNI', 'Correo', 'Enviada', 'Entró', 'Puerta', 'Anulada'],
    ...rows.map((a) => [a.name, a.dni, a.email, when(a.sent_at), when(a.used_at), a.used_door ?? '', a.cancelled ? 'Sí' : '']),
  ];
  return new Response('\uFEFF' + lines.map((l) => l.map(cell).join(';')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="asistentes.csv"', 'Cache-Control': 'no-store' },
  });
});
