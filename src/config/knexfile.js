'use strict';
const path   = require('path');
const dotenv = require('dotenv');
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

module.exports = {
  development: {
    client: 'mysql2',
    connection: { host: process.env.DB_HOST || 'localhost', port: parseInt(process.env.DB_PORT, 10) || 3306, user: process.env.DB_USER || 'root', password: process.env.DB_PASSWORD || '', database: process.env.DB_NAME || 'ai_assistant', charset: 'utf8mb4' },
    pool: { min: 2, max: 10 },
    migrations: { directory: path.resolve(__dirname, '../migrations'), tableName: 'knex_migrations' },
    seeds:      { directory: path.resolve(__dirname, '../seeds') },
  },
  production: {
    client: 'mysql2',
    connection: {
      host: process.env.DB_HOST,
      port: parseInt(process.env.DB_PORT, 10) || 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
      database: process.env.DB_NAME,
      charset: 'utf8mb4',
      ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2', rejectUnauthorized: true } : undefined,
    },
    pool: { min: 2, max: 20 },
    migrations: { directory: path.resolve(__dirname, '../migrations'), tableName: 'knex_migrations' },
    seeds:      { directory: path.resolve(__dirname, '../seeds') },
  },
};
