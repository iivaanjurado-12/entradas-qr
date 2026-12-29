// Arranca la app con una base de datos en memoria y dos fiestas de ejemplo. Solo para probar.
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
// Una fiesta de hoy, abierta ahora, y otra dentro de dos semanas con su propio QR.
const party = async (name, place, color, starts, ends) =>
  (await db.query(`INSERT INTO events (name, place, color, starts_at, ends_at) VALUES ($1, $2, $3, now() + $4::interval, now() + $5::interval) RETURNING id`, [name, place, color, starts, ends])).rows[0].id;
const today = await party('Fiesta de hoy', 'Baena', '#ff4f9a', '-1 hour', '8 hours');
const later = await party('Noche remember', 'Baena', '#27c3f3', '14 days', '14 days 7 hours');
const person = `INSERT INTO attendees (event_id, name, dni, email, token, sent_at) VALUES ($1, 'Persona de Prueba', '12345678Z', 'prueba@ejemplo.es', $2, now())`;
await db.query(person, [today, 'DEMOQRPARAPROBARLAENTRADA2']);
await db.query(person, [later, 'DEMOQRDEOTRAFIESTADISTINTA']);
console.log(`
Demo lista: ${url}

  Puerta  ${url}/puerta   PIN 123456
  Panel   ${url}/panel    contraseña demo1234

Escanea demo-qr.png con la webcam (válido) y demo-qr-otra-fiesta.png (no es de hoy). Para cerrar: Ctrl + C
`);
