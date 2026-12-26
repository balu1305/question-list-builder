/**
 * Embedded PostgreSQL harness for database / RLS / concurrency tests.
 *
 * It boots a throwaway PostgreSQL cluster, installs minimal stubs of the
 * Supabase-managed `auth` and `realtime` schemas, and applies every SQL file in
 * `supabase/migrations` in filename order — exactly what `supabase db push`
 * does on a hosted project.
 */
import EmbeddedPostgres from 'embedded-postgres';
import { Pool, type PoolClient } from 'pg';
import { readdir, readFile, rm, mkdir } from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';

export type Role = 'authenticated' | 'anon';

export interface DbActor {
  uid: string | null;
  role: Role;
  query: PoolClient['query'];
  release: () => Promise<void>;
}

export interface TestDatabase {
  pg: EmbeddedPostgres;
  pool: Pool;
  port: number;
  stop: () => Promise<void>;
  actor: (uid: string | null, role?: Role) => Promise<DbActor>;
  asAdmin: <T>(fn: (client: PoolClient) => Promise<T>) => Promise<T>;
}

const BOOTSTRAP_SQL = `
create role anon nologin;
create role authenticated nologin;

create schema auth;

create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid;
$$;

grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to public;

create schema realtime;

create table realtime.messages (
  id bigint generated always as identity primary key,
  topic text not null,
  extension text not null,
  payload jsonb,
  event text,
  private boolean not null default true,
  inserted_at timestamptz not null default now()
);

alter table realtime.messages enable row level security;
grant usage on schema realtime to anon, authenticated;
grant select, insert on realtime.messages to authenticated;
grant select on realtime.messages to anon;

create or replace function realtime.topic()
returns text
language sql
stable
as $$
  select nullif(current_setting('realtime.topic', true), '');
$$;

create or replace function realtime.send(
  payload jsonb,
  event text,
  topic text,
  "private" boolean default true
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Mirrors Supabase's realtime.send: the payload is stored as-is and the
  -- event name is stored in its own column.
  insert into realtime.messages (topic, extension, payload, event, "private")
  values (topic, 'broadcast', payload, event, "private");
end;
$$;

grant execute on function realtime.topic() to public;
grant execute on function realtime.send(jsonb, text, text, boolean) to public;
`;

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Could not allocate a port')));
      }
    });
  });
}

export async function startDatabase(): Promise<TestDatabase> {
  const port = await getFreePort();
  const databaseDir = path.join(os.tmpdir(), `qlb-pg-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  await mkdir(databaseDir, { recursive: true });

  const pg = new EmbeddedPostgres({
    databaseDir,
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: false,
    autoRehydrateSymlinks: true,
  });

  await pg.initialise();
  await pg.start();

  const pool = new Pool({
    host: '127.0.0.1',
    port,
    user: 'postgres',
    password: 'postgres',
    database: 'postgres',
    max: 40,
  });

  await pool.query(BOOTSTRAP_SQL);

  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

  for (const file of files) {
    const sql = await readFile(path.join(migrationsDir, file), 'utf8');
    try {
      await pool.query(sql);
    } catch (error) {
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
    }
  }

  const actor = async (uid: string | null, role: Role = 'authenticated'): Promise<DbActor> => {
    const client = await pool.connect();
    await client.query(`set role ${role}`);
    if (uid) {
      await client.query(`select set_config('request.jwt.claims', $1, false)`, [
        JSON.stringify({ sub: uid, role }),
      ]);
    } else {
      await client.query(`select set_config('request.jwt.claims', '', false)`);
    }
    return {
      uid,
      role,
      query: client.query.bind(client),
      release: async () => {
        try {
          await client.query('reset role');
          await client.query(`select set_config('request.jwt.claims', '', false)`);
        } catch {
          // connection may already be broken
        }
        client.release();
      },
    };
  };

  const asAdmin = async <T>(fn: (client: PoolClient) => Promise<T>): Promise<T> => {
    const client = await pool.connect();
    try {
      return await fn(client);
    } finally {
      client.release();
    }
  };

  const stop = async () => {
    await pool.end();
    try {
      await pg.stop();
    } catch {
      // ignore shutdown issues of the throwaway cluster
    }
    await rm(databaseDir, { recursive: true, force: true }).catch(() => undefined);
  };

  return { pg, pool, port, stop, actor, asAdmin };
}

/** Creates a host auth user (trigger creates the profile). Admin context. */
export async function createHost(
  db: TestDatabase,
  email: string,
  displayName = 'Host',
): Promise<string> {
  const result = await db.pool.query(
    `insert into auth.users (email, raw_user_meta_data)
     values ($1, jsonb_build_object('display_name', $2::text))
     returning id`,
    [email, displayName],
  );
  return result.rows[0].id as string;
}

/** Creates an anonymous participant auth user (no email). Admin context. */
export async function createAnonUser(db: TestDatabase): Promise<string> {
  const result = await db.pool.query(`insert into auth.users (email) values (null) returning id`);
  return result.rows[0].id as string;
}

export async function rpc<T = Record<string, unknown>>(
  actor: DbActor,
  fn: string,
  params: unknown[] = [],
): Promise<T> {
  const placeholders = params.map((_, i) => `$${i + 1}`).join(', ');
  const result = await actor.query(`select public.${fn}(${placeholders}) as result`, params);
  return result.rows[0].result as T;
}

export async function adminRpc<T = Record<string, unknown>>(
  db: TestDatabase,
  fn: string,
  params: unknown[] = [],
): Promise<T> {
  const placeholders = params.map((_, i) => `$${i + 1}`).join(', ');
  const result = await db.pool.query(`select public.${fn}(${placeholders}) as result`, params);
  return result.rows[0].result as T;
}
