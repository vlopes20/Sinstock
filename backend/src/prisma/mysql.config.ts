import { mysqlConfig } from '../common/mysql-settings.cjs';

export function databaseConfig(env: NodeJS.ProcessEnv = process.env) {
  const config = mysqlConfig(env.DATABASE_URL, env);
  return {
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.database,
    charset: 'utf8mb4',
    connectionLimit: 5,
    allowPublicKeyRetrieval: config.allowPublicKeyRetrieval,
    ...(typeof config.ssl === 'object' ? { ssl: config.ssl } : {}),
  };
}
