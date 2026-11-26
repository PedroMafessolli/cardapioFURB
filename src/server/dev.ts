import { createApp } from './app';
import { run } from './index';
import type { Pool } from 'pg';

async function main() {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
  const pool: Pool = require('../../config/database');
  await run(createApp(pool, { middleware: vite.middlewares }), () => vite.close());
}
void main();
