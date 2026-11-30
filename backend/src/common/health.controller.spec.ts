import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import { PrismaService } from '../prisma/prisma.service';

it('reports readiness without leaking database failures', async () => {
  const query = jest.fn().mockResolvedValue([1]);
  const health = new HealthController({
    $queryRaw: query,
  } as unknown as PrismaService);
  expect(health.live()).toEqual({ status: 'ok' });
  expect(await health.ready()).toEqual({ status: 'ok' });
  query.mockRejectedValue(new Error('private connection string'));
  await expect(health.ready()).rejects.toThrow(ServiceUnavailableException);
  await expect(health.ready()).rejects.toThrow('Indisponível');
});
