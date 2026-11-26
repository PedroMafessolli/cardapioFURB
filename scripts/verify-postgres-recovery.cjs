const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { Pool } = require('pg');
const initialize = require('../database/initialize');
const { startServer } = require('../server');
const { repository } = require('../dist/server/repository');
const { cookieConfiguration } = require('../dist/shared/contracts');

const docker = (...arguments_) => execFileSync('docker', ['compose', 'exec', '-T', 'db', ...arguments_], {
    encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'],
});
const compose = (...arguments_) => execFileSync('docker', ['compose', ...arguments_], {
    encoding: 'utf8', timeout: 90000, stdio: ['ignore', 'pipe', 'pipe'],
});
const closeServer = (server) => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
});

async function main() {
    const url = new URL(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Este teste é exclusivo para o Compose local.');
    const mapping = compose('port', 'db', '5432').trim();
    assert.equal(mapping, `127.0.0.1:${url.port || '5432'}`, 'A URL precisa apontar para o PostgreSQL do Compose.');
    const source = `cardapio_recovery_${Date.now()}_${randomBytes(3).toString('hex')}`;
    const restored = `${source}_restored`;
    const created = new Set();
    const checkedName = (name) => {
        assert.ok([source, restored].includes(name));
        assert.match(name, /^cardapio_recovery_\d+_[a-f0-9]+(?:_restored)?$/);
        assert.ok(name.length < 63);
        return `"${name}"`;
    };
    const archive = `/tmp/${source}.dump`;
    const user = decodeURIComponent(url.username);
    const pools = [];
    let interruptions = 0;
    const makePool = (database) => {
        const target = new URL(url); target.pathname = `/${database}`;
        const pool = new Pool({ connectionString: target.toString(), connectionTimeoutMillis: 3000, query_timeout: 5000, max: 2 });
        pool.on('error', () => { interruptions += 1; });
        pools.push(pool);
        return pool;
    };
    const admin = makePool(url.pathname.slice(1));
    let server, stopped = false, archiveCreated = false;
    try {
        for (const name of [source, restored]) {
            await admin.query(`CREATE DATABASE ${checkedName(name)}`);
            created.add(name);
        }
        const originalPool = makePool(source), restoredPool = makePool(restored);
        await initialize(originalPool);
        const repo = repository(originalPool);
        await repo.createProduct({ nome: 'Cookie clássico', descricao: 'Descrição preservada no backup.', preco_centavos: 1200, peso_gramas: 100, ativo: true });
        await repo.createProduct({ nome: 'Cookie recheado', descricao: 'Receita artesanal.', preco_centavos: 1500, peso_gramas: 150, ativo: true });
        await repo.saveConfiguration(cookieConfiguration);
        const snapshot = async (pool) => ({
            products: (await pool.query('SELECT * FROM produtos ORDER BY id')).rows,
            configurations: await repository(pool).configurations(),
            migrations: (await pool.query('SELECT * FROM schema_migrations ORDER BY versao')).rows,
        });
        const expected = await snapshot(originalPool);
        docker('pg_dump', '-U', user, '-d', source, '--format=custom', `--file=${archive}`);
        archiveCreated = true;
        docker('pg_restore', '-U', user, '-d', restored, '--no-owner', '--no-privileges', '--exit-on-error', archive);
        assert.deepEqual(await snapshot(restoredPool), expected);
        const next = await repository(restoredPool).createProduct({ nome: 'Após restauração', descricao: '', preco_centavos: 1800, peso_gramas: 150, ativo: true });
        assert.ok(next.id > Math.max(...expected.products.map(product => product.id)), 'A sequência de IDs deve ser preservada.');
        console.log(JSON.stringify({ check: 'backup_restore', products: expected.products.length, configurations: expected.configurations.length, sections: expected.configurations[0].secoes.length, sequencePreserved: true }));

        server = await startServer({ database: originalPool, port: 0, host: '127.0.0.1' });
        const endpoint = `http://127.0.0.1:${server.address().port}`;
        assert.equal((await fetch(`${endpoint}/health/ready`)).status, 200);
        compose('stop', 'db'); stopped = true;
        assert.equal((await fetch(`${endpoint}/health/ready`)).status, 503);
        assert.equal((await fetch(`${endpoint}/health/live`)).status, 200);
        compose('start', '--wait', '--wait-timeout', '60', 'db'); stopped = false;
        assert.equal((await fetch(`${endpoint}/health/ready`)).status, 200);
        assert.deepEqual(await snapshot(originalPool), expected);
        console.log(JSON.stringify({ check: 'database_restart', unavailableStatus: 503, processStatus: 200, recoveredStatus: 200, dataPreserved: true, handledConnectionInterruptions: interruptions }));
    } finally {
        if (stopped) { compose('start', '--wait', '--wait-timeout', '60', 'db'); stopped = false; }
        if (server) await closeServer(server);
        for (const pool of pools.filter(pool => pool !== admin)) await pool.end();
        try {
            if (archiveCreated) docker('rm', '--', archive);
            for (const name of [...created].reverse()) await admin.query(`DROP DATABASE ${checkedName(name)}`);
            console.log(JSON.stringify({ check: 'cleanup', temporaryDatabasesRemoved: created.size }));
        } finally { await admin.end(); }
    }
}

main().catch((error) => {
    console.error(JSON.stringify({ check: 'recovery_failed', code: error.code, message: error.message }));
    process.exitCode = 1;
});
