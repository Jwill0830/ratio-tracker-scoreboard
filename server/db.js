import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MIGRATION_PATH = path.join(__dirname, 'migrations', '001_xfocus_v1.sql');

export async function createDb(options = {}) {
  const databaseUrl = options.databaseUrl ?? process.env.DATABASE_URL;
  let driver = 'pglite';
  let pool = null;
  let pglite = null;

  if (databaseUrl) {
    driver = 'pg';
    let useSsl = true;
    try {
      const parsed = new URL(databaseUrl);
      const host = parsed.hostname || '';
      const sslMode = parsed.searchParams.get('sslmode');
      if (sslMode === 'disable') useSsl = false;
      else if (sslMode === 'require' || sslMode === 'verify-full') useSsl = true;
      else if (host === 'localhost' || host === '127.0.0.1' || !host.includes('.')) useSsl = false;
    } catch {
      useSsl = !(databaseUrl.includes('localhost') || databaseUrl.includes('127.0.0.1'));
    }
    pool = new pg.Pool({
      connectionString: databaseUrl,
      ssl: useSsl ? { rejectUnauthorized: false } : false,
    });
  } else {
    const dataDir = options.pgliteDataDir ?? process.env.PGLITE_DATA_DIR ?? path.join(__dirname, '..', '.pglite-data');
    if (dataDir !== 'memory://') {
      fs.mkdirSync(dataDir, { recursive: true });
      pglite = new PGlite(dataDir);
    } else {
      pglite = new PGlite();
    }
    await pglite.waitReady;
  }

  const db = {
    driver,
    async query(sql, params = []) {
      if (driver === 'pg') {
        return pool.query(sql, params);
      }
      return pglite.query(sql, params);
    },
    async exec(sql) {
      if (driver === 'pg') {
        return pool.query(sql);
      }
      return pglite.exec(sql);
    },
    async migrate() {
      const ddl = fs.readFileSync(MIGRATION_PATH, 'utf8');
      await this.exec(ddl);
      const dir = path.dirname(MIGRATION_PATH);
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
      for (const f of files) {
        if (f === path.basename(MIGRATION_PATH)) continue;
        await this.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      }
    },
    async close() {
      if (pool) await pool.end();
      if (pglite) await pglite.close();
    },
  };

  if (options.autoMigrate !== false) {
    await db.migrate();
  }

  return db;
}
