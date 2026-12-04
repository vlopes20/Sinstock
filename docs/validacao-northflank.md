# Validação da preparação Northflank — 01/12/2026

Branch local `chore/northflank-sandbox`, criada do estado corrigido
`daf20befc70b5b52b415dea35cf720a8f5e15a16` de chore/oracle-always-free.
Árvore inicialmente limpa. Nenhum AGENTS.md foi encontrado no repositório ou
nos ancestrais aplicáveis. Não houve commit, push, merge, deploy, criação de
recursos, acesso ao sinstock-db, email real ou alteração do banco local existente.

## Ambiente e verificações executadas

Windows x64; Node 24.21.0, npm 11.19.0. MySQL **8.4.9** e OpenSSL locais
permitiram iniciar outra instância, em porta aleatória vinculada a 127.0.0.1,
datadir novo sob .tmp, senha/certificados sintéticos. A versão hospedada 8.4.11
e suas políticas não foram testadas. Docker/WSL Linux indisponíveis.

| Comando / verificação | Resultado real |
| --- | --- |
| npm.cmd ci --no-audit --no-fund | PASSOU, 1094 pacotes; avisos de depreciação e install scripts do npm, sem mudança de lockfile |
| npm.cmd ci --prefix frontend --no-audit --no-fund | PASSOU, 79 pacotes |
| npm.cmd run build:release | PASSOU: Prisma 7.10.1 gerado, 13 CSS compilados, Nest compilado; cache do Prisma exigiu execução fora do sandbox |
| npm.cmd run lint -- --max-warnings=0 | PASSOU, zero erros/avisos |
| npm.cmd run typecheck | PASSOU após geração do cliente |
| npm.cmd test -- --runInBand | PASSOU, 17 suítes / 157 testes |
| npm ci --prefix .tmp/northflank-prod-deps --omit=dev --omit=optional --ignore-scripts --no-audit --no-fund | PASSOU em pasta isolada, 433 pacotes; Prisma CLI, TypeScript e Nest CLI ausentes |
| Smoke das dependências de runtime com cliente gerado e dist copiados | PASSOU em Windows: bcrypt, PrismaService e AppModule carregam sem abrir banco; não substitui imagem Linux |
| npm.cmd run test:bootstrap-policy | PASSOU, 2 testes cobrindo confirmações, topologia, hostname, TLS e preservação do modo local |
| npm.cmd run check:architecture | PASSOU, 5 testes; inclui recurso CJS compilado e caminhos fora do cwd |
| npm.cmd run check:frontend | PASSOU, 13 CSS e 266 referências em 16 páginas |
| npm.cmd run test:auth | PASSOU, 6 testes, incluindo navegador; persistência/SMTP isolados |
| node --test backend/test/mysql-tls.integration.cjs (equivalente a npm run test:mysql-tls, com env sintético) | PASSOU, 1 teste: mysql2/mariadb com TLS real e CA válida, rejeição de CA errada, identidade do certificado e Prisma CLI SELECT 1 com CA válida/errada |
| node node_modules/prisma/build/index.js migrate deploy | PASSOU em banco novo descartável com TLS: 10 migrações |
| node --test --test-concurrency=1 backend/test/deployment.integration.cjs (mesmo comando de test:deployment) | PASSOU, 1 teste: migrate deploy duas vezes, 4 triggers, bootstrap/repetição/concorrência, login, execução compilada fora do cwd e dump/restauração |
| node backend/scripts/northflank-bootstrap.cjs | PASSOU em instância local descartável com TLS, topologia northflank e secrets sintéticos temporários; não valida rede privada do addon |
| node --test --test-concurrency=1 backend/test/stock.integration.cjs (mesmo comando de test:stock) | PASSOU na reexecução, 33 testes, MySQL real/TLS e navegador |
| npm.cmd audit --omit=dev --json | ALERTAS PENDENTES: 2 moderados, zero altos/críticos; saída 1 esperada pelos alertas |
| git diff --check | PASSOU; avisos Git sobre conversão LF/CRLF não são erros de whitespace |

Os testes de integração foram chamados com o mesmo executável/argumentos dos
scripts npm, por um orquestrador local ignorado em .tmp que injeta somente env
de teste. Isso evitou usar o DATABASE_URL configurado para o banco existente.
O MySQL descartável foi encerrado e seus dados/certificados removidos. Logs
locais ignorados .tmp/northflank-*.log não são entregáveis nem contêm senhas.

### Falhas intermediárias e correções

- Primeiro build bloqueado por EPERM no cache Prisma fora do workspace;
  repetido com acesso ao cache. Typecheck imediatamente após npm ci, antes de
  gerar o cliente, falhou por cliente ausente; repetido após build:release.
- Tipagem SSL comum aos dois drivers foi corrigida usando opções reais de
  mysql2/Node TLS; nenhum cast duplo, any ou regra desativada.
- Teste novo de peer local inicialmente esperava IPv4 mapeado em IPv6; este
  Windows retorna IPv4. O teste agora valida/normaliza IP sem aceitar endereço
  do cliente forjado. Lint de imports/valores de resposta corrigido.
- Estoque: primeira execução teve **31 aprovações e 2 falhas** ligadas à fixture
  de vencimento. Após 21h São Paulo, toISOString() já aponta o dia UTC seguinte,
  enquanto a regra existente usa o dia de negócio brasileiro. A fixture passou
  a usar America/Sao_Paulo; nenhuma regra de alerta foi alterada. Reexecução:
  **33 aprovações, zero falhas**, incluindo alertas e navegador/SSE.
- A primeira limpeza da instância descartável encontrou locks de arquivos
  Windows após término do launcher MySQL. Foi identificado somente o processo
  do datadir de teste e finalizado; limpeza refeita. A segunda execução usou
  mysqladmin shutdown e concluiu normalmente, sem tocar no serviço existente.
- Primeira auditoria bloqueada por rede/cache do sandbox; consulta repetida
  com acesso ao registro npm, sem atualizar pacotes.
- A checagem do runtime revelou que omit=dev, mesmo combinado com omit=peer,
  mantinha Prisma/TypeScript como dependências opcionais. O alvo de runtime usa
  omit=dev e omit=optional, testado em instalação separada; o build/admin usam
  instalação completa. Não foi usado esse filtro para contornar lockfile.

## Comportamentos cobertos

Configuração: loopback local preservado, bind 0.0.0.0 só pela topologia explícita,
IPs exatos de proxy, recusa de redes/saltos/true, headers falsos de sockets não
confiáveis ignorados, header de ingresso único e válido exigido de peers
confiáveis. Nenhuma confiança automática em toda a rede privada.

TLS: conexões reais com CA sintética válida nos dois drivers e Prisma CLI;
CA errada rejeitada. Hostname incorreto testado com checkServerIdentity no
certificado efetivamente apresentado pelo servidor. Não é prova dos SANs do
addon ou da trust store Linux. Regras recusam IP remoto TLS, URL com queries,
hash, CA relativa/ausente e modo TLS inadequado. Backup usa VERIFY_IDENTITY.

Integrações: autenticação/permissões, produtos/filiais, entradas/saídas/vendas,
reservas concorrentes/idempotentes, transferências/estornos, histórico imutável,
PDF/XLSX/CSV, recuperação/2FA por email simulados e TOTP, alertas, expiração de
reservas e SSE. Dump/restauração em outro banco descartável confirmou manifesto,
checksum e quatro triggers. Nenhum migrate reset/db push foi usado.

## Dependências

Lockfiles e versões preservados. Auditoria atual é igual à preparação Oracle:
ExcelJS 4.4.0 → uuid 8.3.2, duas ocorrências moderadas da mesma cadeia
[GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq).
O alerta afeta v3/v5/v6 com buffer externo; o caminho identificado no ExcelJS é
uuid.v4() sem buffer em cf-rule-ext-xform.js. Não foi identificado uso vulnerável
nesse caminho, sem tratar isso como prova de segurança integral. Mantida a
[avaliação e alternativa de correção](dependencias-producao.md): atualizar ExcelJS
quando compatível ou avaliar override restrito com testes específicos. Não
aplicado downgrade/major sugerido pelo audit, nem audit fix --force.

## Não executado e bloqueios reais

| Verificação | Estado / motivo / próximo passo |
| --- | --- |
| Docker build/runtime/admin, usuário não root, bcrypt Linux amd64 | NÃO EXECUTADO: Docker ausente. Executar comandos do guia para os dois targets |
| SIGTERM POSIX e permissões Unix | NÃO EXECUTADO: Windows não comprova comportamento Linux; testar imagem e docker stop --time 30 |
| Peers exclusivos do ingresso e rate limit atrás da borda | PENDENTE no Northflank: executar probe sem secrets da aplicação, confirmar estabilidade/exclusividade e teste de spoof/429 |
| MySQL 8.4.11 privado, CA pública efetiva/SAN e privilégios mínimos | PENDENTE no addon; não acessado; verificar por conta separada antes de deploy |
| Triggers com política binlog do addon | PENDENTE; MySQL descartável tinha log_bin_trust_function_creators habilitado explicitamente, sem alterar configuração hospedada |
| SMTP 465/587, provedor/remetente | PENDENTE: não há garantia pública localizada de liberação por porta; verificação de transporte e escolha do usuário, sem solicitar senhas |
| SSE real no proxy, conexões ociosas e Recreate | PENDENTE: teste local não comprova buffering/timeouts da plataforma |
| PDF/XLSX em 512 MB/0,2 vCPU e carga | NÃO EXECUTADO nesse limite; medir RSS/OOM no ensaio, sem upgrade automático |
| Backup nativo gratuito, retenção e cifragem externa restic | PENDENTE: conferir oferta do painel e destino próprio disponível; restauração SQL local passou, repositório restic externo não foi criado/testado |

## Arquivos e parecer

- Dockerfile/.dockerignore: alvos build/runtime/admin, usuário node, contexto
  sem secrets e recursos públicos selecionados; gitignore protege envs operacionais.
- main.ts, deployment.config.*, production.config.* e health.controller.ts:
  topologia/bind/proxy explícitos, testes e saúde sem limitação por cliente.
- mysql-settings.cjs/.d.cts, mysql.config.ts, scripts/mysql-config.cjs,
  mysql-backup.cjs, prisma.config.ts e nest-cli.json: configuração compartilhada,
  TLS dos clientes/CLI e cópia do módulo necessário ao artefato.
- bootstrap-policy.cjs, northflank-bootstrap.cjs, bootstrap-admin.cjs e testes:
  controles de acesso remoto, execução administrativa temporária e recusas.
- stock.integration.cjs: fixture de datas no fuso de negócio; architecture.test.cjs:
  presença/execução do helper compilado; package.json: comandos de teste focados.
- deploy/northflank/*, .env.example, README, docs/northflank.md,
  docs/oracle-cloud.md e este relatório: configuração e operação por topologia.

Diff local pronto para revisão. **Ainda bloqueado para ensaio público até validar
imagem Linux e confiança do ingresso**; demais pendências hospedadas precisam
ser cumpridas na sequência do guia. O banco sinstock-db permanece inalterado.

Revisão final: 31 arquivos novos/alterados; nenhum arquivo privado ou temporário
versionado, nenhum indicador de chave privada/token nos arquivos revisados e
nenhuma credencial real introduzida. Artefatos frontend recompilados tiveram
somente suas quebras de linha restauradas; não há diff de layout/JavaScript/CSS.
