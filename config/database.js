const { Pool } = require('pg');

const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 10000,
    statement_timeout: 5000,
    query_timeout: 7000,
    idleTimeoutMillis: 30000,
    max: 5,
});

pool.on('error', (error) => {
    console.error(JSON.stringify({ event: 'database_connection_error', code: error.code || 'CONNECTION' }));
});

module.exports = pool;
