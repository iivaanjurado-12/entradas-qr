export const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

/** Barra con su nombre y su valor siempre a la vista. */
export default function Bar({ name, value, note, part }: { name: React.ReactNode; value: string; note?: string; part: number }) {
  return (
    <>
      <span className="top-line"><span>{name}</span><span>{value}</span></span>
      <span className="track" aria-hidden="true"><i className={part > 0 ? '' : 'zero'} style={{ width: `${Math.min(100, part * 100)}%` }} /></span>
      {note && <small>{note}</small>}
    </>
  );
}
