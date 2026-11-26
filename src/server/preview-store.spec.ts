import { expect, it } from 'vitest';
import { createPreviewStore } from './preview-store';
import type { Pool } from 'pg';
const initialize: (database: Pool) => Promise<void> = require('../../database/initialize');

it('isola uma transação da demonstração das consultas concorrentes', async () => {
  const store = await createPreviewStore();
  try {
    await initialize(store.pool);
    const client = await store.pool.connect();
    let released = false;
    try {
      await client.query('BEGIN');
      await client.query("INSERT INTO produtos (nome, preco_centavos, peso_gramas) VALUES ('Temporário', 1000, 100)");
      let finished = false;
      const pendingRead = store.pool.query('SELECT * FROM produtos').then(result => { finished = true; return result; });
      await Promise.resolve();
      expect(finished).toBe(false);
      await client.query('ROLLBACK'); client.release(); released = true;
      expect((await pendingRead).rows).toHaveLength(0);
    } finally { if (!released) { await client.query('ROLLBACK'); client.release(); } }
  } finally { await store.close(); }
});
