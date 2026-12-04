const { test } = require('node:test');
const assert = require('node:assert/strict');
const { bootstrapConfig } = require('../scripts/bootstrap-policy.cjs');

const env = {
  NODE_ENV: 'production',
  DEPLOYMENT_TOPOLOGY: 'northflank',
  DATABASE_URL: 'mysql://bootstrap:synthetic@db.example.test/inventory',
  DATABASE_TLS: 'required',
  BOOTSTRAP_DATABASE_HOST: 'db.example.test',
};
const args = ['--production', '--northflank-initial'];

test('remote bootstrap requires all independent controls before connecting', () => {
  const connection = bootstrapConfig(env, args);
  assert.equal(connection.host, 'db.example.test');
  assert.equal(connection.ssl.rejectUnauthorized, true);
  assert.equal(connection.ssl.verifyIdentity, true);
  for (const change of [
    { NODE_ENV: 'development' },
    { DEPLOYMENT_TOPOLOGY: 'local' },
    { BOOTSTRAP_DATABASE_HOST: '' },
    { BOOTSTRAP_DATABASE_HOST: 'other.example.test' },
    { DATABASE_TLS: 'local' },
    { DATABASE_TLS: '' },
    { DATABASE_URL: env.DATABASE_URL + '?ssl=false' },
    { DATABASE_URL: 'mysql://bootstrap:synthetic@10.0.0.1/inventory' },
  ])
    assert.throws(() => bootstrapConfig({ ...env, ...change }, args));
  assert.throws(() => bootstrapConfig(env, ['--production']));
  assert.throws(() => bootstrapConfig(env, ['--northflank-initial']));
});

test('preserves the loopback-only local bootstrap and explicit production flag', () => {
  const local = { DATABASE_URL: 'mysql://user:synthetic@127.0.0.1/inventory' };
  assert.equal(bootstrapConfig(local, []).host, '127.0.0.1');
  assert.throws(() =>
    bootstrapConfig({ ...local, NODE_ENV: 'production' }, []),
  );
  assert.equal(
    bootstrapConfig({ ...local, NODE_ENV: 'production' }, ['--production'])
      .host,
    '127.0.0.1',
  );
});
