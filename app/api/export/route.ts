import { route } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';
import { listPeople } from '@/lib/registry';
import type { TypeInfo } from '@/lib/types';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '');
// La comilla inicial evita que Excel ejecute como fórmula un texto que empiece por = + - @
const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

const csv = (file: string, lines: string[][]) =>
  new Response('\uFEFF' + lines.map((l) => l.map(cell).join(';')).join('\r\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${file}"`, 'Cache-Control': 'no-store' },
  });

export const GET = route('owner', async (_b, _s, req) => {
  const params = new URL(req.url).searchParams;
  if (params.has('people')) {
    return csv('personas.csv', [
      ['Nombre', 'DNI', 'Correo', 'Fiestas', 'Veces que entró', 'Última fiesta', 'En el registro desde'],
      ...(await listPeople()).map((p) => [p.name, p.dni, p.email, String(p.parties), String(p.entered), p.last ?? '', when(p.created_at)]),
    ]);
  }
  const id = Number(params.get('event'));
  const { rows } = await q<Attendee & { type: TypeInfo | null; promoter: string | null }>('SELECT a.*, to_json(t) AS type, r.name AS promoter FROM attendees a LEFT JOIN promoters r ON r.id = a.promoter_id LEFT JOIN ticket_types t ON t.id = a.type_id WHERE a.event_id = $1 ORDER BY a.name, a.id', [Number.isInteger(id) ? id : 0]);
  const lines = [
    ['Nombre', 'DNI', 'Correo', 'Tipo', 'Consumiciones', 'Modalidad', 'Precio', 'Enviada', 'Entró', 'Puerta', 'Anulada', 'RRPP', 'Aprobación', 'Decidido por', 'Decidido el'],
    ...rows.map((a) => [a.name, a.dni, a.email, a.type?.name ?? '', String(a.type?.drinks ?? ''), !a.type ? '' : a.type.kind === 'paid' ? 'De pago' : 'Invitación', a.type?.price ? (a.type.price / 100).toFixed(2).replace('.', ',') : '', when(a.sent_at), when(a.used_at), a.used_door ?? '', a.cancelled ? 'Sí' : '', a.promoter ?? '', { approved: 'Aprobada', pending: 'Por aprobar', rejected: 'Rechazada' }[a.status], a.reviewed_by ?? '', when(a.reviewed_at)]),
  ];
  return csv('asistentes.csv', lines);
});
