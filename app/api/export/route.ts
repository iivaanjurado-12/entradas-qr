import { route } from '@/lib/api';
import { q, type Attendee } from '@/lib/db';
import { listPeople } from '@/lib/registry';
import { methodName, priceOf, type TypeInfo } from '@/lib/types';

const when = (d: string | null) => (d ? new Date(d).toLocaleString('es-ES', { timeZone: 'Europe/Madrid' }) : '');
// La comilla inicial evita que Excel ejecute como fórmula un texto que empiece por = + - @
const cell = (s: string) => `"${(/^[=+\-@\t]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;

const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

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
  const { rows } = await q<Attendee & { type: TypeInfo | null; promoter: string | null; pay: { cents: number; method: string; by: string; at: string } | null }>(`SELECT a.*, to_json(t) AS type, r.name AS promoter,
    (SELECT json_build_object('cents', sum(y.cents), 'method', string_agg(y.method, ',' ORDER BY y.at), 'by', string_agg(y.by_name, ', ' ORDER BY y.at), 'at', min(y.at)) FROM payments y WHERE y.attendee_id = a.id AND y.voided_at IS NULL HAVING count(*) > 0) AS pay FROM attendees a LEFT JOIN promoters r ON r.id = a.promoter_id LEFT JOIN ticket_types t ON t.id = a.type_id WHERE a.event_id = $1 ORDER BY a.name, a.id`, [Number.isInteger(id) ? id : 0]);
  const lines = [
    ['Nombre', 'DNI', 'Correo', 'Tipo', 'Consumiciones', 'Modalidad', 'Precio', 'Pago', 'Cobrado', 'Forma de pago', 'Cobrado por', 'Cobrado el', 'Enviada', 'Entró', 'Puerta', 'Anulada', 'RRPP', 'Aprobación', 'Decidido por', 'Decidido el'],
    ...rows.map((a) => [a.name, a.dni, a.email, a.type?.name ?? '', String(a.type?.drinks ?? ''), !a.type ? '' : a.type.kind === 'paid' ? 'De pago' : 'Invitación', a.type?.price ? money(a.type.price) : '', a.pay ? 'Pagada' : priceOf(a.type) ? 'Pendiente' : '', a.pay ? money(a.pay.cents) : '', a.pay ? a.pay.method.split(',').map(methodName).join(', ') : '', a.pay?.by ?? '', when(a.pay?.at ?? null), when(a.sent_at), when(a.used_at), a.used_door ?? '', a.cancelled ? 'Sí' : '', a.promoter ?? '', { approved: 'Aprobada', pending: 'Por aprobar', rejected: 'Rechazada' }[a.status], a.reviewed_by ?? '', when(a.reviewed_at)]),
  ];
  return csv('asistentes.csv', lines);
});
