const assert = require('node:assert/strict');
const { test } = require('node:test');
const initializeDatabase = require('../database/initialize');
const createTestDatabase = require('./helpers/pglite');

test('creates the initial schema and preserves data across subsequent starts', async (context) => {
    const state = await createTestDatabase(context);
    await initializeDatabase(state.pool);
    const tables = await state.database.query(`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename
    `);
    assert.deepEqual(tables.rows.map((row) => row.tablename), [
        'cardapios', 'produtos', 'schema_migrations', 'secoes_cardapio',
    ]);

    await state.database.query(`
        INSERT INTO produtos (nome, preco_centavos, peso_gramas)
        VALUES ('Bolo de cenoura', 2000, 100)
    `);
    await initializeDatabase(state.pool);
    const products = await state.database.query('SELECT nome, preco_centavos FROM produtos');
    assert.deepEqual(products.rows, [{ nome: 'Bolo de cenoura', preco_centavos: 2000 }]);
    const migrations = await state.database.query('SELECT versao FROM schema_migrations');
    assert.deepEqual(migrations.rows, [{ versao: '001_initial_schema.sql' }]);
    assert.equal(state.releases, 2);
    assert.match(state.queries[1], /pg_advisory_xact_lock/);
});

test('enforces positive values and allows equal names in the product catalog', async (context) => {
    const { database, pool } = await createTestDatabase(context);
    await initializeDatabase(pool);
    await assert.rejects(
        database.query("INSERT INTO produtos (nome, preco_centavos, peso_gramas) VALUES ('Bolo', -1, 100)"),
        { code: '23514' },
    );
    await assert.rejects(
        database.query("INSERT INTO produtos (nome, preco_centavos, peso_gramas) VALUES ('Bolo', 1000, 0)"),
        { code: '23514' },
    );
    await database.query(`
        INSERT INTO produtos (nome, preco_centavos, peso_gramas)
        VALUES ('Bolo', 1000, 100), ('Bolo', 2000, 100)
    `);
    assert.equal((await database.query('SELECT * FROM produtos')).rows.length, 2);
});

test('enforces section relationships, order and JSON structure', async (context) => {
    const { database, pool } = await createTestDatabase(context);
    await initializeDatabase(pool);
    const { rows: [configuration] } = await database.query(
        "INSERT INTO cardapios (label, modo) VALUES ('Cookies', 'secoes') RETURNING id",
    );
    await assert.rejects(
        database.query("INSERT INTO cardapios (label, configuracao) VALUES ('Inválido', '[]')"),
        { code: '23514' },
    );
    await assert.rejects(
        database.query("INSERT INTO secoes_cardapio (cardapio_id, titulo, ordem) VALUES (999, 'Sem recheio', 1)"),
        { code: '23503' },
    );
    await database.query(
        'INSERT INTO secoes_cardapio (cardapio_id, titulo, ordem) VALUES ($1, $2, 1)',
        [configuration.id, 'Sem recheio'],
    );
    await assert.rejects(
        database.query(
            'INSERT INTO secoes_cardapio (cardapio_id, titulo, ordem) VALUES ($1, $2, 1)',
            [configuration.id, 'Com recheio'],
        ),
        { code: '23505' },
    );
    await database.query('DELETE FROM cardapios WHERE id = $1', [configuration.id]);
    assert.equal((await database.query('SELECT * FROM secoes_cardapio')).rows.length, 0);
});

test('rolls back the whole schema if recording a migration fails', async (context) => {
    const failure = new Error('simulated migration failure');
    const state = await createTestDatabase(context, (sql) => {
        if (sql.includes('INSERT INTO public.schema_migrations')) throw failure;
    });
    await assert.rejects(initializeDatabase(state.pool), (error) => error === failure);
    const tables = await state.database.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
    assert.deepEqual(tables.rows, []);
    assert.equal(state.queries.at(-1), 'ROLLBACK');
    assert.equal(state.releases, 1);
});

test('refuses modified migrations without changing existing data', async (context) => {
    const { database, pool } = await createTestDatabase(context);
    await initializeDatabase(pool);
    await database.query("UPDATE schema_migrations SET checksum = 'changed'");
    await assert.rejects(initializeDatabase(pool), /foi alterada depois de aplicada/);
    assert.equal((await database.query('SELECT checksum FROM schema_migrations')).rows[0].checksum, 'changed');
});

test('fails on incompatible legacy columns and preserves the legacy table', async (context) => {
    const { database, pool } = await createTestDatabase(context);
    await database.exec(`
        CREATE TABLE produtos (id SERIAL PRIMARY KEY, nome TEXT, preco NUMERIC, peso INTEGER);
        INSERT INTO produtos (nome, preco, peso) VALUES ('Produto existente', 12, 100);
    `);
    await assert.rejects(initializeDatabase(pool), { code: '42703' });
    assert.equal((await database.query('SELECT nome FROM produtos')).rows[0].nome, 'Produto existente');
    assert.equal((await database.query("SELECT to_regclass('public.schema_migrations') AS table_name")).rows[0].table_name, null);
    assert.equal((await database.query("SELECT to_regclass('public.cardapios') AS table_name")).rows[0].table_name, null);
});

test('propagates connection failures before executing SQL', async () => {
    const failure = new Error('database unavailable');
    await assert.rejects(initializeDatabase({ connect: async () => { throw failure; } }), (error) => error === failure);
});
