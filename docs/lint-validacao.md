# Lint — correção e validação em 30/11/2026

Trabalho local em `chore/oracle-always-free`, a partir de `fa6d798`.
A árvore estava limpa. Não foram encontrados AGENTS.md aplicáveis nos locais
consultados. Não houve atualização de dependências, mudança de configuração do
ESLint/TypeScript/Jest, exclusão de arquivos da análise ou adição de supressões.
O diff permanece sem commit, push, merge ou deploy.

## Antes, depois e comparação com develop

| Estado | Erros | Avisos |
| --- | ---: | ---: |
| Branch antes das correções | 205 | 6 |
| develop `ea563d4`, checkout isolado, mesmas ferramentas | 206 | 7 |
| Branch após as correções | 0 | 0 |

O resultado inicial foi registrado por ESLint JSON em `.tmp/lint-initial.json`.
Foram encontrados 211 diagnósticos em 65 arquivos. Todos esses arquivos tinham
conteúdo idêntico ao de develop antes destas correções.

Para conferir a execução, foi criado um worktree separado em detached HEAD para
develop, sem trocar a branch nem restaurar arquivos da árvore atual. A análise
utilizou as mesmas versões já instaladas de ESLint/TypeScript/Prisma para isolar
a diferença de fontes. Não foi executado npm ci com o lockfile antigo de develop;
portanto essa comparação não representa uma reinstalação daquele ambiente.

Os **211 diagnósticos iniciais coincidiram** com os de develop por arquivo,
regra, linha, coluna, mensagem e severidade. Nenhum diagnóstico era exclusivo
da preparação Oracle. Develop ainda apontou `unbound-method` no teste de email
e `no-floating-promises` no bootstrap, já corrigidos na etapa de hospedagem.
O checkout temporário foi removido após verificar que estava limpo; seu relatório
continua em `.tmp/lint-develop.json`, ignorado pelo Git.

## Regras e causas corrigidas

| Regra/diagnóstico inicial | Ocorrências | Correção |
| --- | ---: | --- |
| prettier/prettier | 85 | somente autofix de layout, com revisão de diff |
| no-unsafe-assignment | 41 | filtros Prisma reais, retornos definidos, JSON validado e HTTP unknown |
| no-unsafe-member-access | 58 | requests tipados e narrowing de objetos/valores externos |
| no-unused-vars | 6 | perfil público explícito sem variáveis descartadas e catch sem binding não utilizado |
| no-unsafe-return | 3 | tipos de retorno reais e valores desconhecidos validados |
| no-unsafe-argument | 5 | sujeito JWT numérico, perfil e identificador de usuário tipados |
| no-unsafe-call | 5 | API pdfmake tipada pelos tipos instalados |
| no-base-to-string | 3 | tratamento explícito dos valores decimais sem mudar cálculos |
| no-require-imports | 1 | import do módulo pdfmake |
| no-useless-escape | 1 | expressão regular de limpeza do CNPJ equivalente |
| no-unnecessary-type-assertion | 1 | leitura segura da primeira chave de cache sem assertion |
| restrict-plus-operands | 1 | Decimal convertido explicitamente no texto da notificação |
| diretiva eslint-disable obsoleta | 1 | removida a supressão já existente no serviço PDF |

Não foi necessário acrescentar `void` nem converter operações para execução
independente. A gravação adicional do interceptor de auditoria continua tendo
seu `.catch`, e a fila de geocodificação preserva espera, tratamento de rejeição,
limite de concorrência, cache e limpeza. A análise inicial desta branch já não
tinha ocorrência de `no-floating-promises`.

Mudanças relevantes:

- JWT e pré-autenticação recebem `unknown`; recusam payload não objeto e
  preservam as verificações de subject inteiro, conta ativa, versão de sessão,
  pré-autenticação e MFA. O tipo do usuário vem do retorno real da estratégia.
- O perfil público lista os mesmos campos retornados anteriormente, sem hash,
  segredo TOTP, tokens temporários ou versão interna de autenticação.
- DTOs leem o campo original para transformar booleanos. `false` textual não
  passa a `true` pela conversão implícita; valores inválidos continuam sujeitos
  aos validadores de runtime existentes.
- ViaCEP/Nominatim são tratados como dados desconhecidos: os campos são
  verificados antes de leitura. Payloads CEP inválidos geram erro controlado;
  geocodificação indisponível mantém `{ lat: null, lon: null }`.
- Filtros usam `Prisma.LogAuditoriaEstoqueWhereInput` e
  `Prisma.saldos_estoqueWhereInput`; chamados usam o modelo gerado.
- Dados de auditoria desconhecidos conservam a serialização JSON de Date,
  Decimal e campos opcionais, validando o resultado. O DTO de ajuste de lote
  contém apenas os campos primitivos já validados e é copiado diretamente.
- PDF usa `pdfmake` e `TDocumentDefinitions` instalados. Foram preservados
  fontes, conteúdo, layout e bloqueios de acesso local/URL.
- A representação de quantidades no log distingue Decimal, DecimalJsLike e
  valores primitivos; strings e números mantêm sua representação. Nenhuma
  operação de cálculo, reserva ou transação foi alterada.
- O tratamento idempotente de `P2002` conserva a comparação por código, com
  verificação do objeto antes do acesso.

## Validações executadas

Ambiente: Windows x64, Node 24.21.0, npm 11.19.0, MySQL 8.4 local e navegador
de testes. No Windows, `npm.cmd` executa os mesmos scripts solicitados.

| Comando | Resultado |
| --- | --- |
| ESLint JSON inicial | 205 erros, 6 avisos |
| ESLint JSON em develop isolado | 206 erros, 7 avisos; 211 diagnósticos coincidentes |
| eslint backend/src/**/*.ts --fix --fix-type layout | correções de formatação revisadas por grupo |
| npm run lint -- --max-warnings=0 | PASSOU: zero erros e zero avisos |
| npm run typecheck | PASSOU |
| npm run build:release | PASSOU: Prisma 7.10.1, 13 folhas CSS e build Nest |
| npm test -- --runInBand | PASSOU: 16 suítes, 131 testes |
| npm run check:architecture | PASSOU: 5 testes |
| npm run check:frontend | PASSOU: 13 folhas CSS, 266 referências em 16 páginas |
| npm run test:auth | PASSOU: 6 testes |
| npm run test:stock | PASSOU: 33 testes |
| npm run test:deployment | PASSOU: migrações, bootstrap concorrente, login, inicialização e restauração |
| git diff --check | PASSOU |

Falhas intermediárias foram corrigidas antes do resultado final: o tipo
DecimalJsLike não aceita ser passado diretamente ao construtor Decimal, então
foi utilizado seu método real; e o novo teste HTTP inicialmente tentou carregar
um módulo Nest ESM no Jest CommonJS, resolvido pelo mock da fronteira HTTP.
Não foram alteradas configurações ou dependências para contornar esses erros.
Ao limpar os assets recompostos, o checkout Windows converteu duas licenças
ZXing para CRLF e a verificação byte a byte do front as sinalizou. As licenças
foram novamente copiadas dos pacotes instalados com os finais de linha
originais; não há diferença de conteúdo versionado nem alteração do verificador.

Os 21 testes novos cobrem payloads JWT malformados, CEP/geocodificação com
respostas válidas e inválidas, cache, falha HTTP e serialização de auditoria.
As chamadas HTTP desses testes são mocks e não acessam serviços externos.

As integrações usaram bancos aleatórios descartáveis `sinstock_test_*` e
`sinstock_restore_*`, com limpeza ao final. O banco existente não foi migrado,
reinicializado ou usado para gravar dados de teste. SMTP permaneceu isolado,
sem envio de email real. Os ajustes de produção, dependências, migrações,
scripts administrativos e arquivos em deploy não foram alterados.

## Arquivos e pendências

Alterações de tipagem/runtime e testes:

- `backend/src/auditoria/auditoria.service.ts` e
  `auditoria/interceptors/audit-estoque.interceptor.ts`.
- `backend/src/auth/auth.service.ts`, `auth/decorators/current-user.decorator.ts`,
  `auth/guards/roles.guard.ts`, `auth/strategies/jwt.strategy.ts`,
  `auth/strategies/pre-auth.strategy.ts`, `auth/session-security.spec.ts`.
- `backend/src/chamados/chamados.service.ts`, `chamados/dto/criar-chamado.dto.ts`.
- `backend/src/common/boolean.transform.ts`, `common/object.ts`, `common/json.ts`,
  `common/json.spec.ts`, `common/services/pdf.service.ts`,
  `common/services/stock.service.ts`.
- `backend/src/configuracoes/dto/settings.dto.ts`, `filiais/filiais.service.ts`.
- `backend/src/fornecedores/dto/create-fornecedor.dto.ts`,
  `fornecedores/dto/filtro-fornecedores.dto.ts`, `fornecedores/fornecedores.service.ts`.
- `backend/src/integracoes/integracoes.service.ts`, `integracoes/integracoes.service.spec.ts`.
- `backend/src/notas-fiscais-entrada/notas-fiscais-entrada.service.ts`,
  `notificacoes/dto/filtro-notificacoes.dto.ts`, `notificacoes/notificacoes.service.ts`.
- `backend/src/produtos/dto/create-produto.dto.ts`, `produtos/dto/filtro-produtos.dto.ts`.
- `backend/src/saldos-estoque/saldos-estoque.service.ts`,
  `usuario/dto/update-user.dto.ts`, `usuario/users.controller.ts`.
- Documentação: este relatório e referência de atualização em `docs/validacao-oracle.md`.

Os demais arquivos do diff têm somente formatação: módulos Nest, decorators e
DTOs, além dos serviços de categorias/clientes/Excel e filtro de exceções.
O diff completo pode ser listado por `git diff --name-only` e
`git ls-files --others --exclude-standard`. Assets recompostos sem mudança de
conteúdo foram restaurados para evitar ruído de finais de linha.

**Nenhuma pendência para o objetivo de lint.** As pendências operacionais de
Linux ARM64, HTTPS, SMTP e backup externo registradas na preparação Oracle
continuam fora desta validação local; lint limpo não substitui esses ensaios.
