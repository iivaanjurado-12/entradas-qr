'use client';
import { LogIn } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/client';

/** Destino de los enlaces personales. La clave va detrás de #, así no queda en los registros del servidor. */
export default function Enter() {
  const key = useRef('');
  const [state, setState] = useState<'wait' | 'ready' | 'busy' | 'bad'>('wait');
  const [error, setError] = useState('');
  useEffect(() => {
    key.current = location.hash.slice(1);
    setState(key.current ? 'ready' : 'bad');
    if (!key.current) setError('A este enlace le falta la clave. Pide que te lo pasen otra vez.');
  }, []);

  async function enter() {
    setState('busy');
    try {
      await api('/api/login', { key: key.current });
      location.replace('/');
    } catch (e) {
      setError((e as Error).message);
      setState('bad');
    }
  }
  return (
    <main className="login">
      <h1 className="display">Tu acceso</h1>
      {error ? <form><p className="error" role="alert">{error}</p></form> : (
        <form onSubmit={(e) => { e.preventDefault(); void enter(); }}>
          <p>Este enlace es personal. No lo compartas.</p>
          <button className="main" disabled={state !== 'ready'}><LogIn />{state === 'busy' ? 'Entrando…' : 'Entrar'}</button>
        </form>
      )}
    </main>
  );
}
