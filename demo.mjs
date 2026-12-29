// Arranca la app con una base de datos en memoria y una entrada de ejemplo. Solo para probar.
import { spawn } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

const PORT = process.env.PORT ?? '3000';
const DB_PORT = 54329;
const url = `http://localhost:${PORT}`;

const db = await PGlite.create();
const server = new PGLiteSocketServer({ db, port: DB_PORT, host: '127.0.0.1' });
await server.start();

const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'dev', '-p', PORT], {
  stdio: ['ignore', 'ignore', 'inherit'],
  env: {
    ...process.env,
    DEMO: '1',
    DATABASE_URL: `postgres://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable`,
    ADMIN_PASSWORD: 'demo1234',
    DOOR_PIN: '123456',
    SESSION_SECRET: 'solo-para-la-demo-solo-para-la-demo',
    MAIL_FROM: 'Demo <demo@ejemplo.es>',
  },
});
const close = async () => { app.kill(); await server.stop().catch(() => {}); process.exit(); };
app.on('exit', close);
process.on('SIGINT', close);
process.on('SIGTERM', close);

// La primera petición hace que la app cree las tablas.
for (let i = 0; ; i++) {
  const r = await fetch(`${url}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"role":"door","password":"123456"}' }).catch(() => null);
  if (r?.ok) break;
  if (i > 60) { console.error('La app no ha arrancado.'); await close(); }
  await new Promise((ok) => setTimeout(ok, 1000));
}
await db.query(`UPDATE event SET name = 'Fiesta de prueba', date = 'Sábado, 22:00', place = 'Baena'`);
await db.query(
  `INSERT INTO attendees (name, dni, email, token, sent_at) VALUES ('Persona de Prueba', '12345678Z', 'prueba@ejemplo.es', $1, now())`,
  ['DEMOQRPARAPROBARLAENTRADA2'],
);
console.log(`
Demo lista: ${url}

  Puerta  ${url}/puerta   PIN 123456
  Panel   ${url}/panel    contraseña demo1234

Escanea demo-qr.png con la webcam. Para cerrar: Ctrl + C
`);
