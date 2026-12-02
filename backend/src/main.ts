import './common/environment';
import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { NestExpressApplication } from '@nestjs/platform-express';
import { mountFrontend } from './common/frontend.setup';
import { PrismaExceptionFilter } from './common/filters/prisma-exception.filter';
import {
  deploymentConfig,
  normalizeIp,
  northflankProxyMiddleware,
} from './common/deployment.config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const configService = app.get(ConfigService);
  const production = configService.get<string>('NODE_ENV') === 'production';
  const deployment = deploymentConfig();
  app.enableShutdownHooks();
  app.disable('x-powered-by');
  if (deployment.topology === 'northflank') {
    app.set('trust proxy', (ip: string) =>
      deployment.trustedIps.has(normalizeIp(ip)),
    );
    app.use(northflankProxyMiddleware(deployment.trustedIps));
  } else if (configService.get<string>('TRUST_PROXY') === 'loopback') {
    app.set('trust proxy', ['127.0.0.1/32', '::1/128']);
  }

  const rawOrigins = configService.get<string>('CORS_ORIGIN', '*');

  const allowedOrigins =
    rawOrigins === '*'
      ? true
      : rawOrigins.includes(',')
        ? rawOrigins.split(',').map((origin) => origin.trim())
        : rawOrigins;

  app.enableCors({
    origin: allowedOrigins,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS',
    credentials: true,
  });

  // Serve only public assets, never node_modules, source styles or tooling.
  mountFrontend(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  app.useGlobalFilters(new PrismaExceptionFilter());

  const config = new DocumentBuilder()
    .setTitle('Sinstock API')
    .setDescription(
      'API REST para Gestão de Estoque, Filiais e Autenticação com 2FA',
    )
    .setVersion('1.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Insira seu token JWT obtido no login',
        in: 'header',
      },
      'JWT-auth',
    )
    .build();

  if (!production) {
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api', app, document);
  }

  const port = configService.get<number>('PORT', 3000);
  await app.listen(port, deployment.host);

  console.log(`🚀 Aplicação rodando em: http://localhost:${port}`);
  if (!production)
    console.log(
      `📖 Documentação Swagger disponível em: http://localhost:${port}/api`,
    );
}
bootstrap().catch(() => {
  console.error(
    'Falha ao iniciar SINSTOCK. Verifique configuração e acesso aos serviços.',
  );
  process.exitCode = 1;
});
