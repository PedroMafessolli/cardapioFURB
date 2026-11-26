import type { Pool } from 'pg';
import { createApp } from './app';
import { repository } from './repository';
import { cookieConfiguration, defaultConfiguration } from '../shared/contracts';
import { createPreviewStore } from './preview-store';

async function main() {
  // Explicit preview command only. Production never falls back to this store.
  const store = await createPreviewStore();
  const database = store.pool;
  const initialize: (pool: Pool) => Promise<void> = require('../../database/initialize');
  try {
    await initialize(database);
    const repo = repository(database);
    const names = ['Chocolate belga', 'Baunilha e gotas', 'Red velvet', 'Chocolate branco', 'Café com cacau', 'Aveia e mel', 'Doce de leite', 'Pistache', 'Brigadeiro', 'Creme de avelã'];
    for (const [index, nome] of names.entries()) {
      await repo.createProduct({ nome, descricao: 'Cookie artesanal com ingredientes selecionados.', preco_centavos: index < 6 ? 1200 : 1500, peso_gramas: index < 6 ? 100 : 150, ativo: true });
    }
    await repo.saveConfiguration(cookieConfiguration);
    await repo.saveConfiguration({ ...defaultConfiguration, label: 'Lista clássica' });
    const port = Number(process.env.PREVIEW_PORT || 8080);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PREVIEW_PORT inválida.');
    const app = createApp(database, { demo: true });
    const server = await new Promise<ReturnType<typeof app.listen>>((resolve, reject) => {
      const listener = app.listen(port, '127.0.0.1');
      listener.once('error', reject); listener.once('listening', () => resolve(listener));
    });
    console.log(`Demonstração Doce Luna: http://localhost:${(server.address() as { port: number }).port}`);
    console.log('Dados temporários em memória. Não utiliza Docker nem DATABASE_URL.');
    let stopping = false;
    async function stop() {
      if (stopping) return;
      stopping = true; app.locals.draining = true;
      await new Promise<void>(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
      await store.close();
    }
    process.once('SIGINT', () => { void stop(); });
    process.once('SIGTERM', () => { void stop(); });
  } catch (error) { await store.close(); throw error; }
}
void main().catch(error => { console.error('Não foi possível iniciar a demonstração:', error.message); process.exitCode = 1; });
