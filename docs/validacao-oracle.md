# Preparação Oracle — evidências de 30/11/2026

Atualização posterior: o impedimento de lint registrado nesta etapa foi
corrigido. Veja a [validação de lint](lint-validacao.md): zero erros e avisos,
com nova execução de build, testes e integrações. Os resultados abaixo
preservam o histórico da preparação anterior.

Branch local: `chore/oracle-always-free`, criada de `develop` em `ea563d4`.
A referência local main era `15ae1a9`. A árvore estava limpa antes do trabalho.
Não foi localizado AGENTS.md no projeto ou nos diretórios ancestrais consultados.
Não houve fetch/push, merge, deploy, criação de recursos ou mudança do banco
existente. A revisão usa o checkout local disponível; não afirma sincronização
com commits remotos posteriores. `.env` e credenciais locais foram preservados.

## Alterações e finalidade

- Lockfile reconstruído e dependências atualizadas dentro das faixas declaradas;
  Prisma/cliente/adaptador fixados em 7.10.1 e patch Effect 3.22.5 isolado no CLI.
- Node 24.21.0 LTS/npm 11.19.0 registrados; instalação reproduzível com npm ci.
- Fluxo build:release gera Prisma e compila front/API. start:prod executa apenas
  dist/main.js, inclusive quando chamado por caminho absoluto de outra pasta.
- Produção valida JWT, banco, origem HTTPS/caminho do frontend, CORS, portas,
  limites, topologia de proxy e SMTP. Swagger desabilitado em produção.
- API de produção vinculada ao loopback; trust proxy usa somente dois endereços
  exatos de loopback, sem confiança global. Saúde não expõe dados internos.
- Hooks de encerramento fecham Prisma/SMTP e completam fontes SSE.
- Bootstrap CLI preserva o modo local e adiciona produção explícita com JSON
  privado temporário, transação, trava MySQL e recusa sem alterações se já houver
  administrador. Não cria rota pública nem redefine senha.
- Conexões administrativas e de runtime exigem CA/DNS para MySQL remoto;
  mysql2 verifica também identidade. Recuperação RSA limitada a loopback.
- Configuração systemd/Caddy/MySQL e timer Linux de backup cifrado fora da VM;
  uma única instância, logs com retenção e rede sem portas internas públicas.
- Correção de ocultação de controles administrativos no frontend: atributo
  hidden além da classe, evitando que seletores CSS tornem os controles visíveis.
  O teste responsivo existente detectou e confirmou a correção.

Alvo escolhido: Oracle Linux 9 ARM64, MySQL 8.4 LTS, Node 24.21.0, Caddy 2 e
systemd. Essa combinação evita pressupor suporte oficial MySQL ARM64 em Ubuntu;
a matriz oficial e os limites gratuitos atuais estão citados no
[guia de implantação, atualização e restauração](oracle-cloud.md).

## Comandos e resultados finais

Ambiente executado: Windows x64, PowerShell, Node v24.21.0, npm 11.19.0,
MySQL Server 8.4 local e navegador disponível na máquina. `npm.cmd` é a forma
Windows dos mesmos comandos `npm` documentados para Linux.

| Comando | Resultado |
| --- | --- |
| git status --short / branch / log | árvore inicialmente limpa; branch própria baseada em develop |
| npm.cmd ci --no-fund --fetch-retries=0 | PASSOU após correção; instalação final limpa com 1.094 pacotes |
| npm.cmd ci --prefix frontend --no-fund | PASSOU; 79 pacotes |
| npm.cmd run db:generate | PASSOU; cliente Prisma 7.10.1 |
| npm.cmd run build:release | PASSOU; geração + 13 folhas CSS + API |
| npm.cmd run check:frontend | PASSOU; 13 folhas e 266 referências em 16 páginas |
| npm.cmd --prefix frontend run check:responsive | PASSOU; 239 estados, zero erros JS e zero falhas de layout |
| npm.cmd run typecheck | PASSOU |
| npm.cmd run build | PASSOU; dist/main.js |
| npm.cmd test -- --runInBand | PASSOU; 14 suítes, 110 testes |
| teste focado mail.service.spec.ts após ajuste do spy | PASSOU; 6 testes |
| npm.cmd run check:architecture | PASSOU; 5 testes |
| npm.cmd run test:auth | PASSOU; 6 testes, persistência/SMTP isolados |
| npm.cmd run test:stock | PASSOU; 33 testes, MySQL e navegador reais com dados sintéticos |
| npm.cmd run test:deployment | PASSOU; banco novo, duas execuções migrate deploy, quatro triggers, bootstrap concorrente, login, artefato fora do cwd e restauração |
| npm.cmd run lint | FALHOU; 211 problemas: 205 erros e 6 avisos em arquivos existentes |
| eslint explícito nos fontes e testes TS desta alteração | PASSOU, inclusive MailService e seus testes |
| npm.cmd ls --depth=0 | PASSOU; sem incompatibilidade de peer reportada |
| npm.cmd audit --omit=dev --json | 2 ocorrências moderadas: exceljs e uuid; zero altas/críticas |
| npm.cmd audit --prefix frontend --omit=dev --json | zero ocorrências reportadas |
| git diff --check | PASSOU |

Os comandos npm de instalação/auditoria precisaram de acesso ao registro/cache
fora do sandbox. A primeira tentativa sem acesso ficou sem obter resposta útil;
a tentativa com acesso reproduziu o EUSAGE original. Após regenerar o lockfile,
as instalações limpas passaram. Não foram usados desvios de validação do lockfile.

Falhas intermediárias foram corrigidas e reexecutadas: lockfile incompleto;
autenticação caching_sha2_password após atualização de mysql2 (recuperação de
chave só em loopback); tipo PoolConfig oriundo de duas versões do driver
(configuração passou a retornar somente os campos efetivamente utilizados,
sem cast inseguro); e ocultação CSS de controles administrativos.
O lint completo já tinha falhas documentadas antes desta preparação e continua
falhando; nenhuma regra foi desabilitada e não foi aplicado fix global.
Os logs detalhados locais ficam em `.tmp/oracle-*.log`, ignorados pelo Git;
este relatório registra os resultados necessários sem depender desses arquivos.

## Fluxos exercitados

| Fluxo | Evidência |
| --- | --- |
| primeiro administrador | produção sem flag e senha fraca recusadas; concorrência cria exatamente um; repetição preserva hash; login do administrador criado |
| autenticação e permissões | credenciais, conta inativa, guards, operador/somente leitura, sessões, logout e autorização administrativa |
| produtos e filiais | CRUD HTTP e navegador, validação, código duplicado e isolamento entre filiais |
| entradas/saídas/vendas/reservas | custo médio, saldo, concorrência, idempotência e prevenção de venda sem disponibilidade |
| transferências e estornos | atomicidade, autoria, isolamento por filial, reversão e repetição concorrente |
| histórico | consulta e triggers impedindo edição/exclusão, além das constraints de saldo |
| relatórios | agregados e exportações PDF/XLSX/CSV, filtros e downloads no navegador |
| recuperação/2FA | tokens de uso único, expiração, revogação, TOTP/replay e códigos por email com mocks |
| rotinas | expiração/cancelamento concorrentes de reservas e varreduras de notificações idempotentes; horários preservados no código |
| SSE | dashboard recebe atualização real após movimentação; valida sessão; fonte completa no hook de encerramento |
| saúde e arquivos públicos | ready HTTP 200, frontend HTTP 200, Swagger e .env HTTP 404 em processo compilado de produção iniciado fora da raiz |
| backup/restauração | dump real de banco descartável com quatro triggers; SHA-256, importação em outro banco descartável e comparação de novo dump |

Somente bancos de teste com nomes aleatórios `sinstock_test_*` e
`sinstock_restore_*` foram criados/removidos. Não foram executados migrate reset,
db push, bootstrap ou restauração no banco existente. Não foi enviado email real.
A verificação de permissões Unix do arquivo de bootstrap é parte do ensaio Linux,
pois o teste atual roda no Windows. SIGTERM no Windows não comprova o ciclo POSIX.

## Não executado ou bloqueado pelo ambiente

| Verificação | Estado e motivo |
| --- | --- |
| Linux/ARM64, bcrypt e instalação nativa nesse alvo | NÃO EXECUTADO; máquina Windows x64. Pacote bcrypt contém prebuild linux-arm64, mas isso não comprova execução |
| systemd, firewalld, SELinux, timer e journald | BLOQUEADO PELO AMBIENTE; sem Linux/WSL instalado; arquivos e comandos fornecidos |
| Caddy validate, HTTPS/ACME, SSE através do proxy e limites por IP público | NÃO EXECUTADO; sem Caddy, domínio ou servidor. Testes SSE feitos diretamente no Nest |
| conexão remota MySQL com certificado válido/inválido | NÃO EXECUTADO em rede; configurações e recusas locais cobertas; alvo usa loopback |
| SMTP externo e entrega de recuperação/2FA na VM | NÃO EXECUTADO; exige provedor/egress e conta de teste explícita; testes automatizados usam mocks |
| restic init/upload/prune e download OCI | NÃO EXECUTADO; sem bucket/credenciais externos, por escopo. Restauração SQL local descartável PASSOU |
| reboot e retorno de release Linux | NÃO EXECUTADO; não houve VM ou deploy |
| importação dos dados existentes | NÃO EXECUTADO, conforme escopo; procedimento no guia |

## Dependências, pendências e parecer

Auditoria inicial de produção: 20 ocorrências (1 crítica, 12 altas, 7 moderadas).
Final: 2 moderadas, zero altas/críticas. Os 18 apontamentos retirados incluem
transitivos e pais afetados; não são 18 falhas independentes.
Persistem uuid/ExcelJS, sem caminho v3/v5/v6 com buffer externo identificado
no uso do sistema. Motivo, exposição e alternativas estão no
[relatório de dependências](dependencias-producao.md). A auditoria completa com
dev reporta 21 ocorrências moderadas; não foi feita atualização de major à força.

Pendências do usuário para uma implantação futura: acesso à tenancy/home region
Always Free com capacidade A1, hostname DNS e CIDR/chave SSH, conta/remetente SMTP,
credenciais próprias geradas fora do Git e destino privado de backup externo
com a senha de recuperação guardada fora da VM. Nada disso é necessário para
revisar as alterações locais. Um subdomínio gratuito depende de disponibilidade
e controle de DNS; não há domínio registrado nem certificado emitido nesta etapa.

**Parecer: preparado para revisão e ensaio de implantação; ainda bloqueado para
liberação pública em produção.** Os fluxos testáveis localmente passaram, mas o
lint global permanece falhando e a infraestrutura Linux ARM64/HTTPS/SMTP/backup
externo ainda precisa ser validada. Não há comprovação operacional para declarar
o servidor pronto para hospedar. O guia contém os passos de instalação, atualização,
retorno e restauração sem criar outra solução de hospedagem.

## Arquivos da alteração

- Dependências/execução: `package.json`, `package-lock.json`, `.nvmrc`,
  `.env.example`, `.gitattributes`.
- API: `backend/src/main.ts`, `app.module.ts`,
  `common/production.config.ts`, `common/health.controller.ts`,
  `common/services/stock-events.service.ts`, `mail/mail.service.ts`,
  `prisma/prisma.service.ts`, `prisma/mysql.config.ts`.
- Scripts: `backend/scripts/bootstrap-admin.cjs`, `mysql-config.cjs`,
  `mysql-backup.cjs`, `check-stock-integrity.cjs`.
- Testes: `backend/test/deployment.integration.cjs`, `stock.integration.cjs`,
  `backend/src/common/production.config.spec.ts`, `health.controller.spec.ts`,
  `common/services/stock-events.service.spec.ts`, `mail/mail.service.spec.ts`.
- Frontend: `frontend/js/auth/session.js`; build recompôs os assets públicos
  existentes, sem alteração de conteúdo visual distribuído.
- Operação: `deploy/Caddyfile`, `mysql.cnf`, `journald.conf`, `app.env.example`,
  `backup.env.example`, `backup-linux.sh`, `systemd/sinstock.service`,
  `systemd/sinstock-backup.service`, `systemd/sinstock-backup.timer`.
- Documentação: `README.md`, `docs/arquitetura.md`, `manual-acesso-local.md`,
  `oracle-cloud.md`, `dependencias-producao.md`, `validacao-oracle.md`.
