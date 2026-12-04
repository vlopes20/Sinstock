import { validateEnvironment } from './production.config';
import { databaseConfig } from '../prisma/mysql.config';

describe('production configuration', () => {
  const valid = {
    NODE_ENV: 'production',
    JWT_SECRET: 'aZ8-qL9_mF2-xG5_yT6-wR7_pE3-nU4_sD1-kJ0_vB9-hC8-plus-7K',
    DATABASE_URL: 'mysql://app:dummy@127.0.0.1:3306/disposable',
    FRONTEND_URL: 'https://inventory.example.test/frontend/',
    CORS_ORIGIN: 'https://inventory.example.test',
    TRUST_PROXY: 'loopback',
    SMTP_ENABLED: 'true',
    SMTP_HOST: 'smtp.example.test',
    SMTP_USER: 'test',
    SMTP_PASS: 'dummy',
    SMTP_FROM: 'test@example.test',
    SMTP_PORT: '587',
    SMTP_SECURE: 'false',
  };
  it('accepts the local proxy topology without connecting to SMTP', () => {
    expect(validateEnvironment(valid)).toBe(valid);
  });
  it('accepts Northflank none without relaxing production security validation', () => {
    const none = {
      ...valid,
      DEPLOYMENT_TOPOLOGY: 'northflank',
      TRUST_PROXY: 'none',
    };
    expect(validateEnvironment(none)).toBe(none);
    for (const change of [
      { JWT_SECRET: 'a'.repeat(64) },
      { CORS_ORIGIN: '*' },
      { FRONTEND_URL: 'http://forged.example.test/frontend/' },
      { SMTP_ENABLED: 'false' },
      { SMTP_PASS: '' },
      { DATABASE_URL: 'mysql://app:dummy@db.example.test/disposable' },
    ])
      expect(() => validateEnvironment({ ...none, ...change })).toThrow();
  });
  it.each([
    { JWT_SECRET: 'substitua_por_um_segredo_aleatorio_longo' },
    { JWT_SECRET: 'a'.repeat(64) },
    { DATABASE_URL: 'postgres://app:dummy@localhost/db' },
    { FRONTEND_URL: 'http://inventory.example.test/frontend/' },
    { FRONTEND_URL: 'https://inventory.example.test/' },
    { FRONTEND_URL: 'invalid' },
    { CORS_ORIGIN: '*' },
    { CORS_ORIGIN: 'https://other.example.test' },
    { TRUST_PROXY: 'true' },
    { SMTP_ENABLED: 'false' },
    { SMTP_PASS: '' },
    { PORT: 'NaN' },
    { THROTTLE_LIMIT: '0' },
  ])('refuses unsafe settings %j', (change) => {
    expect(() => validateEnvironment({ ...valid, ...change })).toThrow();
  });
  it('preserves local development', () => {
    expect(validateEnvironment({ NODE_ENV: 'development' })).toBeDefined();
  });
  it('refuses remote MySQL without explicit TLS and URL bypass parameters', () => {
    expect(() =>
      databaseConfig({ DATABASE_URL: 'mysql://app:dummy@db.example.test/db' }),
    ).toThrow('DATABASE_TLS');
    expect(() =>
      databaseConfig({ DATABASE_URL: valid.DATABASE_URL + '?ssl=false' }),
    ).toThrow();
    expect(databaseConfig({ DATABASE_URL: valid.DATABASE_URL }).host).toBe(
      '127.0.0.1',
    );
  });
});
