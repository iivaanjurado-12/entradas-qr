'use client';
import { Send } from 'lucide-react';

type T = { id: number; sent: boolean; closed: boolean };
const people = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

/** Separa a quien aún no tiene la entrada de quien ya la tiene, porque reenviar anula el QR anterior. */
export default function SendChoice({ tickets, onSend }: { tickets: T[]; onSend: (ids: number[], onlyPending: boolean) => void }) {
  const ready = tickets.filter((t) => !t.closed);
  const pending = ready.filter((t) => !t.sent);
  const sent = ready.filter((t) => t.sent);
  const skipped = tickets.length - ready.length;
  return (
    <>
      {pending.length > 0 && <button className="main" onClick={() => onSend(pending.map((t) => t.id), true)}><Send />Enviar a {pending.length} que no {pending.length === 1 ? 'lo tiene' : 'lo tienen'}</button>}
      {sent.length > 0 && (
        <div className="again">
          <button onClick={() => confirm(`Se enviará un QR nuevo a ${people(sent.length)} y el que tenían dejará de valer. ¿Seguimos?`) && onSend(sent.map((t) => t.id), false)}><Send />Volver a enviar a {sent.length} que ya {sent.length === 1 ? 'lo tiene' : 'lo tienen'}</button>
          <p className="hint">Reciben un QR nuevo y el anterior deja de valer.</p>
        </div>
      )}
      {skipped > 0 && <p className="hint">{people(skipped)} con la entrada ya usada, anulada o sin aprobar: no se {skipped === 1 ? 'le' : 'les'} envía.</p>}
    </>
  );
}
