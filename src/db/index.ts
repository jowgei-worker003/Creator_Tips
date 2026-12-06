import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const connectionString = (process.env.DATABASE_URL || '').trim();
    const disableSsl =
      connectionString.includes('sslmode=disable') || process.env.SQL_SSL === 'false';
    const enableSsl =
      !disableSsl && (Boolean(connectionString) || process.env.SQL_SSL === 'true');

    global._postgresPool = connectionString
      ? new Pool({
          connectionString,
          ssl: enableSsl ? { rejectUnauthorized: false } : undefined,
          max: process.env.VERCEL ? 5 : 10,
          connectionTimeoutMillis: 15000,
        })
      : new Pool({
          host: process.env.SQL_HOST,
          user: process.env.SQL_USER,
          password: process.env.SQL_PASSWORD,
          database: process.env.SQL_DB_NAME,
          ssl: enableSsl ? { rejectUnauthorized: false } : undefined,
          max: process.env.VERCEL ? 5 : 10,
          connectionTimeoutMillis: 15000,
        });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
