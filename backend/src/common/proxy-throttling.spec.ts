import { Controller, Get, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import * as request from 'supertest';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { TwoFactorService } from '../auth/two-factor.service';
import { PasswordRecoveryService } from '../auth/password-recovery.service';
import {
  configureDeploymentProxy,
  deploymentConfig,
} from './deployment.config';

// Configuration-backed auth services are mocked below; keep their ESM config
// dependency out of this CommonJS Jest fixture as in the session tests.
jest.mock('@nestjs/config', () => ({ ConfigService: class {} }));

@Controller('proxy-test')
class ProxyTestController {
  @Get()
  read() {
    return { status: 'ok' };
  }
}

describe('TRUST_PROXY=none with the real global/authentication throttler', () => {
  let app: NestExpressApplication;
  let base: string;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60000, limit: 2 }])],
      controllers: [ProxyTestController, AuthController],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        {
          provide: AuthService,
          useValue: {
            login: () => Promise.reject(new UnauthorizedException()),
          } satisfies Pick<AuthService, 'login'>,
        },
        { provide: TwoFactorService, useValue: {} },
        {
          provide: PasswordRecoveryService,
          useValue: {
            request: () =>
              Promise.resolve({
                message: 'Synthetic recovery, no email sent.',
              }),
          } satisfies Pick<PasswordRecoveryService, 'request'>,
        },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureDeploymentProxy(
      app,
      deploymentConfig({
        NODE_ENV: 'production',
        DEPLOYMENT_TOPOLOGY: 'northflank',
        TRUST_PROXY: 'none',
      }),
    );
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });
  afterAll(async () => {
    await app.close();
  });

  const headers = (index: number) => ({
    'X-Forwarded-For': `203.0.113.${index}`,
    'X-Forwarded-Proto': 'https',
    'X-Forwarded-Host': `forged-${index}.example.test`,
    'X-Envoy-External-Address': `198.51.100.${index}`,
  });

  it('enforces the global quota shared by the same socket despite rotating forwarded identities', async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      const result = await request(base)
        .get('/proxy-test')
        .set(headers(attempt));
      expect(result.status).toBe(attempt <= 2 ? 200 : 429);
    }
  });
  it('preserves the actual login quota of 10, independent of the global quota', async () => {
    for (let attempt = 1; attempt <= 11; attempt++) {
      const result = await request(base)
        .post('/auth/login')
        .set(headers(attempt))
        .send({ email: 'test@example.test', senha: 'synthetic' });
      expect(result.status).toBe(attempt <= 10 ? 401 : 429);
    }
  });
  it('preserves the actual recovery quota of 3 with a mocked email service', async () => {
    for (let attempt = 1; attempt <= 4; attempt++) {
      const result = await request(base)
        .post('/auth/forgot-password')
        .set(headers(attempt))
        .send({ email: 'test@example.test' });
      expect(result.status).toBe(attempt <= 3 ? 201 : 429);
    }
  });
});
