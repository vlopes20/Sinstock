import * as express from 'express';
import * as request from 'supertest';
import {
  deploymentConfig,
  normalizeIp,
  northflankProxyMiddleware,
} from './deployment.config';
import { mysqlConfig, prismaDatabaseUrl } from './mysql-settings.cjs';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

describe('Northflank topology and client identity', () => {
  const env = {
    NODE_ENV: 'production',
    DEPLOYMENT_TOPOLOGY: 'northflank',
    TRUST_PROXY: 'northflank',
    TRUST_PROXY_IPS: '10.20.30.40',
  };
  it('keeps local production on loopback and opens only the explicit container topology', () => {
    expect(deploymentConfig({ NODE_ENV: 'production' }).host).toBe('127.0.0.1');
    expect(deploymentConfig(env).host).toBe('0.0.0.0');
    expect(deploymentConfig({ NODE_ENV: 'development' }).host).toBe('0.0.0.0');
  });
  it.each([
    { DEPLOYMENT_TOPOLOGY: 'unknown' },
    { NODE_ENV: 'development' },
    { NODE_ENV: '' },
    { TRUST_PROXY: 'true' },
    { TRUST_PROXY: '1' },
    { TRUST_PROXY_IPS: '' },
    { TRUST_PROXY_IPS: '10.0.0.0/8' },
    { TRUST_PROXY_IPS: '*' },
    { HOST: '127.0.0.1' },
  ])('refuses unverified/broad proxy settings %j', (change) => {
    expect(() => deploymentConfig({ ...env, ...change })).toThrow();
  });
  function server(trusted: string[]) {
    const { trustedIps: ips } = deploymentConfig({
      ...env,
      TRUST_PROXY_IPS: trusted.join(','),
    });
    const app = express();
    app.set('trust proxy', (ip: string) => ips.has(normalizeIp(ip)));
    app.use(northflankProxyMiddleware(ips));
    app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
    app.get('/health/ready', (_req, res) => res.json({ status: 'ok' }));
    app.get('/', (req, res) => res.json({ ip: req.ip, secure: req.secure }));
    return app;
  }
  it('uses the overwritten edge header, ignores client-supplied XFF entries', async () => {
    const app = server(['127.0.0.1']);
    const result = await request(app)
      .get('/')
      .set('X-Envoy-External-Address', '203.0.113.10')
      .set('X-Forwarded-For', '198.51.100.99, 10.0.0.1');
    expect(result.body).toEqual({ ip: '203.0.113.10', secure: true });
    expect(result.status).toBe(200);
    const other = await request(app)
      .get('/')
      .set('X-Envoy-External-Address', '203.0.113.11');
    expect(other.body).toEqual({ ip: '203.0.113.11', secure: true });
  });
  it('refuses untrusted sockets despite forged forwarded headers without exposing details', async () => {
    const result = await request(server(['10.20.30.40']))
      .get('/')
      .set('X-Envoy-External-Address', '203.0.113.10')
      .set('X-Forwarded-For', '203.0.113.11')
      .set('X-Forwarded-Proto', 'https')
      .set('X-Forwarded-Host', 'forged.example.test');
    expect(result.status).toBe(403);
    expect(result.body).toEqual({ message: 'Acesso negado.' });
  });
  it('also refuses untrusted application requests without forwarded headers', async () => {
    const result = await request(server(['10.20.30.40'])).get('/');
    expect(result.status).toBe(403);
    expect(result.body).toEqual({ message: 'Acesso negado.' });
  });
  it('rejects trusted peers with an absent external identity', async () => {
    const result = await request(server(['127.0.0.1'])).get('/');
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ message: 'Origem do ingresso inválida.' });
  });
  it('rejects duplicate external identity headers', async () => {
    const result = await request(server(['127.0.0.1']))
      .get('/')
      .set({
        'X-Envoy-External-Address': ['203.0.113.10', '203.0.113.11'],
      });
    expect(result.status).toBe(400);
    expect(result.body).toEqual({ message: 'Origem do ingresso inválida.' });
  });
  it('normalizes IPv4-mapped IPv6 peers and external identities', async () => {
    expect(normalizeIp('::ffff:127.0.0.1')).toBe('127.0.0.1');
    const result = await request(server(['::ffff:127.0.0.1']))
      .get('/')
      .set('X-Envoy-External-Address', '::ffff:203.0.113.10');
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ip: '203.0.113.10', secure: true });
  });
  it.each(['invalid', '203.0.113.10, 203.0.113.11', ''])(
    'rejects missing/ambiguous edge identity: %s',
    async (ip) => {
      const result = await request(server(['127.0.0.1']))
        .get('/')
        .set('X-Envoy-External-Address', ip);
      expect(result.status).toBe(400);
    },
  );
  it.each(['/health/live', '/health/ready'])(
    'allows %s from trusted and untrusted probes without external identity',
    async (path) => {
      for (const trusted of [['127.0.0.1'], ['10.20.30.40']]) {
        const result = await request(server(trusted)).get(path);
        expect(result.status).toBe(200);
        expect(result.body).toEqual({ status: 'ok' });
      }
    },
  );
});

describe('MySQL TLS: runtime and Prisma schema engine', () => {
  const remote = {
    DATABASE_URL:
      'mysql://user%40app:pass%3Aword@db.example.test:3306/inventory',
    DATABASE_TLS: 'required',
  };
  it('uses authenticated TLS with the system store and decodes credentials once', () => {
    const config = mysqlConfig(remote.DATABASE_URL, remote);
    expect(config.ssl).toEqual({
      rejectUnauthorized: true,
      verifyIdentity: true,
      minVersion: 'TLSv1.2',
    });
    expect(config.allowPublicKeyRetrieval).toBe(false);
    expect(config.user).toBe('user@app');
    expect(config.password).toBe('pass:word');
  });
  it('passes a supplied CA and strict validation separately to the migration engine', () => {
    const directory = mkdtempSync(join(tmpdir(), 'sinstock-ca-test-'));
    const file = join(directory, 'ca.pem');
    try {
      writeFileSync(file, 'synthetic-ca-for-config-test');
      const env = { ...remote, DATABASE_SSL_CA: file };
      expect(mysqlConfig(env.DATABASE_URL, env).ssl?.ca).toEqual(
        Buffer.from('synthetic-ca-for-config-test'),
      );
      const url = new URL(prismaDatabaseUrl(env));
      expect(url.searchParams.get('sslcert')).toBe(file);
      expect(url.searchParams.get('sslaccept')).toBe('strict');
    } finally {
      rmSync(directory, { recursive: true });
    }
  });
  it.each([
    { DATABASE_TLS: 'local' },
    { DATABASE_TLS: 'false' },
    { DATABASE_URL: remote.DATABASE_URL + '?sslaccept=accept_invalid_certs' },
    { DATABASE_URL: remote.DATABASE_URL + '?ssl=false' },
    { DATABASE_URL: remote.DATABASE_URL + '#ignored' },
    { DATABASE_URL: 'mysql://user:pass@10.0.0.1/inventory' },
    { DATABASE_SSL_CA: 'relative.pem' },
    { DATABASE_SSL_CA: join(tmpdir(), 'missing-sinstock-ca.pem') },
  ])('refuses unsafe TLS/URL settings %j', (change) => {
    expect(() => mysqlConfig(undefined, { ...remote, ...change })).toThrow();
  });
});
