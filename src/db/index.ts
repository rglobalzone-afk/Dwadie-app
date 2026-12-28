import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const port = Number(process.env['SQL_PORT'] || 5432);
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      port: Number.isFinite(port) && port > 0 ? port : 5432,
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 10000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const code = err?.code || '';
      const msg = err?.message || 'Idle connection reset';
      if (
        code === 'ECONNRESET' ||
        code === 'EPIPE' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03' ||
        msg.includes('Connection terminated unexpectedly')
      ) {
        // Normal when Cloud SQL proxy / scale-to-zero closes an idle socket; pg discards and reconnects automatically.
        console.warn(`SQL pool recycled idle client (${code || 'CLOSED'}): ${msg}`);
        return;
      }
      console.warn(`SQL pool client error (${code || 'UNKNOWN'}): ${msg}`);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });
