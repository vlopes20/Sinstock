const { readFileSync } = require('node:fs');
const { isIP } = require('node:net');

function mysqlConfig(raw = process.env.DATABASE_URL) {
  const url = new URL(raw);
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
  const caPath = process.env.DATABASE_SSL_CA;
  if (!local && !caPath) throw new Error('MySQL remoto exige DATABASE_SSL_CA.');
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
    // Only the loopback MySQL server is trusted for local RSA key retrieval.
    allowPublicKeyRetrieval: local,
    ...(caPath
      ? {
          ssl: {
            ca: readFileSync(caPath),
            rejectUnauthorized: true,
            verifyIdentity: true,
          },
        }
      : {}),
  };
}
module.exports = { mysqlConfig };
