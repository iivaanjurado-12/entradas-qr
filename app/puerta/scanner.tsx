'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Cover from '@/components/cover';
import { api, hour } from '@/lib/client';
import { ink, longDate, time, when } from '@/lib/dates';
import type { Party } from '@/lib/events';

type Person = { id: number; name: string; dni: string; usedAt: string | null; usedDoor: string | null };
type Result = 'valid' | 'used' | 'cancelled' | 'unknown' | 'other' | 'closed';
type TicketParty = { name: string; starts: string | null; ends: string | null };
type Key = { token: string } | { id: number };
type View =
  | { kind: 'scan' }
  | { kind: 'checking' }
  | { kind: 'offline'; key: Key; scanId: string }
  | { kind: 'result'; result: Result; person: Person | null; party?: TicketParty | null; scanId: string };
type Found = { id: number; name: string; dni: string; usedAt: string | null; cancelled: boolean };

const TITLE: Record<Result, string> = { valid: 'VÁLIDA', used: 'YA USADA', cancelled: 'ANULADA', unknown: 'NO EXISTE', other: 'OTRA FIESTA', closed: 'FUERA DE HORA' };

let audio: AudioContext | undefined;
function signal(ok: boolean) {
  navigator.vibrate?.(ok ? 120 : [200, 100, 200, 100, 200]);
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.connect(g).connect(audio.destination);
    o.type = ok ? 'sine' : 'square';
    o.frequency.value = ok ? 1100 : 190;
    g.gain.value = 0.2;
    o.start();
    o.stop(audio.currentTime + (ok ? 0.15 : 0.6));
  } catch {}
}

type Doors = { open: Party[]; next: { name: string; starts: string } | null };

/** Elige sola la fiesta de hoy. Si hay varias abiertas a la vez, pregunta cuál es. */
export default function Door({ door, admin }: { door: string; admin: boolean }) {
  const [doors, setDoors] = useState<Doors | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api<Doors>('/api/door', {}, 'POST', 10_000).then((d) => { setDoors(d); setError(''); }, (e) => setError((e as Error).message)), []);
  useEffect(() => {
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const party = doors?.open.find((p) => p.id === picked) ?? (doors?.open.length === 1 ? doors.open[0] : null);
  const bar = (
    <header className="bar">
      <strong>{door}</strong>
      <nav>
        {doors && doors.open.length > 1 && party && <button className="link" onClick={() => setPicked(null)}>Cambiar fiesta</button>}
        {admin && <a href="/panel">Panel</a>}
        <button className="link" onClick={() => api('/api/logout').finally(() => { location.href = '/login'; })}>Salir</button>
      </nav>
    </header>
  );

  if (party) return <Scanner key={party.id} party={party} bar={bar} />;
  return (
    <main className="door">
      {bar}
      {!doors ? <p>{error || 'Buscando la fiesta de hoy…'}</p> : doors.open.length > 1 ? (
        <>
          <h1 className="display">¿Qué fiesta controlas?</h1>
          <div className="pick">
            {doors.open.map((p) => (
              <button key={p.id} onClick={() => setPicked(p.id)}>
                <Cover party={p} />
                <span><b>{p.name}</b>{p.starts && time(p.starts)}{p.place && `, ${p.place}`}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="closed">
          <h1 className="display">Hoy no hay fiesta</h1>
          {doors.next ? <p>La siguiente es {doors.next.name}: {longDate(doors.next.starts)}, a las {time(doors.next.starts)}. El escáner se abre 6 horas antes.</p> : <p>No hay ninguna fiesta próxima con fecha.</p>}
          <button onClick={load}>Volver a mirar</button>
        </div>
      )}
    </main>
  );
}

function Scanner({ party, bar }: { party: Party; bar: React.ReactNode }) {
  const eventId = party.id;
  const [inside, setInside] = useState(party.inside);
  useEffect(() => setInside(party.inside), [party.inside]);
  const [view, setView] = useState<View>({ kind: 'scan' });
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [cameraError, setCameraError] = useState('');
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [notice, setNotice] = useState('');
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false); // evita mandar dos veces el mismo QR
  const paused = useRef(false); // con un resultado en pantalla, la cámara no lee

  const check = useCallback(async (key: Key, retryId?: string) => {
    if (busy.current) return;
    busy.current = true;
    paused.current = true;
    setNotice('');
    setView({ kind: 'checking' });
    // El mismo identificador en todos los reintentos: si la primera petición llegó
    // pero se perdió la respuesta, el servidor sabe que no es un segundo escaneo.
    const scanId = retryId ?? crypto.randomUUID();
    for (let i = 0; ; i++) {
      try {
        const r = await api<{ result: Result; person: Person | null; party?: TicketParty | null; inside: number }>('/api/scan', { ...key, eventId, scanId }, 'POST', 7000);
        signal(r.result === 'valid');
        setInside(r.inside);
        setView({ kind: 'result', ...r, scanId });
        break;
      } catch {
        if (i >= 2) {
          signal(false);
          setView({ kind: 'offline', key, scanId });
          break;
        }
        await new Promise((ok) => setTimeout(ok, 500));
      }
    }
    busy.current = false;
  }, [eventId]);

  const next = () => {
    setView({ kind: 'scan' });
    setText('');
    setFound(null);
    // Un respiro para apartar el móvil antes de volver a leer.
    setTimeout(() => { if (!busy.current) paused.current = false; }, 600);
  };

  async function reject(person: Person, scanId: string) {
    try {
      const r = await api<{ inside: number }>('/api/scan', { id: person.id, eventId, scanId, reject: true }, 'POST', 8000);
      setInside(r.inside);
      setNotice(`Entrada de ${person.name} devuelta: sigue sin usar.`);
      next();
    } catch {
      setNotice('No se ha podido devolver la entrada. Comprueba la conexión y vuelve a pulsar.');
    }
  }

  async function startCamera() {
    setCameraError('');
    setCamera('starting');
    try {
      audio ??= new AudioContext(); // el sonido solo se permite tras tocar la pantalla
      void audio.resume();
    } catch {}
    try {
      if (!navigator.mediaDevices) throw new Error('insecure');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      video.current!.srcObject = stream;
      await video.current!.play();
      stream.getVideoTracks()[0].onended = () => setCamera('off');
      setCamera('on');
    } catch (e) {
      setCamera('off');
      const n = (e as Error).name;
      setCameraError(
        n === 'NotAllowedError' ? 'No hay permiso para la cámara. Actívalo en los ajustes del navegador para esta web.'
          : n === 'NotFoundError' ? 'No se encuentra ninguna cámara.'
          : 'No se ha podido abrir la cámara. Cierra otras apps que la usen y comprueba que la dirección empieza por https.',
      );
    }
  }

  // Lectura continua de la cámara
  useEffect(() => {
    if (camera !== 'on') return;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const timer = setInterval(() => {
      const v = video.current;
      if (!v || paused.current || !v.videoWidth) return;
      const k = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight));
      canvas.width = Math.round(v.videoWidth * k);
      canvas.height = Math.round(v.videoHeight * k);
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code?.data) void check({ token: code.data });
    }, 140);
    let lock: { release(): Promise<void> } | undefined;
    const awake = async () => {
      if (document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock?.request('screen'); } catch {}
      video.current?.play().catch(() => {});
    };
    void awake();
    document.addEventListener('visibilitychange', awake);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', awake);
      void lock?.release();
    };
  }, [camera, check]);

  useEffect(() => () => {
    (video.current?.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
  }, []);

  // Lector USB o Bluetooth: escribe el código como un teclado y termina en Intro
  useEffect(() => {
    let buf = '';
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT') return;
      const now = performance.now();
      if (now - last > 300) buf = '';
      last = now;
      if ((e.key === 'Enter' || e.key === 'Tab') && buf.length >= 6) {
        // Sin esto, el Intro del lector pulsaría el botón que tuviera el foco.
        e.preventDefault();
        e.stopPropagation();
        const token = buf;
        buf = '';
        void check({ token });
      } else if (e.key.length === 1) {
        buf += e.key;
        if (e.key === ' ') e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [check]);

  // Búsqueda manual
  useEffect(() => {
    if (text.trim().length < 3) return setFound(null);
    let live = true;
    const t = setTimeout(() => {
      api<{ people: Found[] }>('/api/search', { text, eventId }, 'POST', 8000)
        .then((r) => live && setFound(r.people))
        .catch(() => live && setNotice('No se ha podido buscar. Comprueba la conexión.'));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [text, eventId]);

  const color = view.kind === 'result' ? (view.result === 'valid' ? 'ok' : 'bad') : view.kind === 'offline' ? 'warn' : '';

  return (
    <main className="door" style={{ '--c': party.color, '--ink': ink(party.color) } as React.CSSProperties}>
      {bar}
      <div className="now">
        <Cover party={party} />
        <div><b>{party.name}</b><span>{party.starts && party.ends && `${time(party.starts)} a ${time(party.ends)}`}</span></div>
        <p><b>{inside}</b> de {party.total}</p>
      </div>

      <div className={`cam ${camera === 'on' ? 'live' : ''}`}>
        <video ref={video} playsInline muted />
        {camera === 'on' && <i className="frame" aria-hidden="true" />}
        {camera !== 'on' && (
          <div className="cam-off">
            <button className="main" onClick={startCamera} disabled={camera === 'starting'}>
              {camera === 'starting' ? 'Abriendo cámara…' : 'Activar cámara'}
            </button>
            {cameraError ? <p className="error" role="alert">{cameraError}</p> : <p>Si usas un lector USB o Bluetooth, escanea directamente.</p>}
          </div>
        )}
      </div>

      {notice && <p className="notice" role="status">{notice}</p>}

      <section className="manual">
        <label>
          Buscar sin QR
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre o DNI" autoComplete="off" />
        </label>
        {found && (found.length === 0 ? <p>No hay nadie con ese nombre o DNI.</p> : (
          <ul>
            {found.map((p) => (
              <li key={p.id}>
                <div><b>{p.name}</b><span>{p.dni}</span></div>
                {p.cancelled ? <em>Anulada</em> : p.usedAt ? <em>Entró {hour(p.usedAt)}</em> : (
                  <button onClick={(e) => { e.currentTarget.blur(); void check({ id: p.id }); }}>Dar entrada</button>
                )}
              </li>
            ))}
          </ul>
        ))}
      </section>

      {view.kind !== 'scan' && (
        <div className={`result ${color}`} role="alertdialog" aria-live="assertive">
          {view.kind === 'checking' && <h1>Comprobando…</h1>}
          {view.kind === 'offline' && (
            <>
              <h1>SIN CONEXIÓN</h1>
              <p>No se ha podido comprobar. No dejes pasar todavía.</p>
              <div className="actions">
                <button className="main" onClick={() => check(view.key, view.scanId)}>Volver a comprobar</button>
                <button onClick={next}>Cancelar</button>
              </div>
            </>
          )}
          {view.kind === 'result' && (
            <>
              <h1>{TITLE[view.result]}</h1>
              {view.person && view.result !== 'other' && (
                <div className="id">
                  <div className="who">{view.person.name}</div>
                  <div className="dni">{view.person.dni}</div>
                </div>
              )}
              {view.result === 'valid' && <p>Compara el nombre y el número con el DNI físico.</p>}
              {view.result === 'used' && view.person?.usedAt && <p>Ya entró: {hour(view.person.usedAt)}, {view.person.usedDoor}.</p>}
              {view.result === 'cancelled' && <p>La organización ha anulado esta entrada.</p>}
              {view.result === 'other' && view.party && (
                <>
                  <div className="id"><div className="who">{view.party.name}</div><p>{when(view.party.starts, view.party.ends)}</p></div>
                  <p>Esta entrada es de esa fiesta, no de la que controlas. No se ha marcado como usada.</p>
                </>
              )}
              {view.result === 'closed' && <p>La puerta de esta fiesta está cerrada a esta hora. No se ha marcado como usada.</p>}
              {view.result === 'unknown' && <p>Este QR es falso o ya no vale.</p>}
              {notice && <p><b>{notice}</b></p>}
              <div className="actions">
                <button className="main" onClick={next}>{view.result === 'valid' ? 'Coincide, siguiente' : 'Siguiente'}</button>
                {view.result === 'valid' && view.person && (
                  <button onClick={() => reject(view.person!, view.scanId)}>El DNI no coincide</button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </main>
  );
}
