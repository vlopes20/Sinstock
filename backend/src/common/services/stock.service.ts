import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { StockRequestDto } from '../dto/stock-request.dto';
import { StockEventsService } from './stock-events.service';

export type StockKey = {
  produto_id: number;
  filial_id: number;
  lote_id?: number | null;
};

export function stockRequest(
  usuario_id: number,
  operacao: string,
  dto: StockRequestDto,
) {
  const { request_id, ...payload } = dto;
  if (!request_id) return undefined;
  const json = JSON.stringify(payload, (_key, value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return value;
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    );
  });
  return {
    usuario_id,
    operacao,
    request_id: request_id.toLowerCase(),
    hash: createHash('sha256').update(json).digest('hex'),
  };
}

type StockRequest = NonNullable<ReturnType<typeof stockRequest>>;

function decimalText(
  value: Prisma.logs_movimentacoesUncheckedCreateInput['quantidade'],
): string {
  if (value instanceof Prisma.Decimal) return value.toString();
  if (typeof value === 'object') return value.toFixed();
  return String(value);
}

@Injectable()
export class StockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: StockEventsService,
  ) {}

  async lowStock(filialId?: number) {
    return this.prisma.$queryRaw<
      {
        produto_id: number;
        produto_nome: string;
        filial_id: number;
        filial_nome: string;
        quantidade_atual: Prisma.Decimal;
        estoque_minimo: Prisma.Decimal;
      }[]
    >(Prisma.sql`
      SELECT p.id AS produto_id, p.nome AS produto_nome, f.id AS filial_id, f.nome AS filial_nome,
        COALESCE(SUM(s.quantidade - s.quantidade_reservada), 0) AS quantidade_atual,
        COALESCE(p.estoque_minimo, 0) AS estoque_minimo
      FROM produtos p CROSS JOIN filiais f
      LEFT JOIN saldos_estoque s ON s.produto_id = p.id AND s.filial_id = f.id
      WHERE p.ativo = true ${filialId ? Prisma.sql`AND f.id = ${filialId}` : Prisma.empty}
      GROUP BY p.id, p.nome, f.id, f.nome, p.estoque_minimo
      HAVING quantidade_atual <= estoque_minimo
      ORDER BY p.nome, f.id
    `);
  }

  // Every stock writer locks product rows in a stable order, including when a balance does not exist yet.
  async write<T>(
    ids: number[],
    work: (tx: Prisma.TransactionClient) => Promise<T>,
    request?: StockRequest,
  ): Promise<T> {
    const products = [...new Set(ids)].sort((a, b) => a - b);
    if (
      !products.length ||
      products.some((id) => !Number.isInteger(id) || id < 1)
    )
      throw new BadRequestException('Informe produtos válidos.');
    for (let attempt = 0; ; attempt++) {
      let result: { value: T; replayed: boolean };
      try {
        result = await this.prisma.$transaction(
          async (tx) => {
            const previous = request && (await this.claimRequest(tx, request));
            if (previous?.resposta != null)
              return { value: previous.resposta as T, replayed: true };

            const rows = await tx.$queryRaw<{ id: number }[]>(
              Prisma.sql`SELECT id FROM produtos WHERE id IN (${Prisma.join(products)}) ORDER BY id FOR UPDATE`,
            );
            if (rows.length !== products.length)
              throw new NotFoundException('Um dos produtos não existe.');
            const value = await work(tx);
            if (previous) {
              await tx.requisicaoEstoque.update({
                where: {
                  usuario_id_operacao_request_id: {
                    usuario_id: previous.usuario_id,
                    operacao: previous.operacao,
                    request_id: previous.request_id,
                  },
                },
                data: {
                  resposta: JSON.parse(
                    JSON.stringify(value),
                  ) as Prisma.InputJsonValue,
                },
              });
            }
            return { value, replayed: false };
          },
          {
            isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
            maxWait: 10000,
            timeout: 20000,
          },
        );
      } catch (error: unknown) {
        const conflict =
          error !== null &&
          typeof error === 'object' &&
          'code' in error &&
          error.code === 'P2034';
        if (!conflict || attempt >= 2) throw error;
        continue;
      }
      // Publication occurs after commit and must never trigger transaction retry.
      if (!result.replayed)
        this.events.emit({
          tipo: 'ESTOQUE_ATUALIZADO',
          produtoIds: products,
          timestamp: new Date().toISOString(),
        });
      return result.value;
    }
  }

  private async claimRequest(
    tx: Prisma.TransactionClient,
    { usuario_id, operacao, request_id, hash }: StockRequest,
  ) {
    // The unique key serializes concurrent requests, even for different products.
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO requisicoes_estoque (usuario_id, operacao, request_id, hash)
      VALUES (${usuario_id}, ${operacao}, ${request_id}, ${hash})
      ON DUPLICATE KEY UPDATE hash = hash
    `);
    const request = await tx.requisicaoEstoque.findUniqueOrThrow({
      where: {
        usuario_id_operacao_request_id: { usuario_id, operacao, request_id },
      },
    });
    if (request.hash !== hash)
      throw new ConflictException(
        'Esta solicitação já foi usada com outros dados. Confira o histórico antes de registrar outra operação.',
      );
    return request;
  }

  async balance(tx: Prisma.TransactionClient, key: StockKey) {
    if (key.lote_id) {
      const lote = await tx.lotes.findUnique({ where: { id: key.lote_id } });
      if (!lote || lote.produto_id !== key.produto_id)
        throw new BadRequestException('O lote não pertence ao produto.');
    }
    const rows = await tx.saldos_estoque.findMany({
      where: { ...key, lote_id: key.lote_id ?? null },
      take: 2,
    });
    if (rows.length > 1)
      throw new BadRequestException(
        'Saldos duplicados para produto, filial e lote. Solicite uma revisao de integridade.',
      );
    return rows[0] ?? null;
  }

  async change(
    tx: Prisma.TransactionClient,
    key: StockKey,
    delta: Prisma.Decimal.Value,
    reservedDelta: Prisma.Decimal.Value = 0,
  ) {
    const quantityDelta = new Prisma.Decimal(delta);
    const reservationDelta = new Prisma.Decimal(reservedDelta);
    if (!quantityDelta.isFinite() || !reservationDelta.isFinite())
      throw new BadRequestException(
        'Quantidade e reserva devem ser valores finitos.',
      );
    const current = await this.balance(tx, key);
    const before = new Prisma.Decimal(current?.quantidade ?? 0);
    const reservedBefore = new Prisma.Decimal(
      current?.quantidade_reservada ?? 0,
    );
    const after = before.plus(quantityDelta).toDecimalPlaces(3);
    const reserved = reservedBefore.plus(reservationDelta).toDecimalPlaces(3);
    if (
      !after.isFinite() ||
      !reserved.isFinite() ||
      after.isNegative() ||
      reserved.isNegative() ||
      after.lessThan(reserved)
    )
      throw new BadRequestException(
        `Saldo disponível insuficiente para o produto ${key.produto_id}. Disponível: ${before.minus(reservedBefore).toString()}.`,
      );
    const values = {
      quantidade: after,
      quantidade_reservada: reserved,
      atualizado_em: new Date(),
    };
    const row = current
      ? await tx.saldos_estoque.update({
          where: { id: current.id },
          data: values,
        })
      : await tx.saldos_estoque.create({
          data: { ...key, lote_id: key.lote_id ?? null, ...values },
        });
    return { row, before, after };
  }

  async log(
    tx: Prisma.TransactionClient,
    data: Prisma.logs_movimentacoesUncheckedCreateInput,
  ) {
    const row = await tx.logs_movimentacoes.create({ data });
    await tx.logAuditoriaEstoque.create({
      data: {
        usuarioId: String(data.usuario_id),
        acao: String(data.tipo_movimentacao),
        recurso: 'ESTOQUE',
        recursoId: String(row.id),
        dadosNovos: {
          produto_id: data.produto_id,
          filial_id: data.filial_id,
          lote_id: data.lote_id ?? null,
          quantidade: decimalText(data.quantidade),
          saldo_anterior: decimalText(data.saldo_anterior),
          saldo_atual: decimalText(data.saldo_atual),
          referencia: data.referencia ?? null,
        },
      },
    });
    return { ...row, id: row.id.toString() };
  }

  // Weighted purchase cost of active receipts. Sales do not rewrite purchase history.
  async recalculateCost(tx: Prisma.TransactionClient, productId: number) {
    const items = await tx.itens_entrada.findMany({
      where: {
        produto_id: productId,
        notas_fiscais_entrada: { status: 'RECEBIDA' },
      },
    });
    const quantity = items.reduce(
      (sum, item) => sum.plus(item.quantidade),
      new Prisma.Decimal(0),
    );
    const value = items.reduce(
      (sum, item) => sum.plus(item.quantidade.times(item.custo_unitario)),
      new Prisma.Decimal(0),
    );
    const cost = quantity.isZero()
      ? new Prisma.Decimal(0)
      : value.dividedBy(quantity).toDecimalPlaces(2);
    await tx.produtos.update({
      where: { id: productId },
      data: { custo_medio: cost, atualizado_em: new Date() },
    });
    return cost;
  }
}
