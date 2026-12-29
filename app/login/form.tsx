'use client';
import { LogIn } from 'lucide-react';
import { useState } from 'react';
import { api } from '@/lib/client';

export default function LoginForm({ initial }: { initial: 'owner' | 'key' }) {
  const [mode, setMode] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const owner = mode === 'owner';

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = String(new FormData(e.currentTarget).get('value'));
    setBusy(true);
    setError('');
    try {
      await api('/api/login', owner ? { password: value } : { key: value });
      location.href = '/';
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="login">
      <h1 className="display">{owner ? 'Tus fiestas' : 'Tu acceso'}</h1>
      <form method="post" onSubmit={submit}>
        <label>
          {owner ? 'Contraseña' : 'Clave'}
          <input key={mode} name="value" type={owner ? 'password' : 'text'} required autoCapitalize="characters" autoComplete={owner ? 'current-password' : 'off'} spellCheck={false} />
        </label>
        {!owner && <p className="hint">Es la que va en el enlace que te ha pasado la organización.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main" disabled={busy}><LogIn />{busy ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <button className="link" onClick={() => { setMode(owner ? 'key' : 'owner'); setError(''); }}>
        {owner ? 'Tengo una clave de acceso' : 'Soy el organizador'}
      </button>
    </main>
  );
}
