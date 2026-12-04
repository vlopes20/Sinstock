import { isIP } from 'node:net';
import type { Express, RequestHandler } from 'express';
import type { NestExpressApplication } from '@nestjs/platform-express';

export function normalizeIp(ip: string): string {
  return ip.startsWith('::ffff:') && isIP(ip.slice(7)) === 4 ? ip.slice(7) : ip;
}

export function deploymentConfig(env: NodeJS.ProcessEnv = process.env) {
  const topology = env.DEPLOYMENT_TOPOLOGY || 'local';
  if (!['local', 'northflank'].includes(topology))
    throw new Error('DEPLOYMENT_TOPOLOGY deve ser local ou northflank.');
  const northflank = topology === 'northflank';
  if (northflank && env.NODE_ENV !== 'production')
    throw new Error('A topologia northflank exige NODE_ENV=production.');
  const host =
    northflank || env.NODE_ENV !== 'production' ? '0.0.0.0' : '127.0.0.1';
  if (env.HOST && env.HOST !== host)
    throw new Error('HOST incompatível com a topologia selecionada.');
  const trustedIps = (env.TRUST_PROXY_IPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (northflank) {
    if (env.TRUST_PROXY === 'none') {
      if (env.TRUST_PROXY_IPS?.trim())
        throw new Error(
          'TRUST_PROXY=none exige TRUST_PROXY_IPS ausente ou vazio.',
        );
    } else if (
      env.TRUST_PROXY !== 'northflank' ||
      !trustedIps.length ||
      trustedIps.some((ip) => !isIP(ip))
    )
      throw new Error(
        'Northflank exige TRUST_PROXY=none sem IPs ou TRUST_PROXY=northflank com IPs exatos verificados do ingresso.',
      );
  } else if (env.TRUST_PROXY && env.TRUST_PROXY !== 'loopback') {
    throw new Error('TRUST_PROXY permitido na topologia local: loopback.');
  } else if (trustedIps.length) {
    throw new Error('TRUST_PROXY_IPS é exclusivo da topologia northflank.');
  }
  return {
    topology,
    host,
    proxyMode: env.TRUST_PROXY,
    trustedIps: new Set(trustedIps.map(normalizeIp)),
  };
}

export function configureDeploymentProxy(
  app:
    Pick<Express, 'set' | 'use'> | Pick<NestExpressApplication, 'set' | 'use'>,
  deployment: ReturnType<typeof deploymentConfig>,
) {
  if (deployment.topology === 'northflank') {
    if (deployment.proxyMode === 'none') {
      app.set('trust proxy', false);
      const discardForwardedHeaders: RequestHandler = (req, _res, next) => {
        delete req.headers['x-forwarded-for'];
        delete req.headers['x-forwarded-proto'];
        delete req.headers['x-forwarded-host'];
        delete req.headers['x-envoy-external-address'];
        next();
      };
      app.use(discardForwardedHeaders);
    } else {
      app.set('trust proxy', (ip: string) =>
        deployment.trustedIps.has(normalizeIp(ip)),
      );
      app.use(northflankProxyMiddleware(deployment.trustedIps));
    }
  } else if (deployment.proxyMode === 'loopback') {
    app.set('trust proxy', ['127.0.0.1/32', '::1/128']);
  }
}

// Northflank's public ingress replaces this header. Internal requests do not
// have that guarantee, so the socket peer must be explicitly trusted first.
export function northflankProxyMiddleware(
  trustedIps: Set<string>,
): RequestHandler {
  return (req, res, next) => {
    const trusted = trustedIps.has(normalizeIp(req.socket.remoteAddress || ''));
    const external = req.headers['x-envoy-external-address'];
    delete req.headers['x-forwarded-for'];
    delete req.headers['x-forwarded-proto'];
    delete req.headers['x-forwarded-host'];
    // Platform health probes may share a peer with ingress but carry no
    // external-client header. These generic endpoints do not use client IP.
    if (req.path === '/health/live' || req.path === '/health/ready') {
      next();
      return;
    }
    if (!trusted) {
      res.status(403).json({ message: 'Acesso negado.' });
      return;
    }
    if (typeof external !== 'string' || !isIP(external)) {
      res.status(400).json({ message: 'Origem do ingresso inválida.' });
      return;
    }
    req.headers['x-forwarded-for'] = normalizeIp(external);
    req.headers['x-forwarded-proto'] = 'https';
    next();
  };
}
