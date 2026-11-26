import { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';

export async function createPreviewStore() {
  const memory = new PGlite();
  await memory.waitReady;
  let pending = Promise.resolve();
  async function acquire() {
    let release!: () => void;
    const previous = pending;
    pending = new Promise<void>(resolve => { release = resolve; });
    await previous;
    return release;
  }
  async function execute(sql: string, parameters?: unknown[]) {
    if (parameters) return memory.query(sql, parameters);
    return (await memory.exec(sql)).at(-1);
  }
  const pool = {
    async query(sql: string, parameters?: unknown[]) {
      const release = await acquire();
      try { return await execute(sql, parameters); } finally { release(); }
    },
    async connect() { const release = await acquire(); return { query: execute, release }; },
  } as unknown as Pool;
  return { pool, close: () => memory.close() };
}
