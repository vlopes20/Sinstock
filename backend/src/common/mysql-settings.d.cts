import type { ConnectionOptions } from 'mysql2';
import type { ConnectionOptions as TlsOptions } from 'node:tls';

export type MySqlSettings = Required<
  Pick<
    ConnectionOptions,
    | 'host'
    | 'port'
    | 'user'
    | 'password'
    | 'database'
    | 'charset'
    | 'allowPublicKeyRetrieval'
  >
> & {
  ssl?: Pick<TlsOptions, 'ca' | 'minVersion'> & {
    rejectUnauthorized: true;
    verifyIdentity: true;
  };
};

export function mysqlConfig(
  raw?: string,
  env?: NodeJS.ProcessEnv,
): MySqlSettings;
export function prismaDatabaseUrl(env?: NodeJS.ProcessEnv): string;
