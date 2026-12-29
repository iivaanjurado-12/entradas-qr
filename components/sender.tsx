'use client';
import { Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';

/** Envía entradas de una en una, con progreso. onlyPending evita repetir a quien ya la tiene. */
export function useSender() {
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    if (!progress) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [progress]);

  async function send(eventId: number, ids: number[], onlyPending: boolean) {
    stopped.current = false;
    let [done, sent, failed, streak] = [0, 0, 0, 0];
    let lastError = '';
    setProgress({ done, total: ids.length, failed });
    for (const id of ids) {
      if (stopped.current) break;
      try {
        const r = await api<{ skipped?: boolean }>('/api/send', { eventId, id, onlyPending });
        if (!r.skipped) sent++;
        streak = 0;
      } catch (e) {
        failed++;
        streak++;
        lastError = (e as Error).message;
      }
      setProgress({ done: ++done, total: ids.length, failed });
      if (streak >= 3) break; // clave mal puesta o límite diario: no insistir
      if (done < ids.length) await new Promise((r) => setTimeout(r, 400));
    }
    setProgress(null);
    return failed
      ? { text: `${sent} enviadas y ${failed} con error${streak >= 3 ? '. Envío detenido' : ''}. Último error: ${lastError}`, bad: true }
      : { text: `${sent} de ${ids.length} entradas enviadas.`, bad: false };
  }
  return { progress, send, stop: () => { stopped.current = true; } };
}

export function Sending({ sender: { progress: p, stop } }: { sender: ReturnType<typeof useSender> }) {
  return p && (
    <>
      <span role="status">Enviando {p.done} de {p.total}{p.failed ? ` (${p.failed} con error)` : ''}. No cierres esta página.</span>
      <button onClick={stop}><Square />Parar</button>
    </>
  );
}
