import { route } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';
import { listPeople } from '@/lib/registry';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '');
// La comilla inicial evita que Excel ejecute como fórmula un texto que empiece por = + - @
const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

const csv = (file: string, lines: string[][]) =>
  new Response('\uFEFF' + lines.map((l) => l.map(cell).join(';')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' },
  });

export const GET = route('admin', async (_b, _s, req) => {
  const params = new URL(req.url).searchParams;
  if (params.has('people')) {
    return csv('personas.csv', [
      ['Nombre', 'DNI', 'Correo', 'Fiestas', 'Veces que entró', 'Última fiesta', 'En el registro desde'],
      ...(await listPeople()).map((p) => [p.name, p.dni, p.email, String(p.parties), String(p.entered), p.last ?? '', when(p.created_at)]),
    ]);
  }
  const id = Number(params.get('event'));
  const { rows } = await q<Attendee>('SELECT * FROM attendees WHERE event_id = $1 ORDER BY name, id', [Number.isInteger(id) ? id : 0]);
  const lines = [
    ['Nombre', 'DNI', 'Correo', 'Enviada', 'Entró', 'Puerta', 'Anulada'],
    ...rows.map((a) => [a.name, a.dni, a.email, when(a.sent_at), when(a.used_at), a.used_door ?? '', a.cancelled ? 'Sí' : '']),
  ];
  return csv('asistentes.csv', lines);
});
