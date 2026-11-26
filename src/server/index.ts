import type { Express } from 'express';
import type { Pool } from 'pg';
import type { Server } from 'node:http';
import { createApp } from './app';
import { getTemplate } from './pdf';

const pool: Pool = require('../../config/database');
const initializeDatabase: (database: Pool) => Promise<void> = require('../../database/initialize');
interface StartOptions {
  database?: Pool; initialize?: (database: Pool) => Promise<void>; application?: Express;
  port?: number; host?: string;
}
export async function startServer({
  database = pool, initialize = initializeDatabase, application = createApp(database),
  port = Number(process.env.PORT || process.env.port || 8080), host = '0.0.0.0',
}: StartOptions = {}): Promise<Server> {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT deve ser um número inteiro entre 0 e 65535.');
  await initialize(database);
  await getTemplate();
  return new Promise((resolve, reject) => {
    const server = application.listen(port, host);
    server.once('error', reject);
    server.once('listening', () => resolve(server));
  });
}
export async function run(application?: Express, cleanup?: () => Promise<unknown>) {
  try {
    const app = application ?? createApp(pool);
    const server = await startServer({ application: app });
    console.log(`Banco inicializado. Doce Luna em http://localhost:${(server.address() as { port: number }).port}`);
    let stopping = false;
    const stop = async () => {
      if (stopping) return;
      stopping = true;
      app.locals.draining = true;
      const forced = setTimeout(() => server.closeAllConnections(), 10000);
      forced.unref();
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeIdleConnections(); });
      clearTimeout(forced);
      await cleanup?.();
      await pool.end();
    };
    process.once('SIGTERM', () => { void stop().catch(() => { process.exitCode = 1; }); });
    process.once('SIGINT', () => { void stop().catch(() => { process.exitCode = 1; }); });
    return server;
  } catch (error) {
    const failure = error as NodeJS.ErrnoException;
    console.error('Não foi possível inicializar a aplicação:', failure.message);
    if (failure.code === 'EACCES' || failure.code === 'EADDRINUSE') console.error('Configure uma porta livre em PORT no arquivo .env.');
    await cleanup?.();
    await pool.end();
    process.exitCode = 1;
  }
}
