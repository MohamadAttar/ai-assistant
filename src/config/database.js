'use strict';
const knex   = require('knex');
const config = require('./env');

const connection = {
  host: config.db.host, port: config.db.port,
  user: config.db.user, password: config.db.password,
  database: config.db.name, charset: 'utf8mb4', decimalNumbers: true,
};
if (config.db.ssl) connection.ssl = { minVersion: 'TLSv1.2', rejectUnauthorized: true };

const db = knex({
  client: 'mysql2',
  connection,
  pool: { min: 2, max: 10 },
  useNullAsDefault: true,
});

async function testConnection() {
  try {
    await db.raw('SELECT 1');
    return true;
  } catch (err) {
    const detail = err.sqlMessage || err.message || err.code || String(err);
    throw new Error(`Database connection failed: ${detail}`);
  }
}

async function closeConnection() { await db.destroy(); }

module.exports = db;
module.exports.testConnection  = testConnection;
module.exports.closeConnection = closeConnection;
