import { randomBytes } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * 26 caracteres A-Z/2-7 = 130 bits de azar: imposible de adivinar.
 * Solo letras y números para que los lectores USB no fallen por el idioma del teclado.
 */
export const newToken = () => Array.from(randomBytes(26), (b) => B32[b & 31]).join('');

export const cleanDni = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const isEmail = (s: string) => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]{2,}$/.test(s);

/** true si es un DNI/NIE con la letra correcta. */
export function dniOk(dni: string) {
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(dni);
  if (!m || m[1].length + m[2].length !== 8) return false;
  const n = Number((m[1] ? 'XYZ'.indexOf(m[1]) : '') + m[2]);
  return 'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23] === m[3];
}

function splitLine(line: string, sep: string) {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') { cur += '"'; i++; }
      else quoted = !quoted;
    } else if (c === sep && !quoted) { out.push(cur.trim()); cur = ''; }
    else cur += c;
  }
  out.push(cur.trim());
  return out;
}

export type Person = { line: number; name: string; dni: string; email: string; type: string };

/** Lee lo pegado desde Excel o un CSV. Acepta cabecera (en cualquier orden) o nombre, DNI, correo y, si se quiere, tipo de entrada. */
export function parsePeople(text: string) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/);
  const first = lines.find((l) => l.trim()) ?? '';
  const sep = ['\t', ';', ','].find((s) => first.includes(s)) ?? ';';
  const people: Person[] = [];
  const problems: string[] = [];
  let col = { name: 0, last: -1, dni: 1, email: 2, type: 3 };
  let seen = false;

  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    const f = splitLine(raw, sep);
    if (!seen) {
      seen = true;
      if (!f.some((x) => x.includes('@'))) {
        const h = f.map((x) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
        const find = (re: RegExp) => h.findIndex((x) => re.test(x));
        const c = { name: find(/nombre|name/), last: find(/^apellidos?\b/), dni: find(/dni|nie|nif|documento/), email: find(/mail|correo/), type: find(/tipo|entrada/) };
        if (c.name >= 0 && c.dni >= 0 && c.email >= 0) { col = c; return; }
      }
    }
    const name = [f[col.name], col.last >= 0 ? f[col.last] : ''].filter(Boolean).join(' ').replace(/\s+/g, ' ');
    const dni = cleanDni(f[col.dni] ?? '');
    const email = (f[col.email] ?? '').toLowerCase();
    const bad = !name ? 'falta el nombre' : dni.length < 5 ? 'falta el DNI' : !isEmail(email) ? 'correo no válido' : '';
    if (bad) problems.push(`Línea ${i + 1}: ${bad}. No se ha importado.`);
    else people.push({ line: i + 1, name, dni, email, type: f[col.type] ?? '' });
  });
  return { people, problems };
}
