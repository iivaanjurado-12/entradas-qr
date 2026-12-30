/** Tipo de entrada de una fiesta. price en céntimos; solo cuenta si es de pago. */
export type TicketType = { id: number; name: string; color: string; drinks: number; kind: 'invite' | 'paid'; price: number | null; total: number; inside: number };
/** Lo que se enseña de un tipo en la puerta y en la entrada. */
export type TypeInfo = Pick<TicketType, 'name' | 'color' | 'drinks' | 'kind' | 'price'>;

export const TYPE_COLORS = ['#f4f1ea', '#ffc93c', '#c04bff', '#2fd48a', '#27c3f3', '#ff5a36', '#ff4f9a', '#d4f03c'];

export const euros = (cents: number) =>
  `${(cents / 100).toLocaleString('es-ES', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}\u00a0€`;
export const drinksText = (n: number) => (n ? `${n} ${n === 1 ? 'consumición' : 'consumiciones'}` : 'Sin consumición');
export const kindText = (t: Pick<TypeInfo, 'kind' | 'price'>) => (t.kind === 'invite' ? 'Invitación' : t.price ? `De pago, ${euros(t.price)}` : 'De pago');
/** Solo se controla el cobro de las entradas de pago que tienen precio. */
export const priceOf = (t: Pick<TypeInfo, 'kind' | 'price'> | null | undefined) => (t?.kind === 'paid' && t.price ? t.price : 0);
export const METHODS = [['cash', 'Efectivo'], ['bizum', 'Bizum'], ['card', 'Tarjeta']] as const;
export type Method = (typeof METHODS)[number][0];
export const isMethod = (m: unknown): m is Method => METHODS.some((x) => x[0] === m);
export const methodName = (m: string) => METHODS.find((x) => x[0] === m)?.[1] ?? m;
/** Para comparar nombres sin fijarse en mayúsculas ni tildes. */
export const plain = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
