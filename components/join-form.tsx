'use client';
import { CircleCheck, Trash2, UserPlus, Check } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '@/lib/client';
import { checkGuest, cleanDni, emailTypo, MAX_GUESTS, type Guest } from '@/lib/validate';

type Row = Guest & { key: number; touched: Partial<Record<'name' | 'dni' | 'email', boolean>> };
let n = 0;
const blank = (): Row => ({ key: ++n, name: '', dni: '', email: '', passport: false, touched: {} });

/** token: página pública. onSend: panel del RRPP, que apunta a otros y sigue en su lista al terminar. */
type Props = { owner: string; token?: string; onSend?: (body: { guests: Guest[]; consent: boolean }) => Promise<void> };

export default function JoinForm({ token, owner, onSend }: Props) {
  const self = !onSend;
  const [rows, setRows] = useState<Row[]>(() => [blank()]);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Row[] | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const set = (key: number, change: Partial<Row>) => { setError(''); setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r))); };
  const errorsOf = (r: Row) => {
    const e = checkGuest(r);
    if (!e.dni && rows.some((x) => x.key !== r.key && cleanDni(x.dni) === cleanDni(r.dni))) e.dni = 'Ya has puesto este DNI en otra persona';
    return e;
  };

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    setError('');
    if (rows.some((r) => Object.keys(errorsOf(r)).length)) {
      setRows((all) => all.map((r) => ({ ...r, touched: { name: true, dni: true, email: true } })));
      setError('Revisa los campos marcados.');
      setTimeout(() => form.current?.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }
    if (!consent) return setError('Marca la casilla sobre el uso de los datos para seguir.');
    setBusy(true);
    try {
      const web = String(new FormData(form.current!).get('web') ?? '');
      const guests = rows.map(({ name, dni, email, passport }) => ({ name, dni, email, passport }));
      if (onSend) return await onSend({ guests, consent });
      await api('/api/signup', { token, consent, web, guests });
      setDone(rows);
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <section className="done" role="status">
        <CircleCheck />
        <h2 className="display">Solicitud enviada</h2>
        <p>La organización tiene que aprobarla. Si la aprueba, cada persona recibirá su entrada con el QR en su correo.</p>
        <ul>{done.map((r) => <li key={r.key}><b>{r.name.trim()}</b><span>{r.email.trim()}</span></li>)}</ul>
        <p className="hint">Esto todavía no es una entrada. Quien ya estuviera apuntado no se duplica. Mira también en la carpeta de spam.</p>
        <button onClick={() => { setRows([blank()]); setConsent(false); setDone(null); }}><UserPlus />Apuntar a más gente</button>
      </section>
    );
  }

  return (
    <form ref={form} onSubmit={submit} noValidate method="post">
      {self && <p>Apúntate tú y, si quieres, también a tus amigos. La organización revisará la solicitud antes de enviar las entradas.</p>}
      {rows.map((r, i) => {
        const e = errorsOf(r);
        const typo = emailTypo(r.email);
        const field = (k: 'name' | 'dni' | 'email', label: string, props: React.InputHTMLAttributes<HTMLInputElement>) => {
          const bad = r.touched[k] && e[k];
          return (
            <div>
              <label>{label}
                <input value={r[k]} onChange={(ev) => set(r.key, { [k]: ev.target.value })} onBlur={() => r[k] && set(r.key, { touched: { ...r.touched, [k]: true } })}
                  aria-invalid={!!bad} aria-describedby={bad ? `${k}${r.key}` : undefined} {...props} />
              </label>
              {bad && <p className="bad-field" id={`${k}${r.key}`}>{bad}</p>}
            </div>
          );
        };
        const auto = (v: string) => (self && i === 0 ? v : 'off');
        return (
          <fieldset className="guest" key={r.key}>
            <legend>{self && rows.length === 1 ? 'Tus datos' : `Persona ${i + 1}`}</legend>
            {field('name', 'Nombre y apellidos', { autoComplete: auto('name'), autoCapitalize: 'words', maxLength: 80 })}
            <div>
              {field('dni', r.passport ? 'Pasaporte' : 'DNI o NIE', { autoComplete: 'off', autoCapitalize: 'characters', spellCheck: false, maxLength: 16, placeholder: r.passport ? '' : '12345678Z' })}
              <button type="button" className="link" onClick={() => set(r.key, { passport: !r.passport, touched: { ...r.touched, dni: false } })}>{r.passport ? 'Tengo DNI o NIE' : 'Solo tengo pasaporte'}</button>
            </div>
            <div>
              {field('email', 'Correo', { type: 'email', inputMode: 'email', autoComplete: auto('email'), autoCapitalize: 'none', spellCheck: false, maxLength: 120 })}
              {typo && <button type="button" className="link" onClick={() => set(r.key, { email: typo })}>¿Querías decir {typo}?</button>}
              {i > 0 && rows[0].email && r.email !== rows[0].email && <button type="button" className="link" onClick={() => set(r.key, { email: rows[0].email })}>Usar el correo de la persona 1</button>}
            </div>
            {rows.length > 1 && <button type="button" className="link bad" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}><Trash2 />Quitar a esta persona</button>}
          </fieldset>
        );
      })}
      {rows.length < MAX_GUESTS && <button type="button" onClick={() => setRows([...rows, blank()])}><UserPlus />Añadir otra persona</button>}
      <input className="hp" name="web" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <label className="check"><input type="checkbox" checked={consent} onChange={(e) => { setError(''); setConsent(e.target.checked); }} /><span>{self ? 'Acepto el uso de los datos y, si apunto a otras personas, tengo su permiso.' : 'Estas personas saben que doy sus datos y me han dado permiso.'}</span></label>
      <p className="legal">{owner && !owner.includes('@') ? `${owner} usará` : 'La organización usará'} el nombre, el DNI y el correo para gestionar la entrada, controlar el acceso y llevar el registro de asistentes. En la puerta se comprobará el DNI. Para consultar, corregir o borrar los datos, responde al correo de la entrada o habla con la organización.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="main" disabled={busy}><Check />{busy ? 'Enviando…' : rows.length === 1 ? (self ? 'Apuntarme' : 'Apuntar') : `Apuntar a ${rows.length} personas`}</button>
    </form>
  );
}
