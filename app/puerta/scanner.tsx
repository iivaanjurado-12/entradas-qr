'use client';
import { ArrowRight, Ban, Banknote, CalendarX, Camera, Check, CreditCard, HandCoins, HelpCircle, Smartphone, ListChecks, CircleCheck, CupSoda, Gift, CircleX, Clock, History, LayoutGrid, LogOut, Megaphone, RefreshCw, UserCheck, UserX, WifiOff, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import Cover from '@/components/cover';
import { api, ApiError, hour } from '@/lib/client';
import { ink, longDate, time } from '@/lib/dates';
import * as offline from '@/lib/offline';
import { can, type Me } from '@/lib/perms';
import { drinksText, euros, kindText, METHODS, methodName, priceOf, type Method, type TypeInfo } from '@/lib/types';

type Person = { id: number; name: string; dni: string; usedAt: string | null; usedDoor: string | null };
type Result = 'valid' | 'used' | 'cancelled' | 'unknown' | 'other' | 'date' | 'pending' | 'unpaid' | 'unlisted';
type TicketParty = { name: string; starts: string | null; ends: string | null; color: string; past: boolean };
type Key = { token: string } | { id: number };
type Answer = { result: Result; person: Person | null; party?: TicketParty | null; type?: TypeInfo | null };
type View =
  | { kind: 'scan' }
  | { kind: 'checking' }
  | { kind: 'offline'; key: Key; scanId: string; pay?: Method; why?: string }
  /** saved: comprobado con la lista guardada, sin conexión. pay: cobrada en este escaneo. */
  | (Answer & { kind: 'result'; key: Key; scanId: string; saved?: boolean; pay?: Method });
type Found = offline.Found;

const TITLE: Record<Result, string> = { valid: 'VÁLIDA', used: 'YA USADA', cancelled: 'ANULADA', unknown: 'NO EXISTE', other: 'OTRA FIESTA', date: 'NO ES HOY', pending: 'SIN APROBAR', unpaid: 'SIN PAGAR', unlisted: 'NO ESTÁ EN LA LISTA' };

const ICON: Record<Result, LucideIcon> = { valid: CircleCheck, used: History, cancelled: Ban, unknown: CircleX, other: CalendarX, date: CalendarX, pending: Clock, unpaid: HandCoins, unlisted: HelpCircle };
const PAY: Record<Method, LucideIcon> = { cash: Banknote, bizum: Smartphone, card: CreditCard };
const clock = (ms: number) => new Date(ms).toLocaleTimeString('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' });
const PROBLEM: Record<string, (p: offline.Problem) => string> = {
  double: (p) => `${p.name} ya había entrado: ${p.door ?? 'otra puerta'}${p.at ? `, ${hour(p.at)}` : ''}.`,
  paid: (p) => `${p.name} ya había pagado: se le ha cobrado dos veces.`,
  cancelled: (p) => `${p.name} tenía la entrada anulada o sin aprobar.`,
  old: (p) => `${p.name} entró con un QR antiguo: después se le envió otro.`,
  gone: (p) => `${p.name} ya no estaba en la lista.`,
};

const Drink = ({ n }: { n: number }) => (n ? <CupSoda /> : <Ban />);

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

type DoorParty = { id: number; name: string; color: string; has_poster: boolean; poster_v: number; starts: string | null; ends: string | null; inside: number | null; total: number | null };
type Doors = { open: DoorParty[]; next: { name: string; starts: string } | null };

/** Siempre abierto: cada QR dice de qué fiesta es, y solo pasa si esa fiesta es la de ahora. */
export default function Scanner({ me }: { me: Me }) {
  const [doors, setDoors] = useState<Doors | null>(null);
  const [only, setOnly] = useState<number | null>(null);
  // Lista guardada en este móvil para cuando falle la conexión.
  const [store, setStore] = useState<{ ok: boolean; at: number | null; unsent: number }>({ ok: false, at: null, unsent: 0 });
  const [down, setDown] = useState(false);
  const failed = useRef(0);
  const [notice, setNotice] = useState('');
  const allowed = can(me, 'offline');
  const look = useCallback(() => setStore({ ok: offline.ready(), at: offline.savedAt(), unsent: offline.unsent() }), []);
  const online = useCallback((yes: boolean) => { failed.current = yes ? 0 : Date.now(); setDown(!yes); }, []);
  const sync = useCallback(async () => {
    const bad = await offline.sync();
    if (bad.length) setNotice(`Revisa esto: ${bad.map((p) => PROBLEM[p.kind]?.(p) ?? p.name).join(' ')}`);
    look();
  }, [look]);
  const loadDoors = useCallback(async () => {
    try {
      setDoors(await api<Doors>('/api/door', {}, 'POST', 10_000));
      online(true);
      if (offline.unsent()) await sync();
    } catch (e) {
      if (e instanceof ApiError) return;
      online(false);
      if (offline.ready()) setDoors(offline.doors(can(me, 'counts')));
    }
  }, [me, online, sync]);
  useEffect(() => {
    const seen = () => document.visibilityState === 'visible';
    let live = true;
    void (async () => {
      // Lo guardado se carga siempre: puede haber entradas por enviar aunque ya no tenga el permiso.
      const able = await offline.start(JSON.stringify(me), me.name);
      if (!allowed) await offline.forget();
      if (!live) return;
      look();
      void loadDoors();
      if (allowed && able) {
        offline.keepPage().catch(() => {});
        await offline.refresh().catch(() => {});
        if (live) look();
      }
    })();
    const t = setInterval(() => { if (seen()) void loadDoors(); }, 30_000);
    const u = setInterval(() => { if (allowed && seen() && !failed.current) offline.refresh().then(look, () => {}); }, 60_000);
    // Con algo pendiente o sin conexión, se prueba más a menudo.
    const s = setInterval(() => { if (offline.unsent() || failed.current) void loadDoors(); }, 10_000);
    const back = () => { void loadDoors().then(() => { if (allowed) offline.refresh().then(look, () => {}); }); };
    const gone = () => online(false);
    window.addEventListener('online', back);
    window.addEventListener('offline', gone);
    return () => { live = false; clearInterval(t); clearInterval(u); clearInterval(s); window.removeEventListener('online', back); window.removeEventListener('offline', gone); };
  }, [allowed, loadDoors, look, me, online]);
  const open = doors?.open ?? [];
  const locked = open.length > 1 ? open.find((p) => p.id === only) : undefined;
  const eventId = locked?.id ?? null;
  const party = locked ?? (open.length === 1 ? open[0] : undefined);
  const [view, setView] = useState<View>({ kind: 'scan' });
  const [camera, setCamera] = useState<'off' | 'starting' | 'on'>('off');
  const [cameraError, setCameraError] = useState('');
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const busy = useRef(false); // evita mandar dos veces el mismo QR
  const paused = useRef(false); // con un resultado en pantalla, la cámara no lee

  const check = useCallback(async (key: Key, retryId?: string, pay?: Method) => {
    if (busy.current) return;
    busy.current = true;
    paused.current = true;
    setNotice('');
    setView({ kind: 'checking' });
    // El mismo identificador en todos los reintentos: si la primera petición llegó
    // pero se perdió la respuesta, el servidor sabe que no es un segundo escaneo.
    const scanId = retryId ?? crypto.randomUUID();
    const show = (r: Answer, saved: boolean) => {
      signal(r.result === 'valid');
      setView({ kind: 'result', ...r, key, scanId, saved, pay: r.result === 'valid' ? pay : undefined });
    };
    const local = async () => { show(await offline.check(key, scanId, eventId, pay), true); look(); };
    try {
      const known = await offline.find(key);
      // Ya pasó por este móvil y el servidor aún no lo sabe: no hay que preguntarle.
      if (known && offline.isQueued(known.i)) {
        await local();
      } else {
        const ready = offline.ready();
        for (let i = 0; ; i++) {
          try {
            if (ready && !navigator.onLine) throw new Error('sin conexión');
            // Con lista guardada no se hace esperar a la cola: 3 segundos, o 1 si acaba de fallar.
            const r = await api<Answer>('/api/scan', { ...key, eventId, scanId, pay }, 'POST', !ready ? 7000 : failed.current ? 1200 : 3000);
            online(true);
            if (r.person && (r.result === 'valid' || r.result === 'used')) await offline.learn(r.person.id, r.person.usedAt, r.person.usedDoor, pay && r.result === 'valid' ? true : undefined);
            show(r, false);
            void loadDoors();
            break;
          } catch (e) {
            if (e instanceof ApiError && e.status < 500) {
              signal(false);
              setView({ kind: 'offline', key, scanId, pay, why: e.message });
              break;
            }
            if (ready) {
              online(false);
              await local();
              setDoors(offline.doors(can(me, 'counts')));
              break;
            }
            if (i >= 2) {
              signal(false);
              setView({ kind: 'offline', key, scanId, pay });
              break;
            }
            await new Promise((ok) => setTimeout(ok, 500));
          }
        }
      }
    } catch {
      // No se ha podido leer ni guardar en el móvil: sin apuntarlo no se da paso.
      signal(false);
      setView({ kind: 'offline', key, scanId, pay });
    }
    busy.current = false;
  }, [eventId, loadDoors, look, me, online]);

  const next = () => {
    setView({ kind: 'scan' });
    setText('');
    setFound(null);
    // Un respiro para apartar el móvil antes de volver a leer.
    setTimeout(() => { if (!busy.current) paused.current = false; }, 600);
  };

  async function reject(v: Extract<View, { kind: 'result' }>) {
    const person = v.person!;
    const money = v.pay ? ` Devuélvele ${euros(priceOf(v.type))}.` : '';
    try {
      const saved = offline.ready();
      try {
        if (v.saved || (saved && !navigator.onLine)) throw new Error('sin conexión');
        await api('/api/scan', { id: person.id, scanId: v.scanId, reject: true }, 'POST', saved ? 4000 : 8000);
        await offline.learn(person.id, null, null, v.pay ? false : undefined);
      } catch (e) {
        if (!saved || e instanceof ApiError) throw e;
        await offline.giveBack(person.id, null, person.name, v.scanId, !!v.pay);
      }
      void loadDoors();
      look();
      setNotice(`Entrada de ${person.name} devuelta: sigue sin usar.${money}`);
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
      api<{ people: Found[] }>('/api/search', { text }, 'POST', offline.ready() ? 3000 : 8000)
        .then((r) => live && setFound(r.people))
        .catch(() => live && (offline.ready() ? setFound(offline.search(text)) : setNotice('No se ha podido buscar. Comprueba la conexión.')));
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [text]);

  const color = view.kind === 'result' ? (view.result === 'valid' ? 'ok' : view.result === 'unpaid' || view.result === 'unlisted' ? 'warn' : 'bad') : view.kind === 'offline' ? 'warn' : '';

  return (
    <main className="door" style={{ '--c': party?.color, '--ink': party && ink(party.color) } as React.CSSProperties}>
      <header className="bar">
        <strong>{me.name}</strong>
        <nav>
          {!me.owner && can(me, 'promote') && <a href="/rrpp"><Megaphone />Mi gente</a>}
          {can(me, 'view') && <a href="/panel"><LayoutGrid />Panel</a>}
          <button className="link" onClick={() => void offline.logout('/login')}><LogOut />Salir</button>
        </nav>
      </header>

      {down && store.ok && store.at ? (
        <p className="net off" role="status"><WifiOff /><span><b>SIN CONEXIÓN</b>Validando con la lista de las {clock(store.at)}{store.unsent > 0 && `. ${store.unsent} por enviar`}</span></p>
      ) : down && doors === null ? (
        <p className="net off" role="status"><WifiOff /><span><b>SIN CONEXIÓN</b>{allowed ? 'No hay ninguna lista guardada en este móvil.' : 'Sin internet no se puede validar.'}</span></p>
      ) : store.unsent > 0 ? (
        <p className="net" role="status"><RefreshCw />Enviando {store.unsent} {store.unsent === 1 ? 'entrada' : 'entradas'}…</p>
      ) : store.ok && store.at && (
        <p className="net"><ListChecks />Lista guardada a las {clock(store.at)}, por si se va internet</p>
      )}

      {party ? (
        <div className={`now ${party.has_poster ? '' : 'bare'}`}>
          {party.has_poster && <Cover party={party} />}
          <div><b>{party.name}</b><span>{party.starts && party.ends && `${time(party.starts)} a ${time(party.ends)}`}</span></div>
          {party.inside !== null && <p><b>{party.inside}</b> de {party.total}</p>}
        </div>
      ) : doors && (
        <p className="today">
          {open.length > 1 ? `Hoy hay ${open.length} fiestas. Cada QR te dirá de cuál es.` : 'Ahora no hay ninguna fiesta abierta. Puedes leer entradas, pero ninguna dará paso.'}
          {!open.length && doors.next && ` La siguiente es ${doors.next.name}, ${longDate(doors.next.starts).toLowerCase()}.`}
        </p>
      )}
      {open.length > 1 && (
        <label className="only">Dejar pasar a
          <select value={eventId ?? 0} onChange={(e) => setOnly(Number(e.target.value) || null)}>
            <option value={0}>Todas las fiestas de hoy</option>
            {open.map((p) => <option key={p.id} value={p.id}>Solo {p.name}</option>)}
          </select>
        </label>
      )}

      <div className={`cam ${camera === 'on' ? 'live' : ''}`}>
        <video ref={video} playsInline muted />
        {camera === 'on' && <i className="frame" aria-hidden="true" />}
        {camera !== 'on' && (
          <div className="cam-off">
            <button className="main" onClick={startCamera} disabled={camera === 'starting'}>
              <Camera />{camera === 'starting' ? 'Abriendo cámara…' : 'Activar cámara'}
            </button>
            {cameraError ? <p className="error" role="alert">{cameraError}</p> : <p>Si usas un lector USB o Bluetooth, escanea directamente.</p>}
          </div>
        )}
      </div>

      {notice && <p className={`notice ${notice.startsWith('Revisa') ? 'look' : ''}`} role="status">{notice}</p>}

      {can(me, 'search') && <section className="manual">
        <label>
          Buscar sin QR
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre o DNI" autoComplete="off" />
        </label>
        {found && (found.length === 0 ? <p>No hay nadie con ese nombre o DNI.</p> : (
          <ul>
            {found.map((p) => (
              <li key={p.id}>
                <div><b>{p.name}</b><span>{p.dni}</span><span>{p.type && <><i className="dot" style={{ background: p.typeColor! }} />{p.type}, </>}{p.party}{!p.open && p.starts && `, ${longDate(p.starts).toLowerCase()}`}</span>{p.due && !p.usedAt && !p.cancelled && <span className="due">Por cobrar {euros(p.due)}</span>}</div>
                {p.cancelled ? <em>Anulada</em> : p.usedAt ? <em>Entró {hour(p.usedAt)}</em> : !p.open || (eventId && p.party !== party?.name) ? <em className="no">No es hoy aquí</em> : (
                  <button onClick={(e) => { e.currentTarget.blur(); void check({ id: p.id }); }}><UserCheck />Dar entrada</button>
                )}
              </li>
            ))}
          </ul>
        ))}
      </section>}

      {view.kind !== 'scan' && (
        <div className={`result ${color}`} role="alertdialog" aria-live="assertive">
          {view.kind === 'checking' && <h1>Comprobando…</h1>}
          {view.kind === 'offline' && (
            <>
              {view.why ? <><Ban className="big" /><h1>NO SE PUEDE</h1><p>{view.why}. No dejes pasar todavía.</p></> : <><WifiOff className="big" /><h1>SIN CONEXIÓN</h1><p>No se ha podido comprobar. No dejes pasar todavía.</p></>}
              <div className="actions">
                <button className="main" onClick={() => check(view.key, view.scanId, view.pay)}><RefreshCw />Volver a comprobar</button>
                <button onClick={next}>Cancelar</button>
              </div>
            </>
          )}
          {view.kind === 'result' && (
            <>
              {view.saved && <div className="strip"><WifiOff />SIN CONEXIÓN{store.at && `, lista de las ${clock(store.at)}`}</div>}
              {(() => { const I = view.result === 'unpaid' ? ICON.unpaid : ICON[view.result]; return <I className="big" />; })()}
              <h1>{view.result === 'unpaid' && can(me, 'charge') ? `COBRAR ${euros(priceOf(view.type))}` : TITLE[view.result]}</h1>
              {view.person && (
                <div className="id">
                  {view.type && view.result !== 'date' && (
                    <div className="type" style={{ background: view.type.color, color: ink(view.type.color) }}>
                      <b>{view.type.name}</b>
                      <span><Drink n={view.type.drinks} />{drinksText(view.type.drinks)}</span>
                      <span>{view.type.kind === 'paid' ? <Banknote /> : <Gift />}{kindText(view.type)}</span>
                    </div>
                  )}
                  <div className="who">{view.person.name}</div>
                  <div className="dni">{view.person.dni}</div>
                  {view.party && (
                    <div className="for" style={view.result === 'date' || view.result === 'other' || !view.type ? { background: view.party.color, color: ink(view.party.color) } : undefined}>
                      <b>{view.party.name}</b>
                      {view.party.starts ? `${longDate(view.party.starts)}, ${time(view.party.starts)}` : 'Sin fecha'}
                    </div>
                  )}
                </div>
              )}
              {view.result === 'valid' && <p>Compara el nombre y el número con el DNI físico.</p>}
              {view.result === 'valid' && view.pay && <p><b>Cobrado: {euros(priceOf(view.type))}, {methodName(view.pay).toLowerCase()}.</b></p>}
              {view.result === 'unpaid' && (can(me, 'charge') ? <p>Comprueba el DNI antes de cobrar. Entra al elegir cómo paga.</p> : <p>Le falta pagar {euros(priceOf(view.type))}. Mándala a quien cobra. No se ha gastado.</p>)}
              {view.result === 'unlisted' && <p>No dejes pasar todavía. Puede ser de otra fecha, o de alguien aprobado después de guardar la lista. Vuelve a comprobarlo con conexión.</p>}
              {view.result === 'used' && view.person?.usedAt && <p>Ya entró: {hour(view.person.usedAt)}, {view.person.usedDoor}.</p>}
              {view.result === 'cancelled' && <p>La organización ha anulado esta entrada.</p>}
              {view.result === 'other' && <p>No dejes pasar. {view.person ? 'Su entrada es para la otra fiesta de hoy.' : 'Su entrada es de una fiesta que no controlas.'} No se ha gastado.</p>}
              {view.result === 'date' && <p>No dejes pasar. {view.party?.past ? 'Su entrada era para una fiesta que ya pasó.' : 'El QR es bueno, pero para otra fecha. No se ha gastado.'}</p>}
              {view.result === 'pending' && <p>No dejes pasar. La organización no ha aprobado a esta persona.</p>}
              {view.result === 'unknown' && <p>Este QR es falso o ya no vale.</p>}
              {notice && <p><b>{notice}</b></p>}
              {view.result === 'unpaid' && can(me, 'charge') ? (
                <div className="actions">
                  <div className="ways">{METHODS.map(([m, label]) => { const I = PAY[m]; return <button key={m} className="main" onClick={() => check(view.key, view.scanId, m)}><I />{label}</button>; })}</div>
                  <button onClick={next}>No paga, cancelar</button>
                </div>
              ) : <div className="actions">
                {view.result === 'unlisted' && <button onClick={() => check(view.key, view.scanId)}><RefreshCw />Volver a comprobar</button>}
                <button className="main" onClick={next}>{view.result === 'valid' ? <Check /> : <ArrowRight />}{view.result === 'valid' ? 'Coincide, siguiente' : 'Siguiente'}</button>
                {view.result === 'valid' && view.person && (
                  <button onClick={() => reject(view)}><UserX />El DNI no coincide</button>
                )}
              </div>}
            </>
          )}
        </div>
      )}
    </main>
  );
}
