const assert = require('node:assert/strict');
const { test } = require('node:test');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const createApp = require('../app');
const { startServer } = require('../server');
const initializeDatabase = require('../database/initialize');
const createTestDatabase = require('./helpers/pglite');

function closeServer(server) {
    return new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
    });
}

test('waits for schema initialization before opening the HTTP listener', async (context) => {
    const { pool } = await createTestDatabase(context);
    const application = createApp(pool);
    let listening = false;
    const originalListen = application.listen.bind(application);
    application.listen = (...args) => {
        listening = true;
        return originalListen(...args);
    };
    let unlock;
    const gate = new Promise((resolve) => { unlock = resolve; });
    const pending = startServer({
        database: pool,
        application,
        port: 0,
        host: '127.0.0.1',
        initialize: async (database) => {
            await gate;
            await initializeDatabase(database);
        },
    });
    await Promise.resolve();
    assert.equal(listening, false);
    unlock();
    const server = await pending;
    try {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/`);
        assert.equal(response.status, 200);
        assert.match(await response.text(), /Doce Luna/);
    } finally {
        await closeServer(server);
    }
});

test('never opens the listener when initialization fails', async () => {
    let listened = false;
    const failure = new Error('initialization failed');
    await assert.rejects(startServer({
        database: {},
        application: { listen() { listened = true; } },
        initialize: async () => { throw failure; },
        port: 0,
    }), (error) => error === failure);
    assert.equal(listened, false);
});

test('product routes use the bootstrapped schema and accept the original form fields', async (context) => {
    const { pool } = await createTestDatabase(context);
    const server = await startServer({ database: pool, port: 0, host: '127.0.0.1' });
    const url = `http://127.0.0.1:${server.address().port}/produtos`;
    const post = (body) => fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'manual',
    });

    try {
        const created = await post({ nome: 'Bolo de cenoura', preco: '20,50', peso: 100 });
        assert.equal(created.status, 302);
        assert.equal(created.headers.get('location'), '/produtos');
        const currentFields = await post({ nome: 'Bolo de cenoura', preco_centavos: 1000, peso_gramas: 150 });
        assert.equal(currentFields.status, 302);
        const invalid = await post({ nome: 'Bolo', preco: '-10', peso: 100 });
        assert.equal(invalid.status, 400);
        const tooManyDecimals = await post({ nome: 'Bolo', preco: '12.345', peso: 100 });
        assert.equal(tooManyDecimals.status, 400);
        const missing = await post({});
        assert.equal(missing.status, 400);

        const response = await fetch(url);
        assert.equal(response.status, 200);
        const products = await response.json();
        assert.equal(products.length, 2);
        assert.equal(products[0].preco_centavos, 2050);
        assert.equal(products[0].peso_gramas, 100);
        assert.equal(products[0].descricao, '');
        assert.equal(products[1].preco_centavos, 1000);
    } finally {
        await closeServer(server);
    }
});

test('the executable exits unsuccessfully when PostgreSQL is unavailable', () => {
    const result = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], {
        encoding: 'utf8',
        timeout: 15000,
        env: {
            ...process.env,
            DATABASE_URL: 'postgresql://test:test@127.0.0.1:1/unavailable',
            PORT: '0',
        },
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /inicializar a aplica/);
    assert.doesNotMatch(result.stdout, /Escutando/);
});
