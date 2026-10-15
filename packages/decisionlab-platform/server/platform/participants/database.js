import { mkdir, open, readFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const defaultDirectory = path.resolve(process.cwd(), '.local-data/participants');

async function lockDirectory(directory) {
  await mkdir(path.dirname(directory), { recursive: true, mode: 0o700 });
  const lockPath = `${directory}.lock`;
  try {
    const handle = await open(lockPath, 'wx', 0o600);
    await handle.writeFile(String(process.pid));
    await handle.close();
    return () => unlink(lockPath);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const pid = Number(await readFile(lockPath, 'utf8'));
    if (!Number.isInteger(pid) || pid <= 0) throw new Error('Invalid local database lock. Check the running server before removing it.');
    try { process.kill(pid, 0); } catch (probeError) {
      if (probeError.code === 'ESRCH') {
        await unlink(lockPath);
        return lockDirectory(directory);
      }
    }
    throw new Error('Local profile database is already open. Use PostgreSQL for multiple server processes.');
  }
}

export async function openDatabase({
  url = process.env.DATABASE_URL,
  directory = process.env.PROFILE_DATA_DIR || defaultDirectory,
  production = process.env.NODE_ENV === 'production',
} = {}) {
  if (url) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 });
    const leases = new Set();
    let leaseFailure = null;
    pool.on('error', () => console.error('Profile database connection failed.'));
    const wrap = (client) => ({
      query: (sql, params) => client.query(sql, params), exec: (sql) => client.query(sql),
    });
    return {
      ...wrap(pool), kind: 'postgres', close: async () => {
        for (const release of [...leases]) await release();
        await pool.end();
      },
      acquireLease: async (key) => {
        const client = await pool.connect();
        let lost = false;
        // A lost dedicated connection also loses its advisory lock. Do not let this
        // process resume writes after another server may have recovered its session.
        client.on('error', () => {
          lost = true;
          leaseFailure = Object.assign(new Error('Tracking server lease was lost; restart required.'), { code: 'TRACKING_LEASE_LOST' });
        });
        try {
          const result = await client.query('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked', [key]);
          if (!result.rows[0].locked) throw new Error('Another game server already owns this tracking identity.');
        } catch (error) { client.release(); throw error; }
        const release = async () => {
          leases.delete(release);
          try { if (!lost) await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [key]); }
          finally { client.release(lost); }
        };
        leases.add(release);
        return release;
      },
      transaction: async (fn) => {
        if (leaseFailure) throw leaseFailure;
        const client = await pool.connect();
        try {
          await client.query('BEGIN');
          const result = await fn(wrap(client));
          await client.query('COMMIT');
          return result;
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally { client.release(); }
      },
    };
  }
  if (production) throw new Error('DATABASE_URL is required in production.');
  const release = directory === 'memory://' ? async () => {} : await lockDirectory(path.resolve(directory));
  try {
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite(directory);
    await db.waitReady;
    return {
      kind: 'pglite', query: (sql, params) => db.query(sql, params), exec: (sql) => db.exec(sql),
      transaction: (fn) => db.transaction(fn),
      close: async () => { try { await db.close(); } finally { await release(); } },
    };
  } catch (error) { await release(); throw error; }
}

export async function migrateDatabase(db) {
  await db.transaction(async (tx) => {
    if (db.kind === 'postgres') await tx.query('SELECT pg_advisory_xact_lock(74120591)');
    await tx.exec('CREATE TABLE IF NOT EXISTS participant_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const applied = new Set((await tx.query('SELECT name FROM participant_migrations')).rows.map((row) => row.name));
    const directory = path.join(here, 'migrations');
    for (const name of (await readdir(directory)).filter((name) => name.endsWith('.sql')).sort()) {
      if (applied.has(name)) continue;
      await tx.exec(await readFile(path.join(directory, name), 'utf8'));
      await tx.query('INSERT INTO participant_migrations (name) VALUES ($1)', [name]);
    }
  });
}
