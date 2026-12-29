import { route } from '@/lib/api';
import { cleanDni } from '@/lib/people';
import { q, type Attendee } from '@/lib/db';

export const POST = route<{ text: string; eventId: number }>('door', async (b) => {
  const text = String(b.text ?? '').trim().slice(0, 80);
  if (text.length < 3) return { people: [] };
  const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await q<Attendee>(
    `SELECT * FROM attendees WHERE event_id = $4 AND (name ILIKE $1 OR ($2 <> '' AND dni LIKE $3)) ORDER BY name LIMIT 15`,
    [like(text), cleanDni(text), like(cleanDni(text)), Number(b.eventId)],
  );
  return { people: rows.map((a) => ({ id: a.id, name: a.name, dni: a.dni, usedAt: a.used_at, cancelled: a.cancelled })) };
});
