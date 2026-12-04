# Dependências e exposição — 30/11/2026

Node escolhido: 24.21.0 LTS, npm 11.19.0; `.nvmrc`, engines e packageManager
registram isso. [Node 24 consta como LTS](https://nodejs.org/en/about/previous-releases).
Instalações futuras usam lockfiles e `npm ci`, nunca `npm update` em produção.

## Instalação

A falha anterior foi reproduzida: faltavam @emnapi/core@1.11.3 e
@emnapi/runtime@1.11.3 no lockfile. Havia cópias aninhadas sob o resolvedor
WASM opcional, mas a árvore exigida pelo npm não estava completa. A regeneração
do lockfile pelo npm 11.19.0 e resolução atual dentro das faixas declaradas
corrigiram a árvore; não houve edição manual de integridade nem uso de
`--legacy-peer-deps`, `--omit=optional` ou `audit fix --force`.

Prisma, cliente e adaptador foram alinhados e fixados em 7.10.1. O adaptador
anterior 7.10.0 fixava mariadb 3.4.5 vulnerável apesar do mariadb direto 3.5.x;
7.10.1 já fixa 3.5.4 corrigido. Não há override do driver.
Core, common e platform-express Nest resolveram para 11.2.12. Os módulos
config/schedule/axios/mapped-types na série 12 aceitam Nest 11 em seus peers.
`npm ls --depth=0` valida essa árvore; não se deve igualar os majors de módulos
com ciclos de versão independentes sem consultar os peers.

O CLI Prisma foi movido a devDependencies porque é ferramenta de geração e
migração. Ainda pode aparecer na auditoria omit=dev por ser peer opcional do
cliente; não classificamos isso como correção do alerta. A correção é o override
**restrito a @prisma/config → effect 3.22.5**, patch compatível na série 3,
que remove ReDoS do TemplateLiteral. Não foi usado Effect 4. Geração, migração
e testes de inicialização devem continuar cobrindo esse override até remoção
quando o Prisma trouxer a dependência corrigida.

## Auditoria e alcance

Antes: 20 ocorrências na árvore de produção (1 crítica, 12 altas, 7 moderadas).
Após atualizações e patch de Effect: conferir contagem final no
[relatório de validação](validacao-oracle.md). Ocorrências transitivas e pacotes
afetados por outro pacote são contados separadamente pelo npm; não equivalem
ao número de falhas independentes.

| Grupo corrigido | Alcance no sistema |
| --- | --- |
| proxy-addr | identificação de IP no Express e limites atrás do proxy; superfície relevante em produção |
| body-parser, qs | corpos/queries HTTP não confiáveis; superfície de DoS relevante |
| multer / platform-express | biblioteca do servidor; anexos atuais usam DTO/base64, mas não manter middleware vulnerável |
| mariadb e mysql2 | runtime Prisma e scripts administrativos; alertas de autenticação, TLS, SQL e memória relevantes |
| axios / follow-redirects | chamadas de integrações a serviços externos; redirecionamentos podem transportar dados |
| swagger / js-yaml | geração da documentação; desabilitada em produção, mantida atualizada |
| Prisma config / deepmerge-ts / effect | geração/migração, sem rota pública de configuração; builds ainda precisam de insumos confiáveis |
| brace-expansion / fast-uri | transitivas; não justificar mantê-las vulneráveis só por não haver chamada direta |
| nodemailer | recuperação e segundo fator por email; parser de destinatários é caminho relevante |

Os testes existentes exercitam autenticação, exports PDF/XLSX/CSV, fluxo de
estoque e interfaces. A configuração TLS não aceita query parameters no URL
nem `rejectUnauthorized:false`; remoto exige CA. Proxy confia somente nos
endereços exatos de loopback. A validação ponta a ponta do proxy depende de Linux.

## Alertas mantidos

**ExcelJS 4.4.0 → uuid 8.3.2**, moderado, duas ocorrências (exceljs e uuid),
[GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq).
O aviso afeta v3/v5/v6 com buffer externo/offset incorreto; ExcelJS usa
`require('uuid').v4()` sem buffer em cf-rule-ext-xform.js. O sistema gera XLSX
de registros do banco e não importa planilhas enviadas pelo usuário.
A condição específica do aviso não foi encontrada nesse caminho. Isso reduz
a exposição conhecida e não demonstra segurança geral do pacote.

O npm sugere downgrade para ExcelJS 3.4.0, incompatível com a meta de mudanças
pequenas e sem justificativa funcional. Alternativas: atualização oficial
ExcelJS que incorpore uuid corrigido ou override **somente no ExcelJS** para
uuid 11.1.1 (CommonJS), que exige validar todas as APIs usadas e fixtures de
planilhas. Não aplicar major transitivo sem essa avaliação; mantida a versão
para preservar os relatórios e documentada a aceitação pendente de risco.

Dependências de desenvolvimento também têm alertas moderados; não foram
confundidas com runtime nem corrigidas com majors à força. Só instalar/buildar
código confiável, remover ferramentas após gerar/migrar e repetir auditoria
periodicamente. A ausência de crítica/alta não cobre controle de acesso, falhas
de lógica, configuração, supply chain, exposição de segredos ou vulnerabilidades
ainda sem advisory.
