import { beforeAll, afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './app';
import { cookieConfiguration, defaultConfiguration } from '../shared/contracts';
import type { Pool } from 'pg';

const initialize: (pool: unknown) => Promise<void> = require('../../database/initialize');
let database: PGlite, server: Server, url: string;
const pool = {
  async query(sql: string, parameters?: unknown[]) {
    if (parameters) return database.query(sql, parameters);
    return (await database.exec(sql)).at(-1);
  },
  async connect() { return { query: pool.query, release() {} }; },
} as unknown as Pool;
beforeAll(async () => {
  database = new PGlite(); await database.waitReady; await initialize(pool);
  server = createApp(pool, { rateLimits: false }).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterAll(async () => {
  if (server) { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  if (database) await database.close();
});
beforeEach(async () => { await database.exec('DELETE FROM cardapios; DELETE FROM produtos;'); });
const request = (path: string, body?: unknown, method = 'POST') => fetch(`${url}${path}`, {
  method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function createProduct(name = 'Bolo de cenoura', peso = 100, preco = 1200) {
  const response = await request('/api/produtos', { nome: name, descricao: 'Receita artesanal', preco_centavos: preco, peso_gramas: peso });
  expect(response.status).toBe(201); return response.json();
}
describe('catálogo público', () => {
  it('cadastra, busca, edita e desativa sem autenticação', async () => {
    const product = await createProduct();
    const search = await fetch(`${url}/api/produtos?q=cenoura`);
    expect((await search.json())).toHaveLength(1);
    const updated = await request(`/api/produtos/${product.id}`, { preco_centavos: 2050 }, 'PATCH');
    const edited = await updated.json();
    expect(edited.preco_centavos).toBe(2050);
    expect(edited.descricao).toBe('Receita artesanal');
    await request(`/api/produtos/${product.id}`, { ativo: false }, 'PATCH');
    const stillInactive = await (await request(`/api/produtos/${product.id}`, { preco_centavos: 2200 }, 'PATCH')).json();
    expect(stillInactive.ativo).toBe(false);
    expect(stillInactive.descricao).toBe('Receita artesanal');
    expect(await (await fetch(`${url}/api/produtos?inativos=false`)).json()).toEqual([]);
  });
  it('rejeita entradas inválidas e trata JSON malformado', async () => {
    expect((await request('/api/produtos', { nome: '', preco_centavos: -1, peso_gramas: 0 })).status).toBe(422);
    const invalid = await fetch(`${url}/api/produtos`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe('INVALID_JSON');
  });
  it('limita requisições grandes e preserva texto como dado', async () => {
    const huge = await request('/api/produtos', { nome: 'A'.repeat(70000) });
    expect(huge.status).toBe(413);
    const name = "<script>alert('x')</script>'; DROP TABLE produtos; --";
    const product = await createProduct(name);
    expect(product.nome).toBe(name);
    expect((await database.query('SELECT * FROM produtos')).rows).toHaveLength(1);
  });
});
describe('configurações reutilizáveis', () => {
  it('salva e atualiza regras sem persistir os produtos selecionados', async () => {
    const saved = await (await request('/api/configuracoes', cookieConfiguration)).json();
    expect(saved.id).toBeTypeOf('number');
    expect(saved.secoes).toHaveLength(2);
    const changed = structuredClone(cookieConfiguration); changed.label = 'Cookies especiais'; changed.secoes = changed.secoes.slice(0, 1);
    expect((await request(`/api/configuracoes/${saved.id}`, changed, 'PUT')).status).toBe(200);
    const loaded = await (await fetch(`${url}/api/configuracoes/${saved.id}`)).json();
    expect(loaded.label).toBe('Cookies especiais');
    expect(loaded.secoes).toHaveLength(1);
    expect(loaded.produtoIds).toBeUndefined();
    expect((await database.query('SELECT * FROM secoes_cardapio')).rows).toHaveLength(1);
  });
  it('desfaz toda a alteração quando uma seção falha na gravação', async () => {
    const saved = await (await request('/api/configuracoes', cookieConfiguration)).json();
    await database.exec(`CREATE FUNCTION fail_section() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.titulo = 'Falhar' THEN RAISE EXCEPTION 'test failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_section BEFORE INSERT ON secoes_cardapio FOR EACH ROW EXECUTE FUNCTION fail_section();`);
    try {
      const changed = structuredClone(cookieConfiguration); changed.label = 'Não deve salvar'; changed.secoes[0].titulo = 'Falhar';
      expect((await request(`/api/configuracoes/${saved.id}`, changed, 'PUT')).status).toBe(500);
      const loaded = await (await fetch(`${url}/api/configuracoes/${saved.id}`)).json();
      expect(loaded.label).toBe('Cookies'); expect(loaded.secoes).toHaveLength(2);
    } finally { await database.exec('DROP TRIGGER fail_section ON secoes_cardapio; DROP FUNCTION fail_section();'); }
  });
});
describe('geração e prontidão', () => {
  it('gera PDF e permite validar o espaço sem criar histórico', async () => {
    const a = await createProduct('Cenoura'), b = await createProduct('Banana');
    const body = { produtoIds: [b.id, a.id], configuracao: defaultConfiguration };
    const validation = await request('/api/geracoes/validar', body);
    expect(validation.status).toBe(200); expect((await validation.json()).itemCount).toBe(2);
    const response = await request('/api/geracoes', body);
    expect(response.status).toBe(200); expect(response.headers.get('content-type')).toContain('application/pdf');
    expect(Buffer.from(await response.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await database.query('SELECT * FROM cardapios')).rows).toHaveLength(0);
    expect(response.headers.get('content-security-policy')).toContain("object-src 'none'");
  });
  it('informa nomes repetidos e produtos inativos antes de gerar', async () => {
    const a = await createProduct('Cenoura'), b = await createProduct(' CENOURA ', 100, 2000);
    const duplicate = await request('/api/geracoes', { produtoIds: [a.id, b.id], configuracao: defaultConfiguration });
    expect(duplicate.status).toBe(422); expect((await duplicate.json()).error.code).toBe('DUPLICATE_NAME');
    await request(`/api/produtos/${a.id}`, { ativo: false }, 'PATCH');
    const inactive = await request('/api/geracoes', { produtoIds: [a.id], configuracao: defaultConfiguration });
    expect((await inactive.json()).error.code).toBe('UNAVAILABLE_PRODUCT');
  });
  it('verifica conectividade e sinaliza encerramento no health check', async () => {
    expect((await fetch(`${url}/health/ready`)).status).toBe(200);
    const failing = createApp({ query: async () => { throw new Error('offline'); } } as unknown as Pool);
    const local = failing.listen(0, '127.0.0.1');
    await new Promise<void>(resolve => local.once('listening', resolve));
    try {
      expect((await fetch(`http://127.0.0.1:${(local.address() as { port: number }).port}/health/ready`)).status).toBe(503);
      expect((await fetch(`http://127.0.0.1:${(local.address() as { port: number }).port}/health/live`)).status).toBe(200);
    } finally { local.closeAllConnections(); await new Promise<void>(resolve => local.close(() => resolve())); }
  });
  it('limita tentativas de geração por IP', async () => {
    const local = createApp(pool).listen(0, '127.0.0.1');
    await new Promise<void>(resolve => local.once('listening', resolve));
    const endpoint = `http://127.0.0.1:${(local.address() as { port: number }).port}/api/geracoes`;
    try {
      for (let index = 0; index < 15; index += 1) {
        expect((await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(422);
      }
      const blocked = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      expect(blocked.status).toBe(429);
      expect((await blocked.json()).error.code).toBe('RATE_LIMIT');
    } finally { local.closeAllConnections(); await new Promise<void>(resolve => local.close(() => resolve())); }
  });
});
