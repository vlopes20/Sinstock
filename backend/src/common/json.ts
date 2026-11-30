import { Prisma } from '@prisma/client';
import { isRecord } from './object';

function isJson(value: unknown): value is Prisma.JsonValue {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value))
    return true;
  if (Array.isArray(value)) return value.every(isJson);
  return isRecord(value) && Object.values(value).every(isJson);
}

// Preserve the existing JSON round trip (Dates/Decimals, omitted undefined fields).
export function serializeJson(
  value: unknown,
): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const serialized: unknown = JSON.parse(JSON.stringify(value));
  if (!isJson(serialized)) throw new TypeError('Valor JSON inválido.');
  // A top-level JS null was stored as SQL NULL in these nullable audit fields.
  return serialized === null ? Prisma.DbNull : serialized;
}
