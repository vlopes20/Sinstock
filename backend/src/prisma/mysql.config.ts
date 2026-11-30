import { readFileSync } from 'node:fs';
import { isIP } from 'node:net';

export function databaseConfig(env: NodeJS.ProcessEnv = process.env) {
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL || '');
  } catch {
    throw new Error('DATABASE_URL MySQL inválida.');
  }
  if (
    url.protocol !== 'mysql:' ||
    !url.username ||
    url.pathname.length < 2 ||
    url.search
  )
    throw new Error(
      'Use DATABASE_URL MySQL sem parâmetros; TLS via DATABASE_SSL_CA.',
    );
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!local && !env.DATABASE_SSL_CA)
    throw new Error('MySQL remoto exige DATABASE_SSL_CA.');
  if (!local && isIP(url.hostname.replace(/^\[|\]$/g, '')))
    throw new Error(
      'MySQL remoto exige hostname DNS para verificar identidade TLS.',
    );
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    charset: 'utf8mb4',
    connectionLimit: 5,
    allowPublicKeyRetrieval: local,
    ...(env.DATABASE_SSL_CA
      ? {
          ssl: {
            ca: readFileSync(env.DATABASE_SSL_CA),
            rejectUnauthorized: true,
          },
        }
      : {}),
  };
}
