# Hospedagem Oracle Always Free — SINSTOCK

Alternativa anterior, preservada como referência. A preparação ativa está no
[guia Northflank Sandbox](northflank.md); não misturar os passos das topologias.

Preparação em 30/11/2026. Nenhum recurso foi criado e nenhum deploy foi feito.
Resultados reais: [validação](validacao-oracle.md). Segurança de dependências:
[auditoria](dependencias-producao.md).

## Escolha e custo

Uma VM Oracle Linux 9 ARM64, MySQL 8.4 LTS local, Node 24.21.0 LTS, systemd e Caddy 2.
systemd evita manter um segundo ambiente de containers; o pacote do sistema
cuida do MySQL e o Caddy cuida dos certificados. Uma única instância Node:
cron e eventos em memória não permitem escalar processos sem redesenho.

Segundo a [documentação Oracle consultada em 30/11/2026](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm),
A1 oferece 1.500 OCPU-h e 9.000 GB-h/mês, equivalentes a 2 OCPUs/12 GB.
Use uma A1 com essa configuração, na home region e imagem elegível.
A cota conjunta de boot e block volumes é 200 GB; iniciar com boot de 50 GB
deixa margem. Há cinco backups de volume. Object Storage tem 20 GB e
50.000 requisições/mês no estado Always Free após o trial. Durante o trial,
limite também o Standard a 10 GB para não consumir créditos. Este guia adota
um teto operacional de 8 GB em Standard em todas as fases.
Capacidade pode faltar; VMs ociosas podem ser recuperadas pela Oracle.
Não há garantia de disponibilidade. Não usar upgrade, créditos de trial,
Load Balancer, banco gerenciado ou outro serviço pago para esta topologia.
Confirmar elegibilidade e cotas remanescentes antes de qualquer criação.

O usuário ainda deve fornecer: acesso à conta/home region com capacidade,
IP/CIDR administrativo, chave SSH, nome DNS, SMTP e destino privado de backup.
Um subdomínio de domínio já disponível não adiciona custo. Sem domínio próprio,
um hostname DDNS gratuito é uma opção a verificar com o fornecedor escolhido;
não pressupomos registro gratuito de domínio. O hostname deve apontar diretamente
à VM (sem CDN nesta topologia), com A e somente AAAA se IPv6 estiver configurado.
O Caddy solicita certificado ACME gratuito e renova automaticamente; persista
seu `/var/lib/caddy`. É preciso controlar DNS e permitir validação em 80/443.

## Rede e sistema operacional

Na VCN/NSG e no firewall Linux: liberar TCP 80/443 para o público e TCP 22
apenas para o CIDR administrativo. Não publicar 3000, 3306 ou 33060.
Antes de restringir SSH, manter uma sessão aberta e testar outra sessão com chave.
No firewalld, criar regra SSH com origem restrita antes de retirar o serviço SSH
aberto da zona pública (substituir o CIDR antes de executar):

```sh
sudo firewall-cmd --permanent --zone=public --add-rich-rule='rule family="ipv4" source address="SEU_CIDR" service name="ssh" accept'
sudo firewall-cmd --permanent --zone=public --add-service=http
sudo firewall-cmd --permanent --zone=public --add-service=https
sudo firewall-cmd --permanent --zone=public --remove-service=ssh
sudo firewall-cmd --reload
```

Confirmar que a interface realmente pertence à zona public e que não há outras
regras abertas; para SSH IPv6, criar regra equivalente limitada ao CIDR IPv6.
Instalar MySQL Community 8.4 LTS pelo [repositório Yum oficial EL9](https://dev.mysql.com/doc/refman/8.4/en/linux-installation-yum-repo.html),
usando pacotes aarch64 e verificação GPG. Selecionar exclusivamente o canal 8.4,
não Innovation nem 9.x. A [matriz oficial](https://www.mysql.com/support/supportedplatforms/database.html)
lista MySQL 8.4 em Oracle Linux 9 ARM64; Ubuntu aparece somente como x86_64.
Não depender dos pacotes MySQL 8.0 de outra distribuição.
Instalar Caddy 2 com serviço systemd conforme [instruções oficiais para EL](https://caddyserver.com/docs/install),
validando arquitetura/repositório antes de habilitar. Instalar restic ARM64 por
pacote da distribuição ou release oficial verificada. As unidades pressupõem
node, caddy e restic em `/usr/bin`; conferir esses caminhos, não copiar binários
Windows. Instalar também `util-linux`, `ca-certificates`, `git`, `gcc-c++`, `make`
e Python 3 pelo dnf. Manter SELinux enforcing; se a política do pacote Caddy
bloquear o proxy, habilitar a permissão documentada pelo pacote para conexão de
rede a 127.0.0.1:3000, sem desabilitar SELinux nem liberar conexões arbitrárias.
Instalar o binário **Linux ARM64** oficial Node 24.21.0, verificando SHASUMS;
garantir `/usr/bin/node` e npm 11.19.0. Não copiar `node_modules` do Windows.
O mínimo técnico das constraints é 8.0.16, mas o alvo e a validação desta etapa
usam MySQL 8.4. Não substituir por MariaDB Server:
o adaptador MariaDB é apenas o driver para MySQL. Validar a versão efetiva em
homologação antes de importar dados. Diretório persistente: `/var/lib/mysql`.

```sh
sudo install -m 644 deploy/mysql.cnf /etc/my.cnf.d/sinstock.cnf
sudo systemctl restart mysqld
sudo systemctl enable mysqld
sudo ss -lntp
```

Confirmar loopback nas duas portas MySQL. As dez migrações incluem FKs, JSON,
CHECK e quatro triggers SIGNAL para histórico imutável; nenhum SQL foi reescrito.
MySQL DDL pode fazer commit implícito: backup e ensaio são necessários.
Com binary logging, criação de triggers pode exigir uma intervenção do DBA
(`log_bin_trust_function_creators` durante a migração). Não dar SUPER ao app.
Preservar a identidade DEFINER e suas permissões; não excluir o usuário que
define triggers sem revisar/restaurar esses objetos.

## Contas e configuração

Criar usuários Linux sem login `sinstock` e `sinstock-backup`; código/releases
pertencem ao operador de deploy e ficam somente legíveis pelo runtime.
Criar banco vazio `sinstock` e contas MySQL restritas ao host local:

| Conta | Permissões no banco sinstock |
| --- | --- |
| aplicação | SELECT, INSERT, UPDATE, DELETE; sem DDL, GRANT, FILE ou privilégios globais |
| migração | SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES, TRIGGER; fora do serviço |
| bootstrap temporário | SELECT e INSERT apenas em perfis e usuarios; sem UPDATE/DELETE |
| backup | SELECT, SHOW VIEW, TRIGGER e EVENT; SHOW_ROUTINE global somente se existirem routines que exijam isso |

O dump usa transação única, sem tablespaces/locks/GTID purged. No MySQL 8.0.32+
com GTID, pode ser necessário RELOAD/FLUSH_TABLES: validar conforme configuração
real, sem ampliar permissões automaticamente. Não há eventos ou routines nas
migrações atuais; agendamento pertence à aplicação. O dump inclui routines e
triggers e omite eventos explicitamente. Os testes usam outra conta, capaz de
criar/remover exclusivamente bancos descartáveis `sinstock_test_*` e
`sinstock_restore_*`; não usar a conta do runtime para isso.

Fornecer senhas em sessão administrativa local sem histórico SQL
(`MYSQL_HISTFILE=/dev/null mysql -u root -p`, senha solicitada de modo oculto),
nunca como argumentos CLI ou commits. Concluir a configuração administrativa
inicial do MySQL antes de abrir a aplicação e restringir os arquivos do servidor.
Não usar os valores REPLACE dos exemplos. Percent-encode em usuário/senha do URL.
Usar o grupo exclusivo `sinstock-backup` para o backup. `/etc/sinstock` fica
root:sinstock-backup 0710: o grupo pode atravessar o diretório, mas não listar
seu conteúdo nem gravar nele. Não adicionar a aplicação ou usuários comuns a
esse grupo. `app.env` e `backup.env` permanecem root:root 0600; o systemd lê
esses arquivos antes de trocar de usuário. Somente `restic-password` recebe
leitura pelo grupo, como descrito na seção de backup. Não colocar `.env` dentro
das releases.

```sh
sudo groupadd --system --force sinstock-backup
if ! id -u sinstock-backup >/dev/null 2>&1; then
    sudo useradd --system --gid sinstock-backup --home-dir /nonexistent --shell /sbin/nologin sinstock-backup
fi
sudo install -d -o root -g sinstock-backup -m 0710 /etc/sinstock
# Copiar o exemplo somente se ainda não houver configuração.
if ! sudo test -e /etc/sinstock/app.env; then
    sudo install -o root -g root -m 0600 deploy/app.env.example /etc/sinstock/app.env
fi
sudo chown root:root /etc/sinstock/app.env
sudo chmod 0600 /etc/sinstock/app.env
sudoedit /etc/sinstock/app.env
```

| Variável | Uso |
| --- | --- |
| NODE_ENV | production obrigatório no serviço |
| PORT | 3000; inteiro 1–65535; em produção escuta somente 127.0.0.1 |
| DATABASE_URL | MySQL com banco e conta da aplicação; sem query string |
| DATABASE_SSL_CA | opcional para loopback; CA PEM obrigatória para host remoto |
| JWT_SECRET | obrigatório; gerar 48 bytes aleatórios em base64url (64 caracteres), guardar fora do Git |
| FRONTEND_URL | URL pública HTTPS terminando em /frontend/; usada nos links de recuperação |
| CORS_ORIGIN | origens HTTPS exatas separadas por vírgula, incluindo a origem do frontend |
| TRUST_PROXY | loopback para Caddy local; vazio desativa confiança; nenhum outro valor em produção |
| SMTP_ENABLED | true obrigatório em produção; falha de configuração impede início |
| SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM | obrigatórios; remetente autorizado pelo provedor |
| SMTP_PORT, SMTP_SECURE | 465/true para TLS implícito; 587/false para STARTTLS obrigatório; padrões 465/true |
| THROTTLE_TTL, THROTTLE_LIMIT | opcionais; padrões 60000 ms e 100, inteiros positivos |
| TZ | America/Sao_Paulo; alertas também têm timezone explícito no código |
| SUPPORT_EMAIL | opcional; alternativa é contato da empresa |
| NOMINATIM_URL | opcional; mantém serviço público e cache/limites existentes |
| BOOTSTRAP_ADMIN_FILE | somente no processo administrativo, jamais no serviço |
| MYSQL_CLIENT_DIR, SINSTOCK_BACKUP_DIR | opcionais para scripts; PATH e .tmp/mysql-backups são padrões locais |

Gerar JWT sem imprimir em terminal/log: usar script administrativo que grave
`crypto.randomBytes(48).toString('base64url')` diretamente no arquivo protegido.
Validação de comprimento/diversidade rejeita exemplos óbvios; não mede entropia.
Não reutilizar segredos. Nenhuma variável de servidor é injetada no navegador;
o front usa a mesma origem pública. Swagger fica indisponível em produção,
reduzindo descoberta de contratos; continua em `/api` no desenvolvimento.
Saúde pública: `/health/live` e `/health/ready`, sem SQL, versões ou credenciais.

Só o proxy local é confiável. Caddy substitui os cabeçalhos de encaminhamento
recebidos de clientes; não habilitar `trusted_proxies` para a Internet.
O Throttler usa o IP resolvido pelo Express; mantém limites globais e limites
específicos de autenticação. Após instalar, confirmar que dois clientes têm
cotas independentes e que X-Forwarded-For forjado não evita HTTP 429.
Não acrescentar CDN ou outro proxy sem rever a cadeia de confiança.

Conexões MySQL remotas exigem hostname DNS e CA; MariaDB/mysql2 usam
`rejectUnauthorized:true`, mysql2 também `verifyIdentity:true`, e clientes CLI
usam `VERIFY_IDENTITY`. Não desabilitar
validação. URL não aceita parâmetros que substituam TLS. Para MySQL de loopback,
é permitida recuperação da chave RSA de autenticação somente desse servidor.
Migrações Prisma usam outro driver: nesta topologia executar localmente;
qualquer mudança para migração remota requer configuração TLS própria do CLI
Prisma, validação de hostname/CA e novo ensaio. Não presumir que a configuração
do adaptador de runtime configura também o CLI.

## Instalação de uma release

Executar como operador em `/opt/sinstock/releases/IDENTIFICADOR`, com o código
revisado desta branch e o commit/identificador anotado. Não usar main antiga
antes de incorporar estas correções. O repositório está em
https://github.com/vlopes20/Sinstock; a branch de trabalho parte de develop.

```sh
npm ci
npm ci --prefix frontend
npm run build:release
npm run check:frontend
npm run typecheck
npm test -- --runInBand
npm run check:architecture
```

Geração Prisma pode exigir DATABASE_URL sintática; no build sem segredos, usar
uma URL fictícia de loopback somente nesse comando. `generate` não acessa o banco.
Preservar `package.json`, lockfiles, `prisma.config.ts`, `backend/prisma/`,
`backend/scripts/`, `frontend/`, `dist/`, `node_modules/` e `deploy/`.
Não copiar `.tmp/`, `.env`, bancos locais, credenciais ou backups para a release.
Prisma/client/adapter estão fixados em 7.10.1. Nest core/common/platform permanecem
na série 11; os módulos de versão 12 declaram peer compatibility com Nest 11.

Em ARM64, instalar e compilar na própria arquitetura. bcrypt fornece binários
nativos; Prisma/esbuild/resolvedores também selecionam artefatos de plataforma.
Instalar toolchain para fallback do bcrypt, nunca ignorar erro de instalação.
Executar os testes em banco descartável nessa arquitetura antes de liberar.
A execução Windows x64 desta etapa não comprova ARM64.

Criar `migrate.env` temporário protegido contendo apenas DATABASE_URL da conta
de migração (não colocar a conta privilegiada em app.env):

```sh
sudo /usr/bin/node --env-file=/etc/sinstock/migrate.env node_modules/prisma/build/index.js migrate deploy
sudo rm /etc/sinstock/migrate.env
```

Nunca executar `migrate reset` ou `db push` em produção. Não editar migrações
já aplicadas. CLI Prisma é ferramenta de desenvolvimento/migração; após migrar:

```sh
npm prune --omit=dev
```

Conferir `npm ls --omit=dev`: peers opcionais podem manter o CLI Prisma mesmo
após prune. Não contar a mudança para devDependencies como remoção garantida;
o patch de segurança do Effect também cobre esse caso.

Não executar `npm ci` depois de gerar/compilar sem repetir o build; ele remove
os artefatos gerados em node_modules. Frontend/node_modules pode ser excluído
do pacote distribuído depois de compilar/copiar bibliotecas públicas.
Uma release nova repete a instalação completa e as migrações antes de remover
as ferramentas. Reinícios usam somente `node dist/main.js`, sem compilação.

## Primeiro administrador — uma vez

Manter aplicação parada e banco novo já migrado. Rodar por SSH, sem gravação de
terminal. Em `/run`, criar JSON privado 0600 (sem symlink) com chaves `email` e
`password`, usando editor ou entrada oculta. Usar senha aleatória única, com pelo
menos 16 caracteres e no máximo 72 bytes. Não passar senha via flags ou variável
de ambiente; não usar os campos BOOTSTRAP_ADMIN_PASSWORD de desenvolvimento.

Criar `/etc/sinstock/bootstrap.env` 0600 com NODE_ENV=production,
DATABASE_URL da conta MySQL temporária e BOOTSTRAP_ADMIN_FILE=/run/sinstock-admin.json.

```sh
sudo /usr/bin/node --env-file=/etc/sinstock/bootstrap.env backend/scripts/bootstrap-admin.cjs --production
sudo rm /run/sinstock-admin.json /etc/sinstock/bootstrap.env
```

O comando só conecta a MySQL local. Sem flag, sem arquivo privado ou com senha
inválida, recusa. Uma trava MySQL serializa CLIs e a transação abrange perfis e
usuário. Se houver qualquer administrador (inclusive inativo ou perfil com
admin/todas), termina sem inserir ou alterar senha. Não há endpoint novo nem
senha padrão de produção, nem arquivo de saída de credenciais. Excluir a conta
MySQL temporária após uso; ela não define triggers. Guardar a senha no gerenciador
do administrador, confirmar login e configurar TOTP. Recuperação de contas de
instalações existentes é outro procedimento; não usar bootstrap para redefinir.
O procedimento local continua gerando `.tmp/admin-local.json`, ignorado no Git.

## Serviço, HTTPS e logs

Criar `/opt/sinstock/current` como symlink para a release aprovada.
Trocar o hostname de `deploy/Caddyfile` pelo DNS real. Instalar e validar:

```sh
sudo install -m 644 deploy/systemd/sinstock.service /etc/systemd/system/
sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
sudo install -d /etc/systemd/journald.conf.d
sudo install -m 644 deploy/journald.conf /etc/systemd/journald.conf.d/sinstock.conf
sudo systemd-analyze verify /etc/systemd/system/sinstock.service
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl daemon-reload
sudo systemctl restart systemd-journald
sudo systemctl enable --now sinstock caddy
curl --fail http://127.0.0.1:3000/health/ready
curl --fail https://SEU_HOST/health/ready
```

O serviço não pode escrever código/configuração; anexos de suporte são guardados
no MySQL. SIGTERM aciona hooks Nest, fecha Prisma/SMTP e completa o Subject SSE;
systemd dá 45 segundos para encerrar. SSE permanece sem buffering
no Caddy e sem timeout de leitura. Reinício desconecta clientes, que reconectam;
eventos em memória não são fila durável. [Referência Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).
Validar fluxo do dashboard via HTTPS, aguardar eventos e encerrar/reiniciar o
serviço para conferir reconexão. Não usar PM2 cluster nem várias unidades.
As tarefas de alertas às 08:00 America/Sao_Paulo e expiração por minuto são preservadas.

Logs vão ao journal, limitado a 200 MB/14 dias, com 1 GB livre reservado.
O fragmento de journald vale para o sistema inteiro: ajustar se a VM tiver outros
serviços. Caddy não tem access log, evitando URLs sensíveis. Não habilitar logs
SQL, de corpo de requisição ou debug SMTP. Restringir leitores do journal.
Verificar após reboot `systemctl is-active mysqld sinstock caddy`.

## E-mail

SMTP exige TLS implícito ou STARTTLS com certificados válidos; o transport mantém
os padrões seguros de validação. TOTP continua disponível. Testes usam mocks,
e nenhuma mensagem real foi enviada nesta etapa.
Antes da abertura pública, verificar egress DNS/TCP/TLS da VM ao provedor nas
portas configuradas (a Oracle pode bloquear SMTP, especialmente 25).
`smtp:verify` usa as credenciais reais para autenticar no SMTP, sem enviar mensagem;
rodar apenas na VM configurada, por decisão do operador. Depois, testar recuperação
e 2FA por email com uma conta de teste explicitamente autorizada.

Alternativa gratuita verificada, sem nova integração: [Resend SMTP](https://resend.com/docs/send-with-smtp).
Exige conta, chave API e domínio verificado com registros DNS. Suporta
smtp.resend.com, usuário resend, chave em SMTP_PASS e STARTTLS na porta 2587
ou TLS implícito em 2465. [Cota gratuita](https://resend.com/docs/knowledge-base/account-quotas-and-limits):
100 destinatários/dia UTC e 3.000/mês, considerando enviados e recebidos.
Se portas convencionais falharem, testar 2587/2465. Sem SMTP de saída em nenhuma
porta, uma API HTTPS do provedor é alternativa técnica, mas exige implementação
e testes próprios; não foi adicionada nem desativado email silenciosamente.
Um hostname DDNS de terceiro pode não permitir os registros necessários ao SMTP;
nesse caso será necessário outro remetente já autorizado ou domínio controlado.

## Backup fora da VM, retenção e restauração

Configurar bucket **privado Standard** Always Free e credencial OCI compatível S3
restrita ao bucket; endpoint/namespace/região reais em `backup.env`.
Confirmar suporte do [endpoint S3 OCI](https://docs.oracle.com/en-us/iaas/Content/Object/Tasks/s3compatibleapi.htm).
Não criar link público de backup. Restic cifra conteúdo e nomes antes de enviar.
Guardar a senha restic também fora da VM, em gerenciador seguro; perdê-la impede
restauração. Sem esse destino externo configurado, recuperação ainda está bloqueada.
O destino OCI é fora da VM, mas permanece na mesma conta: exportar periodicamente
uma cópia cifrada para dispositivo local sob controle do usuário, sem custo de serviço.

O serviço já define `User=sinstock-backup` e `Group=sinstock-backup`. Preparar os
diretórios e arquivos abaixo após a configuração de grupo da seção anterior.
Os comandos também corrigem as permissões de uma instalação existente sem
sobrescrever suas configurações ou a senha restic:

```sh
sudo install -d -o root -g sinstock-backup -m 0710 /etc/sinstock
sudo install -d -o sinstock-backup -g sinstock-backup -m 0700 /var/backups/sinstock /var/cache/sinstock-restic
if ! sudo test -e /etc/sinstock/backup.env; then
    sudo install -o root -g root -m 0600 deploy/backup.env.example /etc/sinstock/backup.env
fi
sudo chown root:root /etc/sinstock/app.env /etc/sinstock/backup.env
sudo chmod 0600 /etc/sinstock/app.env /etc/sinstock/backup.env
sudoedit /etc/sinstock/backup.env
```

Somente para um **repositório restic novo**, criar a senha aleatória diretamente
no arquivo, sem exibi-la. É necessário OpenSSL no sistema. Se o repositório já
existir e o arquivo tiver sido perdido, recuperar a senha original do gerenciador
seguro; não gerar outra senha para tentar acessar esse repositório. Não usar
`set -x` nem copiar a senha para logs, argumentos de processos ou Git.

```sh
if ! sudo test -e /etc/sinstock/restic-password; then
    sudo sh -eu -c 'umask 077; set -C; openssl rand -base64 48 > /etc/sinstock/restic-password'
fi
sudo chown root:sinstock-backup /etc/sinstock/restic-password
sudo chmod 0640 /etc/sinstock/restic-password
```

Guardar a mesma senha fora da VM no gerenciador seguro. Novos arquivos de
segredo em `/etc/sinstock` devem continuar root:root 0600; não usar chmod/chown
recursivo para conceder acesso ao grupo.

Validar os acessos com a mesma identidade de usuário/grupo da unidade, sem ler
ou imprimir o conteúdo dos segredos. O comando deve terminar com status zero:

```sh
sudo -u sinstock-backup -g sinstock-backup -- sh -eu -c '
    test -x /etc/sinstock
    test ! -r /etc/sinstock
    test -r /etc/sinstock/restic-password
    test -s /etc/sinstock/restic-password
    test ! -w /etc/sinstock/restic-password
    test ! -r /etc/sinstock/app.env
    test ! -r /etc/sinstock/backup.env
    printf "%s\n" "Permissões do backup verificadas."
'
sudo stat -c '%U:%G %a %n' /etc/sinstock /etc/sinstock/app.env /etc/sinstock/backup.env /etc/sinstock/restic-password
```

O stat deve mostrar, respectivamente, root:sinstock-backup 710, root:root 600,
root:root 600 e root:sinstock-backup 640. Se SELinux impedir o acesso, investigar
as negações e a política aplicável; não desabilitar SELinux nem ampliar modos
como contorno. **Verificação Linux pendente nesta revisão:** o ambiente disponível
é Windows e não possui WSL instalado. Os comandos acima foram revisados, mas
não foram executados como sinstock-backup nem dentro do serviço systemd.

Inicializar uma única vez com essas variáveis (sem imprimi-las): `restic init`.
O script é executado por timer, não por shell sourcing de segredos. Para comandos
manuais, carregar EnvironmentFile por unidade transitória systemd, explicitando
o mesmo grupo da unidade persistente:

```sh
sudo systemd-run --wait --pipe --collect --uid=sinstock-backup --gid=sinstock-backup --property=EnvironmentFile=/etc/sinstock/backup.env /usr/bin/restic init
sudo install -m 644 deploy/systemd/sinstock-backup.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl start sinstock-backup.service
sudo systemctl enable --now sinstock-backup.timer
sudo systemctl list-timers sinstock-backup.timer
```

O dump usa `--single-transaction --triggers --routines`, preserva objetos e dados,
faz SHA-256/manifesto e normaliza somente o terminador inválido de SIGNAL na saída
do mysqldump, sem alterar triggers no banco. Senhas ficam no ambiente filho
MYSQL_PWD, nunca na linha de comando; usuários locais privilegiados podem ler
ambientes, por isso há conta isolada e permissões de SO. Não usar `set -x`.
Retenção externa: 7 diários + 4 semanais; local: cerca de 3 dias, removidos somente
depois de envio e verificação bem-sucedidos. Ajustar retenção ao volume real.
Monitorar tamanho antes de cada expansão: teto operacional 8 GB e requisições
<50.000/mês, compartilhados com o resto da conta. Restic check/prune também
consomem requisições; não executar verificação integral diária em bases grandes.
O timer falha se envio/check falhar: verificar journal diariamente e capacidade.
Não há alerta externo automático implementado. RPO inicial ~24h, sem PITR;
RTO depende do tamanho e de criar/repor a VM.

Ensaio periódico de recuperação (conta administrativa separada):

1. Baixar snapshot com `restic restore ID --target /var/backups/sinstock/recovery`,
   usando variáveis protegidas de backup; conferir `manifest.json` e SQL.
2. Com DATABASE_URL de uma instância de homologação e conta capaz de criar banco,
   executar `node backend/scripts/mysql-backup.cjs verify CAMINHO_DO_SNAPSHOT`.
   Ele cria **apenas** `sinstock_restore_UUID`, importa, redumpa, compara conteúdo
   e remove esse banco. O teste desta etapa confirmou a comparação com triggers.
3. Para recuperação real, manter serviço parado e importar em **outro banco vazio**,
   usando `mysql --defaults-extra-file=/run/mysql-restore.cnf --comments BANCO_NOVO < sinstock.sql`.
   Arquivo 0600 com [client], host local, usuário, senha e TLS conforme topologia;
   jamais usar `-pSENHA`. `--comments` preserva comentários executáveis das triggers.
4. Conferir tabelas, quatro triggers, FKs, CHECK, contagens, integrity check,
   `_prisma_migrations`, login e fluxos de estoque nesse banco. Rever DEFINER se
   restaurar em outro servidor, recriando a identidade e privilégios apropriados.
5. Só após aprovação operacional apontar DATABASE_URL do serviço ao banco validado,
   reiniciar e acompanhar saúde. Remover `/run/mysql-restore.cnf` após uso.

Segredos de configuração necessários à recuperação ficam no gerenciador externo,
não no Git ou no bucket em texto aberto. O SQL contém senhas hash, TOTP e dados
privados; manter criptografia. Não restaurar por cima do banco existente.

## Atualização, retorno e dados existentes

Preparar release em diretório novo sem trocar current. Instalar, gerar e testar;
parar aplicação e timer, obter backup externo validado. Rodar migrate deploy
com a conta de migração. Prune dev, trocar symlink current atomicamente, iniciar
uma instância e verificar saúde, login e SSE. Reativar timer. Preservar a release
anterior e anotar commit, versões, backup e migrações aplicadas.
Não atualizar diretamente no diretório ativo nem compilar em um restart.

Retorno de código: parar app, apontar current à release anterior e iniciar,
**somente se o schema continuar compatível**. Prisma não oferece downgrade
automático destas migrações. Se houver alteração incompatível, restaurar backup
em banco novo e usar a release correspondente, aceitando perda das escritas
posteriores ao backup; requer decisão do operador. Nunca desfazer DDL manualmente
sem plano revisado. Para migração de dados já existentes, fazer dump consistente
na origem, ensaiar restauração em banco novo e comparar versões/histórico Prisma.
Não aplicar o init a tabelas existentes; bases sem histórico Prisma exigem
baseline revisado. Nada disso foi executado sobre os dados existentes nesta etapa.

Antes de disponibilizar: ensaio Linux ARM64 completo, validação Caddy/systemd,
firewall, certificado, SMTP/entrega e recuperação externa. O relatório diferencia
esses passos pendentes dos testes já executados no Windows.
