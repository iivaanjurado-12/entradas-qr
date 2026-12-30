'use client';
import { Download, Mail, RotateCcw, Trash2 } from 'lucide-react';
import { useState } from 'react';
import PartyForm from '@/components/party-form';
import Sheet from '@/components/sheet';
import { api } from '@/lib/client';
import type { Party } from '@/lib/events';

/** Pide confirmación y borra la fiesta. Devuelve false si se cancela. */
export async function deleteParty(party: Party) {
  const c = prompt(`Se borrará "${party.name}" y sus QR dejarán de valer. No se puede deshacer. Las personas y su asistencia seguirán en tu registro, y el resumen de la fiesta en Estadísticas.\nEscribe BORRAR para confirmar.`);
  if (c === null) return false;
  await api('/api/events', { id: party.id, mode: 'delete', confirm: c.trim().toUpperCase() }, 'DELETE');
  return true;
}

/** Ajustes de una fiesta. Se abre igual desde la lista de fiestas y desde dentro de una. */
export default function PartySettings({ party, onClose, onSaved, onDeleted }: { party: Party; onClose: () => void; onSaved: () => void; onDeleted: () => void }) {
  const [testTo, setTestTo] = useState('');
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(fn: () => Promise<unknown>, ok: string, then?: () => void) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ text: ok });
      then?.();
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
    setBusy(false);
  }
  function reset() {
    const c = prompt(`Todas las entradas de "${party.name}" volverán a estar sin usar.\nEscribe BORRAR para confirmar.`);
    if (c !== null) void run(() => api('/api/events', { id: party.id, mode: 'reset', confirm: c.trim().toUpperCase() }, 'DELETE'), 'Todas las entradas están sin usar.', onSaved);
  }
  const remove = () => deleteParty(party).then((ok) => ok && onDeleted(), (e) => setMsg({ text: e.message, bad: true }));

  return (
    <Sheet title={`Ajustes de ${party.name}`} onClose={onClose}>
      {party.total > party.pending && <p className="hint">Las entradas ya enviadas llevan los datos de ese momento. Si cambias la fecha o el lugar, avisa a tu gente: su QR sigue valiendo para la fecha nueva.</p>}
      <PartyForm party={party} onSaved={() => { onSaved(); onClose(); }} />
      {party.starts && (
        <form className="part" onSubmit={(e) => { e.preventDefault(); void run(() => api('/api/send', { eventId: party.id, test: testTo }), `Prueba enviada a ${testTo}. Su QR no vale para entrar.`); }}>
          <label>Ver cómo queda la entrada<input type="email" required placeholder="Tu correo" value={testTo} onChange={(e) => setTestTo(e.target.value)} /></label>
          <button disabled={busy}><Mail />Enviarme una prueba</button>
        </form>
      )}
      {msg && <p className={msg.bad ? 'error' : 'notice'} role="status">{msg.text}</p>}
      <div className="part danger">
        <a href={`/api/export?event=${party.id}`} download><Download />Descargar lista en CSV</a>
        <button className="link" disabled={busy} onClick={reset}><RotateCcw />Poner todas las entradas sin usar</button>
        <button className="link bad" disabled={busy} onClick={remove}><Trash2 />Borrar la fiesta</button>
      </div>
    </Sheet>
  );
}
