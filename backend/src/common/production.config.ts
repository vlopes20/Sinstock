import { getSmtpConfig } from '../mail/smtp.config';
import { deploymentConfig } from './deployment.config';
import { databaseConfig } from '../prisma/mysql.config';

export function validateEnvironment(env: Record<string, unknown>) {
  const value = (key: string) => {
    const raw = env[key];
    return typeof raw === 'string' ? raw : '';
  };
  for (const [key, fallback, max] of [
    ['PORT', 3000, 65535],
    ['THROTTLE_TTL', 60000, 86400000],
    ['THROTTLE_LIMIT', 100, 1000000],
  ] as const) {
    const n = Number(env[key] ?? fallback);
    if (!Number.isInteger(n) || n < 1 || n > max)
      throw new Error(`${key} inválido.`);
  }
  deploymentConfig(env as NodeJS.ProcessEnv);
  if (value('NODE_ENV') !== 'production') return env;
  const secret = value('JWT_SECRET');
  if (
    secret.length < 48 ||
    new Set(secret).size < 16 ||
    /substitua|example|secret|changeme|sua.senha|teste/i.test(secret)
  )
    throw new Error(
      'JWT_SECRET exige segredo aleatório de pelo menos 48 caracteres.',
    );
  let database: URL;
  try {
    database = new URL(value('DATABASE_URL'));
  } catch {
    throw new Error('DATABASE_URL MySQL obrigatória.');
  }
  if (
    database.protocol !== 'mysql:' ||
    !database.username ||
    database.pathname.length < 2
  )
    throw new Error('DATABASE_URL MySQL inválida.');
  databaseConfig(env as NodeJS.ProcessEnv);
  let frontend: URL;
  try {
    frontend = new URL(value('FRONTEND_URL'));
  } catch {
    throw new Error('FRONTEND_URL inválida.');
  }
  if (
    frontend.protocol !== 'https:' ||
    frontend.username ||
    frontend.password ||
    frontend.pathname !== '/frontend/' ||
    frontend.search ||
    frontend.hash
  )
    throw new Error('FRONTEND_URL exige HTTPS e caminho /frontend/.');
  const origins = value('CORS_ORIGIN')
    .split(',')
    .map((s) => s.trim());
  if (
    !origins.length ||
    origins.some((origin) => {
      try {
        return (
          new URL(origin).origin !== origin || !origin.startsWith('https://')
        );
      } catch {
        return true;
      }
    }) ||
    !origins.includes(frontend.origin)
  )
    throw new Error(
      'CORS_ORIGIN exige origens HTTPS explícitas incluindo o frontend.',
    );
  if (value('SMTP_ENABLED') !== 'true')
    throw new Error(
      'Produção exige SMTP_ENABLED=true para recuperação e 2FA por email.',
    );
  getSmtpConfig(env as NodeJS.ProcessEnv);
  return env;
}
