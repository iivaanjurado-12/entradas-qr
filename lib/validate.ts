// Se usa igual en el navegador y en el servidor.
export const cleanDni = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isEmail = (s: string) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(s);

/** true si es un DNI/NIE con la letra correcta. */
export function dniOk(dni: string) {
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(dni);
  if (!m || m[1].length + m[2].length !== 8) return false;
  const n = Number((m[1] ? 'XYZ'.indexOf(m[1]) : '') + m[2]);
  return 'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23] === m[3];
}

export type Guest = { name: string; dni: string; email: string; passport: boolean };
export type GuestErrors = Partial<Record<'name' | 'dni' | 'email', string>>;
export const MAX_GUESTS = 10;

/** Comprueba a una persona que se apunta sola. Más estricto que al importar: aquí nadie revisa lo que se escribe. */
export function checkGuest(g: Guest): GuestErrors {
  const e: GuestErrors = {};
  const name = g.name.trim().replace(/\s+/g, ' ');
  const dni = cleanDni(g.dni);
  if (!/^[\p{L}\p{M}'’.\- ]{5,80}$/u.test(name) || name.split(' ').filter((w) => w.length > 1).length < 2) e.name = 'Escribe nombre y apellidos';
  if (g.passport) {
    if (dni.length < 5 || dni.length > 15) e.dni = 'Revisa el número de pasaporte';
  } else if (!/^([XYZ]\d{7}|\d{8})[A-Z]$/.test(dni)) e.dni = 'Son 8 números y una letra';
  else if (!dniOk(dni)) e.dni = 'La letra no corresponde a ese número. Revísalo.';
  if (!isEmail(g.email.trim()) || g.email.length > 120) e.email = 'Revisa el correo: ahí llegará la entrada';
  return e;
}

const DOMAINS = ['gmail.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'yahoo.es', 'hotmail.es', 'yahoo.com', 'live.com', 'outlook.es'];
/** Si el dominio parece mal tecleado ("gmial.com"), propone el correo corregido. */
export function emailTypo(email: string) {
  const [user, domain] = email.trim().toLowerCase().split('@');
  if (!user || !domain || DOMAINS.includes(domain)) return null;
  const near = DOMAINS.find((d) => distance(d, domain) === 1 || (distance(d, domain) === 2 && [...d].sort().join('') === [...domain].sort().join('')));
  return near ? `${user}@${near}` : null;
}
function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
