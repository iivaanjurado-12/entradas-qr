import { Pool, type PoolClient, type QueryResultRow } from 'pg';

const V1 = `
SELECT pg_advisory_xact_lock(74210001);
CREATE TABLE IF NOT EXISTS attendees (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  dni         TEXT NOT NULL,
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
CREATE TABLE IF NOT EXISTS login_fails (
  ip  TEXT NOT NULL,
  at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

// Versión 2: varias fiestas. Lo que hubiera de la versión 1 pasa a ser la primera fiesta.
const V2 = `
CREATE TABLE IF NOT EXISTS events (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  starts_at   TIMESTAMPTZ,
  ends_at     TIMESTAMPTZ,
  place       TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL DEFAULT '',
  color       TEXT NOT NULL DEFAULT '#ff5a36',
  poster      BYTEA,
  poster_v    INTEGER NOT NULL DEFAULT 0,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE CASCADE;
ALTER TABLE scans ADD COLUMN IF NOT EXISTS event_id INTEGER REFERENCES events(id) ON DELETE CASCADE;
DO $$
DECLARE first INTEGER;
BEGIN
  IF to_regclass('event') IS NOT NULL AND to_regclass('event_v1') IS NULL THEN
    IF EXISTS (SELECT 1 FROM attendees WHERE event_id IS NULL) OR EXISTS (SELECT 1 FROM event WHERE name <> '') THEN
      INSERT INTO events (name, place, message)
        SELECT COALESCE(NULLIF(name, ''), 'Mi fiesta'), place, message FROM event WHERE id = 1
        RETURNING id INTO first;
      UPDATE attendees SET event_id = first WHERE event_id IS NULL;
      UPDATE scans SET event_id = first WHERE event_id IS NULL;
    END IF;
    ALTER TABLE event RENAME TO event_v1;
  END IF;
END $$;
ALTER TABLE attendees ALTER COLUMN event_id SET NOT NULL;
ALTER TABLE attendees DROP CONSTRAINT IF EXISTS attendees_dni_key;
CREATE UNIQUE INDEX IF NOT EXISTS attendees_event_dni ON attendees (event_id, dni);
`;

// Versión 3: registro de personas. Sobrevive a las fiestas: al borrar una, su asistencia pasa a history.
const V3 = `
CREATE TABLE IF NOT EXISTS people (
  id          SERIAL PRIMARY KEY,
  dni         TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS history (
  id          SERIAL PRIMARY KEY,
  person_id   INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  party       TEXT NOT NULL,
  starts_at   TIMESTAMPTZ,
  entered_at  TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS history_person ON history (person_id);
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS person_id INTEGER REFERENCES people(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS attendees_person ON attendees (person_id);
INSERT INTO people (dni, name, email, created_at)
  SELECT DISTINCT ON (dni) dni, name, email, min(created_at) OVER (PARTITION BY dni) FROM attendees ORDER BY dni, id DESC
  ON CONFLICT (dni) DO NOTHING;
UPDATE attendees a SET person_id = p.id FROM people p WHERE p.dni = a.dni AND a.person_id IS NULL;
`;

// Versión 4: accesos con permisos. perms: ver lib/perms.ts. events: NULL si puede con todas las fiestas.
const V4 = `
CREATE TABLE IF NOT EXISTS accesses (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  perms       TEXT[] NOT NULL,
  events      INTEGER[],
  key_hash    TEXT NOT NULL UNIQUE,
  key_v       INTEGER NOT NULL DEFAULT 1,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen   TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE scans ADD COLUMN IF NOT EXISTS access_id INTEGER REFERENCES accesses(id) ON DELETE SET NULL;
`;

// Versión 5: tipos de entrada. Cada fiesta que ya existía recibe uno, "General", con toda su gente.
const V5 = `
CREATE TABLE IF NOT EXISTS ticket_types (
  id        SERIAL PRIMARY KEY,
  event_id  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name      TEXT NOT NULL,
  color     TEXT NOT NULL,
  drinks    INTEGER NOT NULL DEFAULT 0,
  kind      TEXT NOT NULL CHECK (kind IN ('invite', 'paid')),
  price     INTEGER,
  pos       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS ticket_types_event ON ticket_types (event_id);
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS type_id INTEGER REFERENCES ticket_types(id);
CREATE INDEX IF NOT EXISTS attendees_type ON attendees (type_id);
ALTER TABLE history ADD COLUMN IF NOT EXISTS type TEXT;
INSERT INTO ticket_types (event_id, name, color, kind)
  SELECT id, 'General', '#f4f1ea', 'invite' FROM events e WHERE NOT EXISTS (SELECT 1 FROM ticket_types WHERE event_id = e.id);
UPDATE attendees a SET type_id = t.id FROM ticket_types t WHERE t.event_id = a.event_id AND a.type_id IS NULL;
`;

// Versión 6: RRPP con enlace para apuntarse, y aprobación. Quien ya estaba en una lista queda aprobado.
const V6 = `
CREATE TABLE IF NOT EXISTS promoters (
  id          SERIAL PRIMARY KEY,
  event_id    INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  token       TEXT NOT NULL UNIQUE,
  active      BOOLEAN NOT NULL DEFAULT TRUE,
  quota       INTEGER,
  type_id     INTEGER REFERENCES ticket_types(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promoters_event ON promoters (event_id);
ALTER TABLE events ADD COLUMN IF NOT EXISTS signup BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected'));
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS promoter_id INTEGER REFERENCES promoters(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS attendees_promoter ON attendees (promoter_id);
`;

// Versión 7: panel propio para cada RRPP (su acceso) y quién aprobó o rechazó a cada persona. Se guarda el nombre por si luego se borra su acceso.
const V7 = `
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS reviewed_by TEXT;
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS reviewed_access INTEGER REFERENCES accesses(id) ON DELETE SET NULL;
ALTER TABLE history ADD COLUMN IF NOT EXISTS reviewed_by TEXT;
ALTER TABLE promoters ADD COLUMN IF NOT EXISTS access_id INTEGER REFERENCES accesses(id) ON DELETE SET NULL;
CREATE UNIQUE INDEX IF NOT EXISTS promoters_access ON promoters (event_id, access_id);
`;

const V8 = `
ALTER TABLE attendees ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  attendee_id INTEGER REFERENCES attendees(id) ON DELETE SET NULL,
  cents INTEGER NOT NULL,
  method TEXT NOT NULL,
  by_name TEXT NOT NULL,
  access_id INTEGER REFERENCES accesses(id) ON DELETE SET NULL,
  at TIMESTAMPTZ NOT NULL DEFAULT now(),
  scan_id TEXT UNIQUE,
  voided_at TIMESTAMPTZ,
  voided_by TEXT
);
CREATE INDEX IF NOT EXISTS payments_event ON payments (event_id);
CREATE INDEX IF NOT EXISTS payments_attendee ON payments (attendee_id);
CREATE TABLE IF NOT EXISTS alerts (
  id SERIAL PRIMARY KEY,
  event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  attendee_id INTEGER REFERENCES attendees(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  door TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  other_door TEXT,
  other_at TIMESTAMPTZ,
  scan_id TEXT NOT NULL,
  UNIQUE (scan_id, kind)
);
CREATE INDEX IF NOT EXISTS alerts_event ON alerts (event_id);
CREATE TABLE IF NOT EXISTS summaries (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  starts_at TIMESTAMPTZ,
  data JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE history ADD COLUMN IF NOT EXISTS summary_id INTEGER REFERENCES summaries(id) ON DELETE SET NULL;
`;

/** Crea o actualiza las tablas. Todo va en una transacción: o se aplica entero o nada. */
async function migrate(pool: Pool) {
  const { rows } = await pool.query(`SELECT EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'history' AND column_name = 'summary_id') AS done`);
  if (!rows[0].done) await pool.query(V1 + V2 + V3 + V4 + V5 + V6 + V7 + V8);
}

const g = globalThis as unknown as { pool?: Pool; ready?: Promise<unknown> };

async function ready() {
  if (!process.env.DATABASE_URL) throw new Error('Falta la variable DATABASE_URL');
  g.pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.DEMO === '1' ? 1 : 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  g.ready ??= migrate(g.pool).catch((e) => {
    g.ready = undefined;
    throw e;
  });
  await g.ready;
  return g.pool;
}

/** Lanza una consulta. La primera vez crea las tablas si no existen. */
export async function q<T extends QueryResultRow>(text: string, params: unknown[] = []) {
  return (await ready()).query<T>(text, params);
}

/** Varias consultas que se aplican todas o ninguna. */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>) {
  const c = await (await ready()).connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export type Attendee = {
  id: number;
  event_id: number;
  person_id: number | null;
  type_id: number | null;
  status: 'pending' | 'approved' | 'rejected';
  promoter_id: number | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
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
  paid_at: string | null;
};
