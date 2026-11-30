import { Prisma } from '@prisma/client';
import { serializeJson } from './json';

it('keeps JSON serialization of audit Dates, Decimals, nulls and optional fields', () => {
  expect(
    serializeJson({
      date: new Date('2030-01-01T00:00:00Z'),
      quantity: new Prisma.Decimal('0.123'),
      optional: undefined,
      values: [null, true, 42, 'text'],
    }),
  ).toEqual({
    date: '2030-01-01T00:00:00.000Z',
    quantity: '0.123',
    values: [null, true, 42, 'text'],
  });
});

it('propagates unserializable audit data instead of hiding the failure', () => {
  expect(() => serializeJson({ id: BigInt(1) })).toThrow(TypeError);
});
