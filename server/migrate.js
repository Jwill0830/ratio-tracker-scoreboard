import { createDb } from './db.js';

const db = await createDb({ autoMigrate: true });
const { rows } = await db.query(
  `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
);
console.log(`[migrate] driver=${db.driver} tables=${rows.length}:`, rows.map((r) => r.table_name).join(', '));
await db.close();
