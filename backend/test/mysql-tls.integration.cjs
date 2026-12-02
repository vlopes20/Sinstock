const { test } = require('node:test');
const assert = require('node:assert/strict');
const { X509Certificate } = require('node:crypto');
const fs = require('node:fs');
const { checkServerIdentity } = require('node:tls');
const mysql = require('mysql2/promise');
const mariadb = require('mariadb');
const { mysqlConfig } = require('../scripts/mysql-config.cjs');
const { execFileSync } = require('node:child_process');
const { projectRoot } = require('../scripts/project-paths.cjs');

test('disposable MySQL: both drivers verify TLS, CA and hostname', async () => {
  const url = new URL(process.env.SINSTOCK_TLS_TEST_URL || '');
  assert.equal(
    url.hostname,
    'localhost',
    'TLS suite accepts only an explicit local test server',
  );
  assert.match(url.pathname, /^\/sinstock_test_tls_[a-f0-9]+$/);
  const env = {
    DATABASE_URL: url.href,
    DATABASE_TLS: 'required',
    DATABASE_SSL_CA: process.env.SINSTOCK_TLS_TEST_CA,
  };
  assert.ok(env.DATABASE_SSL_CA);
  assert.ok(process.env.SINSTOCK_TLS_TEST_BAD_CA);
  for (const driver of [mysql, mariadb]) {
    const config = mysqlConfig(env.DATABASE_URL, env);
    const connection = await driver.createConnection(config);
    try {
      const result = await connection.query(
        "SHOW SESSION STATUS LIKE 'Ssl_cipher'",
      );
      const row = driver === mysql ? result[0][0] : result[0];
      assert.ok(row.Value, 'TLS cipher is negotiated');
    } finally {
      await connection.end();
    }
    await assert.rejects(
      driver.createConnection(
        mysqlConfig(env.DATABASE_URL, {
          ...env,
          DATABASE_SSL_CA: process.env.SINSTOCK_TLS_TEST_BAD_CA,
        }),
      ),
    );
  }
  // The certificate really used above must not authenticate another hostname.
  const cert = new X509Certificate(
    fs.readFileSync(process.env.SINSTOCK_TLS_TEST_CERT),
  );
  assert.equal(
    checkServerIdentity('localhost', cert.toLegacyObject()),
    undefined,
  );
  assert.equal(
    checkServerIdentity('wrong.example.test', cert.toLegacyObject()).code,
    'ERR_TLS_CERT_ALTNAME_INVALID',
  );
  const runCli = (ca) =>
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'db', 'execute', '--stdin'],
      {
        cwd: projectRoot,
        env: { ...process.env, ...env, DATABASE_SSL_CA: ca },
        input: 'SELECT 1;',
        stdio: ['pipe', 'pipe', 'pipe'],
        timeout: 30000,
        windowsHide: true,
      },
    );
  runCli(env.DATABASE_SSL_CA);
  assert.throws(() => runCli(process.env.SINSTOCK_TLS_TEST_BAD_CA));
});
