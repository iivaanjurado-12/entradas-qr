/** Permisos que se pueden dar a cada acceso. Crear y borrar fiestas, el registro y los accesos son solo del superusuario. */
export const PERMS = [
  ['scan', 'Validar entradas', 'Escáner de la puerta'],
  ['search', 'Dar paso sin QR', 'Buscar por nombre o DNI'],
  ['dni', 'Ver el DNI completo', 'Si no, solo los 4 últimos caracteres'],
  ['charge', 'Cobrar entradas', 'En la puerta y marcando pagos en la lista'],
  ['offline', 'Validar sin conexión', 'Guarda en su móvil la lista del día'],
  ['counts', 'Ver el aforo', 'Cuánta gente hay dentro'],
  ['view', 'Ver las listas', 'Asistentes de sus fiestas, sin tocar nada'],
  ['edit', 'Añadir y corregir personas', 'Incluye ver listas y DNI'],
  ['send', 'Enviar entradas', 'Incluye ver listas'],
  ['approve', 'Aprobar a quien se apunta', 'Incluye ver listas y DNI'],
  ['promote', 'Traer gente como RRPP', 'Su panel y su lista. Se le asigna en el RRPP de cada fiesta'],
] as const;
export type Perm = (typeof PERMS)[number][0];

/** Añade los permisos que otros necesitan para tener sentido. */
export function complete(perms: string[]): Perm[] {
  const s = new Set(perms);
  if (s.has('edit')) { s.add('view'); s.add('dni'); }
  if (s.has('send')) s.add('view');
  if (s.has('approve')) { s.add('view'); s.add('dni'); }
  if (s.has('search')) s.add('scan');
  if (s.has('offline')) s.add('scan');
  if (s.has('charge') && !s.has('view')) s.add('scan');
  return PERMS.map((p) => p[0]).filter((p) => s.has(p));
}
export const maskDni = (dni: string) => `••••${dni.slice(-4)}`;

/** Lo que las pantallas necesitan saber de quien ha entrado. */
export type Me = { owner: boolean; name: string; perms: Perm[] };
export const can = (me: Me, p: Perm) => me.owner || me.perms.includes(p);
