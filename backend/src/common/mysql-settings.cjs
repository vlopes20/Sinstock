const { readFileSync } = require('node:fs');
const { isIP } = require('node:net');
const { isAbsolute } = require('node:path');

function settings(env = process.env) {
  let url;
  try {
    url = new URL(env.DATABASE_URL || '');
  } catch {
    throw new Error('DATABASE_URL MySQL inválida.');
  }
  // Reject, rather than silently ignore, driver-specific or weakening options.
  if (
    url.protocol !== 'mysql:' ||
    !url.username ||
    url.pathname.length < 2 ||
    url.search ||
    url.hash ||
    url.pathname.slice(1).includes('/')
  ) {
    throw new Error(
      'Use DATABASE_URL MySQL sem parâmetros; configure TLS separadamente.',
    );
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const local = ['localhost', '127.0.0.1', '::1'].includes(host);
  if (env.DATABASE_TLS && !['required', 'local'].includes(env.DATABASE_TLS))
    throw new Error('DATABASE_TLS deve ser required ou local.');
  const tls = env.DATABASE_TLS === 'required' || Boolean(env.DATABASE_SSL_CA);
  if (!local && !tls)
    throw new Error(
      'MySQL remoto exige DATABASE_TLS=required ou DATABASE_SSL_CA.',
    );
  if (tls && isIP(host))
    throw new Error('MySQL TLS exige hostname DNS para verificar identidade.');
  if (env.DATABASE_SSL_CA && !isAbsolute(env.DATABASE_SSL_CA))
    throw new Error('DATABASE_SSL_CA exige caminho absoluto.');
  const port = Number(url.port || 3306);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Host ou porta MySQL inválido.');
  return { url, host, local, tls };
}

function mysqlConfig(raw, env = process.env) {
  const { url, host, local, tls } = settings({
    ...env,
    DATABASE_URL: raw ?? env.DATABASE_URL,
  });
  return {
    host,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),
    charset: 'utf8mb4',
    allowPublicKeyRetrieval: local && !tls,
    ...(tls
      ? {
          ssl: {
            ...(env.DATABASE_SSL_CA
              ? { ca: readFileSync(env.DATABASE_SSL_CA) }
              : {}),
            rejectUnauthorized: true,
            verifyIdentity: true,
            minVersion: 'TLSv1.2',
          },
        }
      : {}),
  };
}

// Prisma migrate uses the schema engine, not the JavaScript adapter's options.
function prismaDatabaseUrl(env = process.env) {
  const { url, tls } = settings(env);
  if (tls) {
    const ca = env.DATABASE_SSL_CA || '/etc/ssl/certs/ca-certificates.crt';
    readFileSync(ca);
    url.searchParams.set('sslcert', ca);
    url.searchParams.set('sslaccept', 'strict');
  }
  return url.href;
}

module.exports = { mysqlConfig, prismaDatabaseUrl };
