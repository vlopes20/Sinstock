# SINSTOCK — preparação para Northflank Sandbox

Revisão: 01/12/2026. **Preparação local, sem commit, push, deploy ou acesso ao
addon hospedado.** Esta é a topologia ativa planejada. O
[guia Oracle](oracle-cloud.md) continua disponível como alternativa anterior.
Não executar Caddy, systemd, restic/OCI ou MySQL dentro do container web.
Resultados executados: [validação local](validacao-northflank.md).

## Escopo, custo e requisitos

Usar Northflank Cloud, no mesmo projeto/região do **sinstock-db** existente
(EUA Central / Council Bluffs). Manter MySQL 8.4.11, TLS, rede privada e 6 GB;
os recursos informados pelo usuário são 0,2 vCPU / 512 MB. Não criar outro
addon, habilitar endereço público, BYOC, cartão, trial ou upgrade.

A [página de preços](https://northflank.com/pricing), consultada nesta data,
anuncia Sandbox sem cartão, até US$20/mês em recursos Cloud, 2 serviços,
2 jobs e 1 banco, sem suspensão por inatividade. Isso não significa capacidade
ilimitada, nem comprova retenção/armazenamento de backups gratuitos. Conferir
no painel o plano, as quotas e estimativa **zero** antes de salvar cada recurso;
se houver cobrança ou oferta apenas paga, parar essa configuração. Não
contratar outro plano para seguir este guia. A documentação pública e o painel
podem ter limites diferentes; os 6 GB existentes não são promessa para outro
addon. Não há validação de carga/SLA de produção neste ensaio.

Requisitos locais: Git, Node 24.21.0 LTS / npm 11.19.0 registrados no projeto,
Docker Linux para testar as imagens; MySQL 8.4 descartável para integrações.
Arquitetura escolhida: **linux/amd64**, compatível com os prebuilds bcrypt;
instalar dependências dentro da imagem, nunca copiar node_modules do Windows.
Para outro alvo, repetir build e testes nativos nesse alvo. O Northflank aceita
[imagens Linux amd64/arm64](https://northflank.com/docs/v1/application/build/import-container-images).

## Build, imagens e painel

O Dockerfile usa Node Debian slim, certificados do sistema, npm ci com os dois
lockfiles e `build:release` (Prisma, frontend, Nest). Não recebe secrets: a URL
fictícia usada para gerar o cliente não abre conexão. O `.dockerignore` permite
somente fontes/recursos necessários. Não enviar `.env`, diretórios .tmp,
arquivos de senha ou chaves no contexto. Não alterar dependências no painel.

Alvos: `runtime` (padrão, só aplicação e dependências de produção) e `admin`
(CLI Prisma e bootstrap; sem endpoint público por padrão). Ambos executam como
`node`, sem privilégios, e preservam os marcadores package.json/prisma.config.ts
para resolver caminhos fora do cwd. O build verifica carga do bcrypt e cliente
Prisma; isso não substitui executar a imagem. A tag Node fixa a versão, mas
base Debian/APT podem mudar: guardar os **digests das imagens construídas** para
reproduzir uma release/rollback, revisar atualizações de segurança da base.
Só o alvo runtime usa npm ci --omit=dev --omit=optional --ignore-scripts:
Prisma CLI/TypeScript são peers opcionais e não devem entrar nessa imagem.
O cliente gerado é copiado do build completo; bcrypt inclui seus prebuilds no
próprio pacote. A instalação mínima foi verificada separadamente em Windows;
dependências nativas Linux ainda exigem o ensaio da imagem.

Quando houver autorização futura para publicar:

1. No GitHub do painel, conectar somente o repositório `vlopes20/Sinstock`.
   Escolher `chore/northflank-sandbox` **após revisão e push autorizado**; nesta
   etapa a branch existe apenas localmente. Desabilitar deploy automático.
2. Criar/configurar o serviço web no projeto existente, fonte Git, contexto `.`,
   Dockerfile `Dockerfile`, target `runtime`; sem build arguments/build secrets.
   [Build por Dockerfile e seleção de alvo](https://northflank.com/docs/v1/application/build/build-with-a-dockerfile).
3. Selecionar somente compute que o painel marque gratuito; começar com
   512 MB se disponível, 1 instância, sem autoscaling. Não copiar plano pago
   sugerido pela plataforma. Sem volume no serviço; dados/anexos ficam no MySQL.
4. Estratégia **Recreate**, nunca rolling: a
   [estratégia padrão cria sobreposição](https://northflank.com/docs/v1/application/production-workloads/release-for-production).
   Duas instâncias duplicam cron e dividem eventos em memória. Aceitar a curta
   indisponibilidade em updates. Se Recreate não estiver disponível no Sandbox,
   parar o serviço antigo antes de iniciar a nova imagem.
5. Networking: uma porta **HTTP 3000**, pública por HTTPS da plataforma;
   endpoint `https://<subdomínio-gerado>.code.run`. Sem 3306 público, SSH, Caddy
   ou porta TCP extra. Nenhum domínio comprado é necessário. Não adicionar
   outro CDN/proxy antes de rever confiança e identificação de cliente.
6. Command/entrypoint web: usar o CMD original `node dist/main.js` (não npm
   build/start:dev). Encerramento SIGTERM é encaminhado diretamente ao Node.
   Reservar pelo menos 30s de término no painel, se configurável.
7. [Health checks](https://northflank.com/docs/v1/application/observe/configure-health-checks):
   HTTP interno porta 3000; startup `/health/live`, intervalo 5s, timeout 3s,
   até 24 falhas; liveness `/health/live`, 30s/3s/3 falhas; readiness
   `/health/ready`, 10s/3s/3 falhas, 1 sucesso. Sem cabeçalhos secretos.
   Rotas só retornam estado genérico, não sofrem throttling; ready consulta
   SELECT 1. Não reiniciar por queda do banco usando ready como liveness.
8. Configurar runtime variables/secret groups abaixo, restritos ao serviço;
   nenhuma variável SMTP/banco/JWT no build. A URL só será conhecida após a
   configuração do endpoint: preencher FRONTEND_URL e CORS antes de ativar API.

Logs vão para stdout/stderr e retenção da plataforma, sem arquivo persistente
local. Conferir acesso e retenção no painel; não habilitar log de corpos,
Authorization, SQL, URLs de banco ou dumps de env. Não gravar segredos em
capturas de tela de diagnóstico. Downloads e PDFs podem usar muita RAM externa
ao heap: NODE_OPTIONS=--max-old-space-size=320 em 512 MB é um ponto inicial,
**não garantia**. Medir RSS/OOM em relatórios PDF/XLSX reais de teste e concorrentes;
se exceder o gratuito, o cenário fica bloqueado, sem upgrade automático.

## Proxy: escolher explicitamente a política de identidade

O exemplo de runtime usa **TRUST_PROXY=none**, com NODE_ENV=production,
DEPLOYMENT_TOPOLOGY=northflank e bind 0.0.0.0 preservados. Esse modo não depende
de IPs fixos do ingresso. Não preencher TRUST_PROXY_IPS: uma lista preenchida
é recusada para evitar configuração ambígua. Não usar variável ausente como
sinônimo de none: a escolha precisa ser explícita.
Ao trocar do modo verificado, remover TRUST_PROXY_IPS também dos grupos de
secrets/variáveis vinculados no painel; comentar o exemplo não remove um valor
já injetado. Reiniciar a aplicação após a mudança de configuração.

O Express recebe `trust proxy=false`. Antes dos guards/interceptors, a aplicação
remove X-Forwarded-For, X-Forwarded-Proto, X-Forwarded-Host e
X-Envoy-External-Address; nenhum deles define identidade, autorização, auditoria
ou cotas. A identidade de rede vem do **socket remoto**. Não há bloqueio 403 por
peer desconhecido nesse modo, inclusive quando o ingresso muda de endereço.
JWT e permissões continuam obrigatórios nas rotas protegidas; isso não libera
acesso anônimo ao estoque. Saúde e demais validações de produção permanecem.

**Limitação aceita nesse modo:** clientes que chegam pelo mesmo peer do ingresso
compartilham as cotas de requisição. O guard global e os limites específicos de
autenticação permanecem ativos (por exemplo, login 10/minuto e recuperação
3/minuto); não há identificação por IP público individual. Alterar headers não
cria uma nova cota, mas tráfego legítimo de outros usuários pode consumir a cota
compartilhada. Mudança do peer pode mudar a chave de limitação. Validar esse
comportamento sob carga no Sandbox; não anunciar limitação por cliente público
nesse modo e não desativar o throttling para contorná-lo.

A busca dos usos de request encontrou req.ip no throttler e na auditoria
(cujo fallback XFF fica removido em none), sem uso de req.protocol, req.secure
ou req.hostname nas regras da aplicação. Com TLS terminado na borda, a conexão
HTTP interna pode indicar protocol=http/secure=false. Host continua sendo entrada
do cliente; não montar URLs públicas a partir dele. A recuperação de senha usa
somente **FRONTEND_URL**, validada como HTTPS com caminho /frontend/ na
inicialização. Manter a URL pública e CORS_ORIGIN explícitas, SMTP e TLS MySQL;
Swagger continua desabilitado em produção. Nenhum desses controles depende de
confiar nos headers de proxy.

### Alternativa: TRUST_PROXY=northflank com IPs verificados

O modo anterior continua disponível separadamente. Os requisitos de peers,
probe e bloqueio descritos a seguir aplicam-se **apenas** a essa opção. Não
executar o probe nem preencher uma lista para usar none.

A [documentação de rede](https://northflank.com/docs/v1/application/network/networking-on-northflank)
descreve TLS na borda, `X-Envoy-External-Address` substituído no ingresso público
e X-Forwarded-For preservado/acrescentado. Não dá lista estável de IPs do peer
do container; a identidade em tráfego privado não é garantida. Por isso não
foram configurados trust proxy=true, saltos fixos ou CIDR privado inteiro.

`TRUST_PROXY_IPS` aceita **IPs exatos** dos peers de ingresso verificados.
A API remove os headers encaminhados recebidos e, nas rotas da aplicação,
recusa com **403** qualquer socket fora dessa lista, sem expor IPs, headers ou
configuração. Isso inclui requisições internas às demais rotas: elas também
precisam passar pelo ingresso verificado. Somente `/health/live` e
`/health/ready` dispensam identidade do ingresso e permanecem acessíveis para
probes internos. Para peers confiáveis, header externo ausente, inválido ou
múltiplo retorna 400; quando único e válido, ele reconstrói XFF e o protocolo
HTTPS. Express req.ip e o Throttler existente usam a identidade resultante.
Não cadastrar o IP do navegador nesta lista. A topologia local mantém seu
comportamento anterior, sem aplicar esse middleware.

**Pendente no hospedado:** identificar e confirmar com Northflank a exclusividade
e estabilidade desses peers; observar um IP uma vez não comprova essa propriedade.
Se forem compartilhados com tráfego privado que injete o mesmo header, ou se
não houver garantia verificável, **não liberar uso da API**. Solicitar orientação
da plataforma para confiança restrita; não substituir por rede ampla.

Procedimento futuro de medição (sem carregar aplicação/segredos do banco):

1. No serviço ainda sem API, usar temporariamente target `admin`, command
   `node deploy/northflank/ingress-probe.cjs`, porta 3000 e só liveness
   `/health/live`. Injetar somente PORT e INGRESS_PROBE_TOKEN aleatório de 32+
   caracteres como segredo de runtime. O probe não é copiado para a imagem web.
2. De duas redes externas, chamar HTTPS `/ingress-probe` com Authorization Bearer
   pelo cliente HTTP local. Armazenar o header em configuração privada do
   cliente (0600/ACL), não em argumento CLI, URL ou histórico. A resposta só
   mostra `peer` e o IP `external`; nenhuma variável ou token é exibido.
3. Repetir enviando X-Forwarded-For e X-Envoy-External-Address forjados; external
   precisa continuar sendo o IP real de saída do cliente. Repetir após restart
   e consultar o suporte/documentação da região para garantir que os peers são
   exclusivos do ingresso. Verificar também uma chamada privada não confiável.
4. Registrar apenas IPs verificados em TRUST_PROXY_IPS, separados por vírgulas.
   Remover comando, token e configuração local; trocar target para `runtime`
   antes de vincular secrets. Não manter probe ao lado da API.
5. No ensaio da API, usar limite pequeno temporário e comprovar 429 para o mesmo
   cliente, independência entre clientes, e que headers forjados não contornam
   limite. Restaurar THROTTLE_LIMIT=100. Se o IP do ingresso mudar, as rotas da
   aplicação retornarão 403 até nova verificação de exclusividade/estabilidade
   e atualização de TRUST_PROXY_IPS, com reinício da aplicação. Os health checks
   continuam acessíveis; saúde positiva não comprova acesso público funcional.
   Apenas observar o novo IP não autoriza incluí-lo. Não liberar CIDR como contorno.

## Variáveis e secrets

Modelo: [app.env.example](../deploy/northflank/app.env.example). Não é arquivo
para o frontend. Os placeholders são intencionalmente inválidos. Todas as
variáveis desta tabela são **runtime**, salvo indicação de job; nenhum segredo
é necessário para build. O frontend continua usando a mesma origem da API.

| Variável | Obrigatória / segredo | Valor e origem / escopo |
| --- | --- | --- |
| NODE_ENV | sim / não | production, web e jobs |
| DEPLOYMENT_TOPOLOGY | sim / não | northflank; local é o padrão compatível com Oracle |
| HOST, PORT | HOST opcional, PORT sim / não | 0.0.0.0, 3000; host divergente da topologia é recusado |
| TZ | sim / não | America/Sao_Paulo (também definido na imagem) |
| NODE_OPTIONS | recomendado / não | --max-old-space-size=320 para ensaio em 512 MB; web |
| DATABASE_URL | sim / **sim** | URI mysql sem query/hash, conta própria de cada finalidade; web/jobs |
| DATABASE_TLS | sim / não | required; web, migração, bootstrap e exportação |
| DATABASE_SSL_CA | condicional / CA não é senha | caminho absoluto para PEM montado em runtime, se trust store pública não bastar; todos os clientes |
| JWT_SECRET | sim / **sim** | gerenciador seguro; 48+ caracteres aleatórios, alta diversidade, não exemplos; apenas web |
| FRONTEND_URL | sim / não | https://<host-gerado>/frontend/; apenas web |
| CORS_ORIGIN | sim / não | https://<host-gerado>, sem barra/caminho; origens explícitas separadas por vírgulas, incluindo frontend; web |
| TRUST_PROXY | sim / não | none para identidade do socket, ou northflank para ingresso verificado; web |
| TRUST_PROXY_IPS | condicional / não | exigida somente com TRUST_PROXY=northflank; ausente/vazia com none; web |
| THROTTLE_TTL, THROTTLE_LIMIT | opcionais / não | 60000 ms e 100; web |
| SMTP_ENABLED | sim / não | true; produção recusa desativação para preservar recuperação/2FA |
| SMTP_HOST, SMTP_PORT, SMTP_SECURE | sim / não | provedor escolhido, 465/true ou 587/false; web |
| SMTP_USER, SMTP_PASS | sim / **sim** | login SMTP e senha de app/chave SMTP do provedor, nunca senha normal; web |
| SMTP_FROM | sim / não | remetente autorizado pelo provedor; web |
| SUPPORT_EMAIL | opcional / não | contato da empresa, se configurado; informação pública |
| NOMINATIM_URL | opcional / não | padrão https://nominatim.openstreetmap.org; manter política de uso |
| BOOTSTRAP_DATABASE_HOST | só bootstrap / não | DNS privado exato do addon, confirmação independente do URL |
| BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD | só bootstrap / **sim** | credenciais iniciais no secret group temporário do job, nunca no web |
| BOOTSTRAP_ADMIN_FILE | só CLI tradicional / **sim** (conteúdo) | wrapper cria JSON 0600 temporário; não definir no web |
| INGRESS_PROBE_TOKEN | só diagnóstico / **sim** | temporário, removido antes da API |

### Vínculo com o addon existente

Em `sinstock-db → Network → Connection details`, verificar a variante **privada**.
Os nomes publicados são `HOST`, `PORT`, `DATABASE`, `USERNAME`, `PASSWORD`,
`MYSQL_CONNECTOR_URI`, `TLS_ENABLED`, `ADMIN_USERNAME`, `ADMIN_PASSWORD` e
strings terminadas em `_ADMIN` ([referência MySQL](https://northflank.com/docs/v1/application/databases-and-persistence/deploy-databases-on-northflank/deploy-mysql-on-northflank)).
Confirmar a grafia/variantes disponíveis no painel sem copiar valores para chat/logs.

Vincular HOST/PORT/DATABASE para compor DATABASE_URL. Só mapear
MYSQL_CONNECTOR_URI diretamente para DATABASE_URL se usar **a conta limitada
correta** e não contiver parâmetros. O projeto recusa queries desconhecidas,
inclusive parâmetros que desativem TLS. Não apagar opções de TLS silenciosamente:
montar URI mysql sem query com user/password percent-encoded uma única vez,
e definir DATABASE_TLS=required separadamente. Usar UI/gerenciador seguro;
não imprimir URI para diagnosticar. TLS_ENABLED precisa ser true no addon,
mas não é substituto de DATABASE_TLS=required na aplicação.

Os secrets padrão do addon podem ter privilégios amplos. Não presumir que
USERNAME já é uma conta mínima: auditar SHOW GRANTS em sessão administrativa
privada. Criar três contas separadas, no schema existente, com REQUIRE SSL:

- Runtime: SELECT, INSERT, UPDATE, DELETE no schema; nenhum CREATE/ALTER/DROP,
  TRIGGER, GRANT OPTION ou privilégio global.
- Migração: SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX,
  REFERENCES e TRIGGER no schema; manter a conta, pois define as triggers.
- Bootstrap temporário: SELECT e INSERT apenas em perfis e usuarios. GET_LOCK
  é usado para serializar as invocações; verificar que não é bloqueado no addon.

Criar essas contas por administrador no cliente privado sem histórico de SQL
com senhas (credenciais obtidas no painel, nunca arguments/env dump). Não
colocar ADMIN_PASSWORD ou MYSQL_CONNECTOR_URI_ADMIN no serviço web. Salvar cada
URI em grupo distinto restrito ao seu serviço/job. Não vincular grupos como
build secrets. Após bootstrap, retirar login/acesso da conta temporária.

### TLS: adaptador, scripts e CLI são caminhos diferentes

O Northflank documenta certificados Let's Encrypt para addons e uso da
[trust store pública do sistema](https://northflank.com/docs/v1/application/databases-and-persistence/access-a-database).
A imagem instala ca-certificates/OpenSSL e ativa NODE_USE_SYSTEM_CA=1. Com
DATABASE_TLS=required, mariadb (Prisma runtime) e mysql2 (scripts) verificam
cadeia e hostname; DNS é obrigatório para TLS. Não usar IP no URL.

Prisma migrate usa schema engine, não o adaptador. `prisma.config.ts` converte
a configuração para `sslcert=<CA/bundle absoluto>&sslaccept=strict`, com base na
[configuração MySQL Prisma](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/mysql).
Default Linux: /etc/ssl/certs/ca-certificates.crt. Scripts de backup usam
`--ssl-mode=VERIFY_IDENTITY` e o mesmo bundle. Nunca aceitar certificado inválido
ou usar só encryption sem verificar identidade.

Se o certificado efetivo exigir CA privada, obter a CA por canal autenticado
do painel/suporte e comparar sua identificação fora da conexão falha. Montar
como **runtime secret file**, por exemplo /run/secrets/mysql-ca.pem, legível
pelo usuário node, e apontar DATABASE_SSL_CA no web e nos jobs. CA não é chave
privada; não montar certificado/chave de administrador para isso. Nunca usar
CA apresentada por servidor desconhecido como raiz automaticamente. Caminhos
relativos são recusados. Fora de Linux, fornecer PEM/bundle absoluto adequado.

Antes de migrar, testar conexão por cada cliente com a conta correspondente,
validando Ssl_cipher não vazio e SELECT 1. Testar CA errada e hostname diferente
em ambiente descartável: ambos devem falhar. **A cadeia real/SANs e privilégios
do sinstock-db continuam pendentes**, pois o banco não foi acessado nesta etapa.

## Migrações e primeiro administrador

Criar futuramente dois jobs **manuais**, sem cron/auto-run/retries automáticos,
do mesmo commit revisado, Dockerfile/contexto iguais, target `admin`, sem portas.
O Sandbox anuncia 2 jobs; não criar jobs adicionais que gerem custo.

| Job sugerido | CMD | Secrets exclusivos |
| --- | --- | --- |
| sinstock-migrate | node node_modules/prisma/build/index.js migrate deploy | NODE_ENV=production, DATABASE_URL da conta migradora, DATABASE_TLS e CA se necessária |
| sinstock-bootstrap | node backend/scripts/northflank-bootstrap.cjs | ambiente/topologia, DATABASE_URL da conta bootstrap, TLS/CA, BOOTSTRAP_DATABASE_HOST, BOOTSTRAP_ADMIN_EMAIL/PASSWORD |

Executar migração **uma vez por release, antes de iniciar web**, com snapshot
externo recente e sem outro migrador em execução. Repetir migrate deploy não
reinicializa dados; não usar migrate reset/db push. Nenhuma migração antiga foi
alterada. Conferir quatro triggers de imutabilidade em information_schema.TRIGGERS
e SHOW GRANTS do migrador. As migrações não especificam DEFINER: ele é a conta
que as executa. Mantê-la com TRIGGER e permissões necessárias às tabelas;
remover seu secret do job quando ocioso é diferente de apagar a conta MySQL.

MySQL 8.4 exige [TRIGGER e permissões do definidor](https://dev.mysql.com/doc/refman/8.4/en/create-trigger.html).
Verificar @@log_bin e @@log_bin_trust_function_creators. Com binlog e política
restrita, [criar triggers pode exigir privilégio administrativo](https://dev.mysql.com/doc/refman/8.4/en/stored-programs-logging.html).
Se o addon negar criação, solicitar confirmação/configuração ao Northflank;
não conceder SUPER ao runtime, alterar migrações aplicadas ou remover triggers.
Isso bloqueia o ensaio hospedado até ser resolvido.

Depois da migração, somente na instalação vazia:

1. Job bootstrap sem cron e sem JWT/SMTP. Confirmar DNS privado exato em
   BOOTSTRAP_DATABASE_HOST, NODE_ENV=production, DEPLOYMENT_TOPOLOGY=northflank,
   DATABASE_TLS=required. O wrapper invoca explicitamente --production e
   --northflank-initial; nenhuma rota HTTP é criada.
2. Gerar senha forte no gerenciador (mínimo 16 caracteres, diversidade e máximo
   72 bytes bcrypt) e preencher email/senha **como runtime secrets temporários**
   do job. Não usar valores padrão, arquivo Git, argumento CLI ou build secret.
3. Executar manualmente o job. O wrapper cria arquivo privado 0600 temporário,
   não passa a senha no argv e remove o arquivo ao terminar; se o container for
   terminado abruptamente, descartar a instância efêmera. Em Linux mkdtemp usa
   diretório 0700. Não habilitar traces/shell set -x.
4. O CLI usa GET_LOCK antes da transação/check e recusa alteração se já houver
   administrador; invocações simultâneas não devem criar dois administradores.
   Não redefine senha. Validar login antes de retirar a conta temporária MySQL.
5. Remover BOOTSTRAP_ADMIN_EMAIL/PASSWORD, URI e CA temporária do job/grupo,
   desvincular o grupo, remover os runs antigos que guardem configuração se o
   painel permitir e desabilitar/excluir o job bootstrap. Revogar a conta MySQL
   temporária e qualquer token de diagnóstico. Guardar a senha inicial somente
   no gerenciador; não usar bootstrap como recuperação de conta.

O procedimento local CLI/arquivo protegido e banco loopback permanece válido.

## SMTP, SSE e tarefas

Email não foi enviado nesta preparação. Não localizamos nas páginas oficiais
consultadas garantia de saída SMTP por porta/plano: **465/587 no Sandbox é
validação pendente**, não presumir liberação nem bloqueio. Executar
`npm run smtp:verify` em terminal do ambiente com SMTP configurado só em runtime
(o script precisa ser executado do checkout administrativo local ou copiado
explicitamente para diagnóstico, não está na imagem web). Esse comando autentica
e verifica transporte sem enviar mensagem; envio de teste exige autorização
separada e destinatário controlado. Testar recuperação/2FA posteriormente com
contas sintéticas. TOTP permanece disponível e não substitui email.

Sem domínio próprio, opção gratuita é Gmail pessoal: SMTP smtp.gmail.com,
465/true ou 587/false, remetente igual à conta e
[senha de app com verificação em duas etapas](https://support.google.com/mail/answer/185833).
Nem todas as contas permitem senha de app; há
[limites diários (até 500 emails)](https://support.google.com/mail/answer/22839),
antispam e ausência de garantia transacional. Outra opção é
[Brevo Free, 300 envios/dia](https://help.brevo.com/hc/en-us/articles/208580669-FAQs-What-are-the-limits-of-the-Free-plan),
com ativação transacional e remetente autorizado; confirmar requisitos de domínio
do remetente antes de escolher. Se SMTP não sair e for necessário API HTTPS,
avaliar essa alternativa e exigências com o usuário antes de integrar. Nenhuma
integração nova ou desligamento silencioso foi implementado.

Uma instância/Recreate preserva alertas às 08h America/Sao_Paulo, expiração
de reservas a cada minuto e StockEvents em memória. Mantidos os contratos SSE
e a reconexão existente. Não usar jobs externos para duplicar essas rotinas.
No ingresso, desativar caching/buffering/compressão de resposta para
`/dashboard/realtime-stream` se tais opções forem configuradas; o Nest já envia
Content-Type text/event-stream, no-cache e X-Accel-Buffering:no. A documentação
consultada não estabelece timeout SSE aplicável ao Sandbox: confirmar streaming
contínuo, entrega imediata após movimentação, conexão ociosa e reconexão após
Recreate no navegador. Não considerar teste local prova do comportamento do
proxy. Se houver timeout fixo ou buffering não ajustável, registrar bloqueio
para o ensaio; não inserir um proxy extra sem necessidade demonstrada.

## Backups fora do Northflank e restauração

Não persistir dumps no filesystem efêmero da aplicação/job. Não usar backup OCI
ou timer systemd dentro do serviço. A
[documentação de backups](https://northflank.com/docs/v1/application/databases-and-persistence/backup-restore-and-import-data)
permite backups nativos, download e retenção por dias; horários de agenda são
UTC. Ela não comprova neste projeto a gratuidade/quantidade de armazenamento.
Antes de ativar, conferir no painel Sandbox limites, retenção, preço e download;
não habilitar opção paga. Se houver backup nativo incluído, diário 05:00 UTC
(02:00 São Paulo), retenção inicial 7 dias, download de cópia protegida fora da
conta. Confirmar que o dump inclui quatro triggers/DEFINER e testar restauração.
Snapshots de disco não substituem uma cópia baixada independente.

Alternativa gratuita sem depender dessa oferta: exportar do computador
administrativo para disco próprio existente, via CLI forward autenticado,
e cifrar uma cópia em outro dispositivo próprio. Não requer bucket pago nem
consome job adicional, mas exige computador disponível e monitoramento humano
ou agenda local. Não promete armazenamento cloud gratuito ilimitado.

1. Instalar CLI oficial, autenticar sem expor token. Copiar o comando **Local
   access** do sinstock-db; o
   [forward padrão mantém DNS via hosts](https://northflank.com/docs/v1/api/forwarding).
   Usar esse modo para preservar o hostname TLS; verificar bind somente local
   e porta retornada. Não usar endereço IP no DATABASE_URL nem enfraquecer TLS
   se usar --skipHostnames. Fechar o túnel e remover mapeamento ao terminar.
2. Usar cliente MySQL **8.4** e checkout administrativo local, não imagem web.
   Criar fora do Git um env protegido 0600/ACL com DATABASE_URL de conta de
   backup, DNS original e porta encaminhada; DATABASE_TLS=required e CA/bundle
   absoluto válido (especialmente no Windows). Sem senha em argv. Conta de
   backup: SELECT, SHOW VIEW, TRIGGER e permissões de leitura de rotinas caso
   existentes; verificar SHOW_ROUTINE com o administrador. Não conceder DDL ao web.
3. Executar sem imprimir env; o Node lê arquivo e o script não imprime senha:

   ```sh
   node --env-file=/caminho-privado/northflank-backup.env backend/scripts/mysql-backup.cjs backup /caminho-privado/sinstock-backups
   ```

   O script usa transação única, inclui triggers/rotinas, não inclui events
   (cron é da API), desabilita export de GTID/tablespaces e calcula SHA-256.
   Senha do cliente passa só por ambiente do subprocesso, não argumentos/logs;
   proteger a conta/host administrativo e desabilitar telemetria de env/processo.
   Não exportar durante migrações DDL. Guardar SQL e manifest juntos.
4. Cifrar a pasta completa com [restic em repositório local](https://restic.readthedocs.io/en/stable/030_preparing_a_new_repo.html) no dispositivo separado
   (`restic -r /midia-propria/sinstock --password-file /arquivo-privado/restic-password init`
   uma vez, depois `... backup /caminho-privado/sinstock-backups`). Senha aleatória
   no gerenciador, arquivo 0600/ACL fora do Git, nunca em argv. Testar `restic
   check` e restauração em pasta separada antes de descartar dumps locais.
   Reter 7 diárias, 4 semanais e 3 mensais, condicionado à capacidade real do
   dispositivo; não executar forget/prune sem verificar última restauração.
   Agenda local diária às 02:00 São Paulo; registrar sucesso/falha sem dados,
   verificar cópia no dia seguinte. Sem máquina/segundo dispositivo disponíveis,
   esta alternativa fica pendente e recuperação não está pronta.
5. Teste de restauração **só em MySQL descartável**, nunca sinstock-db:

   ```sh
   node --env-file=/caminho-privado/mysql-descartavel.env backend/scripts/mysql-backup.cjs verify /caminho-privado/snapshot
   ```

   Essa conta deve criar/remover apenas os bancos descartáveis. O script cria
   sinstock_restore_<aleatório>, importa/verifica dump e remove apenas esse
   banco; não apontar verify ao addon de produção. Dumps com DEFINER devem ter
   os definidores originais recriados com permissões necessárias no destino
   isolado; não retirar DEFINER com substituição indiscriminada. Conferir quatro
   triggers, constraints, contagens, login e estoque após restaurar.

Para recuperação real, parar web, preservar o estado danificado, restaurar
backup verificado em destino aprovado, reconciliar contas/definidores e schema,
executar migrate deploy somente após avaliar compatibilidade, e validar tudo
antes de trocar tráfego. Sandbox só oferece 1 addon: não criar segundo pago
para recuperação; usar MySQL local isolado para ensaio e aprovar explicitamente
um plano de restauração do existente. Nenhuma restauração real é autorizada
por este guia. Manter também a senha do repositório cifrado fora da conta.

## Atualizar e voltar uma release

Guardar commit, digest das duas imagens, snapshot verificado e configuração
sem valores secretos. CI/build sem deploy automático. Rodar testes, revisar
diff/migrações, criar backup externo e parar web antes de migrações incompatíveis.
Rodar job migrador uma vez, selecionar imagem runtime do mesmo commit e iniciar
com Recreate. Validar saúde, login/permissões, entradas/saídas, reserva,
transferência/estorno, relatórios, email/TOTP, cron e SSE com dados de ensaio.

Rollback da aplicação: selecionar digest/build anterior com Recreate, somente
se compatível com o schema atual. Migrações aplicadas não são revertidas
automaticamente: preferir correção aditiva, ou restauração previamente aprovada
com perda de dados avaliada. Não reexecutar bootstrap em atualizações. Se falhar
readiness, não liberar tráfego nem alterar credenciais às cegas.

## Ensaios locais e pendências finais

Comandos (PowerShell usa npm.cmd); DATABASE_URL de testes nunca deve ser a do addon:

```sh
npm ci
npm ci --prefix frontend
npm run build:release
npm run lint -- --max-warnings=0
npm run typecheck
npm test -- --runInBand
node --test backend/test/northflank-bootstrap.test.cjs
npm run check:architecture
npm run check:frontend
npm run test:auth
npm run test:stock
npm run test:deployment
git diff --check
docker build --platform linux/amd64 --target runtime -t sinstock:web-test .
docker build --platform linux/amd64 --target admin -t sinstock:admin-test .
docker run --rm --env-file /caminho-privado/web-teste.env -p 127.0.0.1:3000:3000 sinstock:web-test
```

O teste focado `npm run test:mysql-tls` exige servidor **local descartável**
com certificado DNS localhost e variáveis explícitas SINSTOCK_TLS_TEST_URL
(schema sinstock_test_tls_<hex>), SINSTOCK_TLS_TEST_CA, SINSTOCK_TLS_TEST_BAD_CA
(outra CA sintética) e SINSTOCK_TLS_TEST_CERT (certificado do servidor). Não
reutilizar o addon ou certificados reais. Verifica mysql2, mariadb e Prisma CLI
com CA válida/errada e a identidade do certificado. Essas variáveis são só de
teste, nunca do serviço hospedado.

O env-file de ensaio deve apontar a MySQL descartável acessível pelo container,
com TLS/CA corretos; não usar localhost para outro container. Para migração:
`docker run --rm --env-file /caminho-privado/migracao-teste.env sinstock:admin-test`.
Para bootstrap: mesma execução com env-file temporário e command
`node backend/scripts/northflank-bootstrap.cjs`; testar recusas/repetição/concorrência,
login e ausência de secrets nos logs. Se usar CA privada, montar PEM somente
leitura no caminho declarado. Testar runtime de fora do cwd com `--workdir /tmp`
e comando `node /app/dist/main.js`, health/frontend e `docker stop --time 30`.
Confirmar UID não zero e saída limpa, sem reter SSE/pool. Não executar build no restart.

Faltam secrets de contas mínimas,
permissões de triggers/binlog no addon, URL pública final, escolha e teste de
SMTP, recursos gratuitos mostrados no painel, backup externo disponível e ensaio
Linux/Docker. Com none, não há pendência de IPs fixos, mas é necessário ensaiar
as cotas compartilhadas. Se escolher northflank, confirmar exclusividade e
estabilidade dos peers antes de liberar a API. **Código preparado para revisão;
o ensaio da imagem e as verificações hospedadas continuam pendentes.** Isso
não é aprovação de deploy.
