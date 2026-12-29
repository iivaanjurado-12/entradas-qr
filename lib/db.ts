import { Pool, type QueryResultRow } from 'pg';

const SCHEMA = `
SELECT pg_advisory_xact_lock(74210001);
CREATE TABLE IF NOT EXISTS attendees (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  dni         TEXT NOT NULL UNIQUE,
  email       TEXT NOT NULL,
  token       TEXT NOT NULL UNIQUE,
  cancelled   BOOLEAN NOT NULL DEFAULT FALSE,
  sending_at  TIMESTAMPTZ,
  sent_at     TIMESTAMPTZ,
  send_error  TEXT,
  used_at     TIMESTAMPTZ,
  used_door   TEXT,
  used_scan   TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS scans (
  id           SERIAL PRIMARY KEY,
  attendee_id  INTEGER REFERENCES attendees(id) ON DELETE CASCADE,
  result       TEXT NOT NULL,
  door         TEXT,
  at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS event (
  id       INTEGER PRIMARY KEY CHECK (id = 1),
  name     TEXT NOT NULL DEFAULT '',
  date     TEXT NOT NULL DEFAULT '',
  place    TEXT NOT NULL DEFAULT '',
  message  TEXT NOT NULL DEFAULT ''
);
INSERT INTO event (id) VALUES (1) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS login_fails (
  ip  TEXT NOT NULL,
  at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

const g = globalThis as unknown as { pool?: Pool; ready?: Promise<unknown> };

/** Lanza una consulta. La primera vez crea las tablas si no existen. */
export async function q<T extends QueryResultRow>(text: string, params: unknown[] = []) {
  if (!process.env.DATABASE_URL) throw new Error('Falta la variable DATABASE_URL');
  g.pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.DEMO === '1' ? 1 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  g.ready ??= g.pool.query(SCHEMA).catch((e) => {
    g.ready = undefined;
    throw e;
  });
  await g.ready;
  return g.pool.query<T>(text, params);
}

export type Attendee = {
  id: number;
  name: string;
  dni: string;
  email: string;
  token: string;
  cancelled: boolean;
  sent_at: string | null;
  send_error: string | null;
  used_at: string | null;
  used_door: string | null;
  used_scan: string | null;
};
export type EventInfo = { name: string; date: string; place: string; message: string };

export async function getEvent() {
  return (await q<EventInfo>('SELECT name, date, place, message FROM event WHERE id = 1')).rows[0];
}
