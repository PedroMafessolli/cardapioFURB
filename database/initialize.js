const { createHash } = require('node:crypto');
const { readdir, readFile } = require('node:fs/promises');
const path = require('node:path');

const migrationsDirectory = path.join(__dirname, '..', 'migrations');
const migrationLock = [1128678992, 1];

async function initializeDatabase(pool) {
    const files = (await readdir(migrationsDirectory))
        .filter((file) => /^\d+_[a-z0-9_]+\.sql$/.test(file))
        .sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1, $2)', migrationLock);
        await client.query(`
            CREATE TABLE IF NOT EXISTS public.schema_migrations (
                versao TEXT PRIMARY KEY,
                checksum TEXT NOT NULL,
                aplicada_em TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
        `);

        const { rows } = await client.query('SELECT versao, checksum FROM public.schema_migrations');
        const applied = new Map(rows.map((row) => [row.versao, row.checksum]));

        for (const file of files) {
            const sql = (await readFile(path.join(migrationsDirectory, file), 'utf8'))
                .replace(/\r\n?/g, '\n');
            const checksum = createHash('sha256').update(sql).digest('hex');

            if (applied.has(file)) {
                if (applied.get(file) !== checksum) {
                    throw new Error(`A migration ${file} foi alterada depois de aplicada. Crie uma nova migration.`);
                }
                continue;
            }

            await client.query(sql);
            await client.query(
                'INSERT INTO public.schema_migrations (versao, checksum) VALUES ($1, $2)',
                [file, checksum],
            );
        }

        // Fail before serving requests if a legacy table has incompatible columns.
        await client.query(`
            SELECT id, nome, descricao, preco_centavos, peso_gramas, ativo, created_at, updated_at
            FROM public.produtos LIMIT 0
        `);
        await client.query(`
            SELECT id, label, modelo_base, modo, configuracao, created_at, updated_at
            FROM public.cardapios LIMIT 0
        `);
        await client.query(`
            SELECT id, cardapio_id, titulo, ordem, regras, campos_subtitulo, created_at, updated_at
            FROM public.secoes_cardapio LIMIT 0
        `);
        await client.query('COMMIT');
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch {
            // Preserve the initialization error if the connection was lost.
        }
        throw error;
    } finally {
        client.release();
    }
}

module.exports = initializeDatabase;
