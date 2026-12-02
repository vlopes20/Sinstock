const { mysqlConfig } = require('./mysql-config.cjs');

function bootstrapConfig(env = process.env, argv = process.argv) {
  const connection = mysqlConfig(env.DATABASE_URL, env);
  const production = env.NODE_ENV === 'production';
  const local = ['localhost', '127.0.0.1', '::1'].includes(connection.host);
  if (production && !argv.includes('--production'))
    throw new Error('Produção exige confirmação --production.');
  if (!local) {
    if (
      !production ||
      env.DEPLOYMENT_TOPOLOGY !== 'northflank' ||
      env.BOOTSTRAP_DATABASE_HOST !== connection.host ||
      !connection.ssl ||
      env.DATABASE_TLS !== 'required' ||
      !argv.includes('--northflank-initial')
    ) {
      throw new Error(
        'Bootstrap remoto exige job inicial Northflank, hostname exato e TLS validado.',
      );
    }
  }
  return connection;
}

module.exports = { bootstrapConfig };
