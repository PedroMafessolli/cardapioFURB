const { PGlite } = require('@electric-sql/pglite');

async function createTestDatabase(context, beforeQuery = () => {}) {
    const database = new PGlite();
    await database.waitReady;
    context.after(() => database.close());
    const queries = [];
    let releases = 0;

    const query = async (sql, parameters) => {
        queries.push(sql.trim());
        await beforeQuery(sql, parameters);
        if (parameters) return database.query(sql, parameters);
        const results = await database.exec(sql);
        return results.at(-1);
    };

    return {
        database,
        queries,
        get releases() { return releases; },
        pool: {
            query,
            async connect() {
                return { query, release() { releases += 1; } };
            },
        },
    };
}

module.exports = createTestDatabase;
