import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Request } from 'express';
import { isRecord } from '../../common/object';
import { AuditoriaService } from '../auditoria.service';
import {
  AUDIT_METADATA_KEY,
  AuditMetadata,
} from '../decorators/audit.decorator';

@Injectable()
export class AuditEstoqueInterceptor implements NestInterceptor {
  constructor(
    private readonly auditoriaService: AuditoriaService,
    private readonly reflector: Reflector,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Observable<unknown> {
    // Captura os metadados do decorator @Audit()
    const metadata = this.reflector.get<AuditMetadata>(
      AUDIT_METADATA_KEY,
      context.getHandler(),
    );

    const req = context.switchToHttp().getRequest<
      Request<Record<string, string>, unknown, unknown> & {
        dadosAnteriores?: unknown;
      }
    >();
    const { method, body, params, ip, headers, user } = req;

    const resource =
      params?.id || (isRecord(body) ? body.id || body.produtoId : null);
    const recursoId =
      typeof resource === 'string' || typeof resource === 'number'
        ? resource
        : null;
    const actor = isRecord(user) ? user.id || user.sub : undefined;
    const usuarioId =
      typeof actor === 'string' || typeof actor === 'number'
        ? String(actor)
        : 'SISTEMA';
    const forwardedIp = headers['x-forwarded-for'];

    return next.handle().pipe(
      tap((respostaServidor) => {
        this.auditoriaService
          .registrarLog({
            usuarioId,
            acao: metadata?.acao || method,
            recurso: metadata?.recurso || 'ESTOQUE',
            recursoId: recursoId ? String(recursoId) : undefined,
            dadosAnteriores: req.dadosAnteriores || null,
            dadosNovos: respostaServidor || body,
            ip:
              ip ||
              (Array.isArray(forwardedIp)
                ? forwardedIp.join(', ')
                : forwardedIp),
            userAgent: headers['user-agent'],
          })
          .catch((err) => {
            console.error('Erro ao salvar log de auditoria:', err);
          });
      }),
    );
  }
}
