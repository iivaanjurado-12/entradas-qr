// Las fechas de las fiestas viajan como hora local de España: "2027-01-16T23:00".
const at = (s: string) => new Date(`${s}:00Z`);
const f = (s: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-ES', { timeZone: 'UTC', ...o }).format(at(s));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const time = (s: string) => s.slice(11, 16);
export const day = (s: string) => f(s, { day: 'numeric' });
export const month = (s: string) => f(s, { month: 'short' }).replace('.', '');
export const weekday = (s: string) => cap(f(s, { weekday: 'long' }));
/** "Sábado 16 de enero" */
export const longDate = (s: string) => cap(f(s, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''));
/** "Sábado 16 de enero, de 23:00 a 06:00" */
export const when = (starts: string | null, ends: string | null) =>
  starts && ends ? `${longDate(starts)}, de ${time(starts)} a ${time(ends)}` : 'Sin fecha';

/** Texto negro o blanco, el que mejor se lea sobre el color de la fiesta. */
export function ink(hex: string) {
  const l = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] > 0.18 ? '#0f0f11' : '#ffffff';
}
