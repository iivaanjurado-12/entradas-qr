'use client';
import { useState } from 'react';
import { api } from '@/lib/client';

export default function LoginForm({ initial }: { initial: 'admin' | 'door' }) {
  const [role, setRole] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('/api/login', { role, password: f.get('password'), door: f.get('door') });
      location.href = role === 'admin' ? '/panel' : '/puerta';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  const door = role === 'door';
  return (
    <main className="login">
      <h1 className="display">{door ? 'Control de puerta' : 'Tus fiestas'}</h1>
      <form onSubmit={submit}>
        {door && (
          <label>
            Nombre de la puerta
            <input name="door" placeholder="Puerta 1" maxLength={30} autoComplete="off" />
          </label>
        )}
        <label>
          {door ? 'PIN' : 'Contraseña'}
          <input key={role} name="password" type="password" required autoComplete={door ? 'off' : 'current-password'} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main" disabled={busy}>{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <button className="link" onClick={() => { setRole(door ? 'admin' : 'door'); setError(''); }}>
        {door ? 'Entrar al panel' : 'Ir al control de puerta'}
      </button>
    </main>
  );
}
