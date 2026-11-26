const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { test } = require('node:test');
const { Pool } = require('pg');
const { startServer } = require('../server');
const { cookieConfiguration } = require('../dist/shared/contracts');

function closeServer(server) {
    return new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
    });
}

test('real PostgreSQL: concurrent bootstrap, HTTP routes and restart preserve data', async () => {
    const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
    assert.ok(connectionString, 'Configure DATABASE_URL ou TEST_DATABASE_URL para executar a integração.');
    const testName = `cardapio_validation_${Date.now()}_${randomBytes(4).toString('hex')}`;
    assert.match(testName, /^cardapio_validation_[0-9]+_[a-f0-9]+$/);
    const admin = new Pool({ connectionString, connectionTimeoutMillis: 10000, max: 1 });
    const testUrl = new URL(connectionString);
    testUrl.pathname = `/${testName}`;
    const pools = [];
    const servers = [];
    let created = false;

    try {
        await admin.query(`CREATE DATABASE "${testName}"`);
        created = true;

        // Use independent pools to exercise the lock with two real connections.
        for (let index = 0; index < 2; index += 1) {
            pools.push(new Pool({ connectionString: testUrl.toString(), connectionTimeoutMillis: 10000, max: 2 }));
        }
        const starts = await Promise.allSettled(pools.map((database) => startServer({
            database, port: 0, host: '127.0.0.1',
        })));
        for (const result of starts) {
            if (result.status === 'fulfilled') servers.push(result.value);
        }
        for (const result of starts) {
            if (result.status === 'rejected') throw result.reason;
        }
        const url = `http://127.0.0.1:${servers[0].address().port}`;
        const initial = await fetch(`${url}/produtos`);
        assert.equal(initial.status, 200);
        assert.deepEqual(await initial.json(), []);
        assert.equal((await fetch(url)).status, 200);

        const tables = await pools[0].query(`
            SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
        `);
        assert.deepEqual(tables.rows.map((row) => row.tablename), [
            'cardapios', 'produtos', 'schema_migrations', 'secoes_cardapio',
        ]);
        assert.equal((await pools[0].query('SELECT * FROM schema_migrations')).rows.length, 1);

        const createdProduct = await fetch(`${url}/produtos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nome: 'Produto de integração', preco: '20,50', peso: 100 }),
            redirect: 'manual',
        });
        assert.equal(createdProduct.status, 302);
        const invalidProduct = await fetch(`${url}/produtos`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nome: 'Inválido', preco: '-1', peso: 100 }),
            redirect: 'manual',
        });
        assert.equal(invalidProduct.status, 400);

        const apiProduct = await fetch(`${url}/api/produtos`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ nome: 'Cookie recheado', descricao: 'Descrição preservada', preco_centavos: 2500, peso_gramas: 150 }),
        });
        assert.equal(apiProduct.status, 201);
        const secondProduct = await apiProduct.json();
        const edited = await fetch(`${url}/api/produtos/${secondProduct.id}`, {
            method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ preco_centavos: 2600 }),
        });
        assert.equal((await edited.json()).descricao, 'Descrição preservada');
        const firstProduct = (await pools[0].query('SELECT id FROM produtos ORDER BY id LIMIT 1')).rows[0];
        const configuration = await fetch(`${url}/api/configuracoes`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cookieConfiguration),
        });
        assert.equal(configuration.status, 201);
        const saved = await configuration.json();
        const generated = await fetch(`${url}/api/geracoes`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ produtoIds: [firstProduct.id, secondProduct.id], configuracao: cookieConfiguration }),
        });
        assert.equal(generated.status, 200);
        assert.equal(Buffer.from(await generated.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

        await closeServer(servers.pop());
        await closeServer(servers.pop());
        servers.push(await startServer({ database: pools[0], port: 0, host: '127.0.0.1' }));
        const restartedUrl = `http://127.0.0.1:${servers[0].address().port}/produtos`;
        const products = await (await fetch(restartedUrl)).json();
        assert.equal(products.length, 2);
        assert.equal(products[0].preco_centavos, 2050);
        assert.equal(products[0].peso_gramas, 100);
        const restored = await fetch(`http://127.0.0.1:${servers[0].address().port}/api/configuracoes/${saved.id}`);
        assert.equal(restored.status, 200);
        const restoredConfiguration = await restored.json();
        assert.equal(restoredConfiguration.secoes.length, 2);
        assert.equal(restoredConfiguration.secoes[0].titulo, 'Sem recheio');
        assert.equal((await pools[0].query('SELECT * FROM schema_migrations')).rows.length, 1);
    } finally {
        await Promise.all(servers.map(closeServer));
        await Promise.all(pools.map((pool) => pool.end()));
        try {
            if (created) await admin.query(`DROP DATABASE "${testName}"`);
        } finally {
            await admin.end();
        }
    }
});
