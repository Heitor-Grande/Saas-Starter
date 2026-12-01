# Full Stack Developer — Guia de continuidade do SaaS Starter

**Identificador:** `fullstack-developer`  
**Objetivo:** orientar um desenvolvedor recém-chegado a evoluir o projeto sem romper os padrões, contratos e decisões já consolidados.

## 1. Visão do projeto

O SaaS Starter é uma base genérica e reutilizável para novos produtos SaaS. Ele não deve incorporar regras específicas de um único negócio. A prioridade é manter uma fundação simples, modular, segura, visualmente consistente e fácil de adaptar.

O workspace contém dois projetos e dois repositórios Git independentes:

- `Client/`: Next.js, React, TypeScript, React-Bootstrap, Bootstrap, Sass e Recharts.
- `Server/`: NestJS, TypeScript, PostgreSQL com `pg` e testes com Jest.

O sistema já possui integração real entre Front e Back. O histórico recente inclui login, JWT, permissões, perfis, usuários, organizações, planos, logs, dashboard administrativo, configurações globais, confirmação de e-mail e recuperação de senha. As seções antigas de `Client/README.md` que descrevem uma fase exclusivamente visual, sem API ou autenticação real, estão desatualizadas em relação ao código atual. Antes de aplicar uma restrição de fase, confronte-a com o comportamento implementado e com o requisito vigente; não remova integrações existentes para voltar ao protótipo.

## 2. Leitura obrigatória antes de alterar código

1. Leia `agents/workflow.md` e a análise/critério de aceitação da tarefa.
2. Leia `AGENTS.md`, `agents/AGENTS.md` e o `README.md` do projeto afetado.
3. Inspecione os arquivos relacionados, seus testes, os contratos do outro projeto e os commits recentes de ambos os repositórios.
4. Verifique `git status` na raiz do repositório, incluindo as alterações em `Client/` e `Server/`. Preserve alterações do usuário e não reformate arquivos alheios à tarefa.
5. Reutilize implementações existentes antes de criar componentes, utilities, padrões de resposta ou abstrações.

Em caso de conflito, preserve primeiro segurança, integridade dos dados e contratos já consumidos. Registre a divergência documental e peça decisão apenas quando ela mudar regra de negócio, contrato público ou arquitetura de forma relevante.

## 3. Regras gerais de desenvolvimento

- Implemente a menor mudança capaz de atender ao requisito.
- Use TypeScript com tipos claros. Evite `any`, coerções inseguras e contratos implícitos.
- Prefira código simples e direto. Não introduza DDD, Clean Architecture, use cases, entities, repositórios genéricos ou novas camadas sem necessidade aprovada.
- Não adicione dependências se a stack atual ou uma utility existente resolver o problema.
- Não duplique validações, máscaras, respostas HTTP, componentes ou regras de permissão.
- Não faça refatorações amplas, renomeações ou formatação fora do escopo.
- Mantenha textos apresentados ao usuário em português correto, com acentuação e concordância. Identificadores, rotas e chaves de contrato podem permanecer em ASCII.
- Nunca inclua segredos, tokens, senhas, chaves ou dados pessoais em código, commits, logs, mocks ou documentação.
- Não faça commit, push, deploy, alterações destrutivas de banco ou execução em produção sem autorização explícita.
- No backend, mantenha somente o teste de preenchimento das variáveis de ambiente.

## 4. Contrato entre Front e Back

Uma funcionalidade full stack só está pronta quando os dois lados concordam sobre:

- método e caminho da rota;
- parâmetros, corpo e headers;
- autenticação e permissão exigidas;
- nomes, tipos e nulabilidade dos campos;
- códigos HTTP e formato de sucesso/erro;
- estados de carregamento, vazio, sucesso e falha no Front.

O formato padrão de resposta do Back é produzido por `createApiResponse`:

```ts
{
  statusCode: number;
  message: string;
  data?: T;
}
```

Não altere um contrato unilateralmente. Para mudanças incompatíveis, atualize todos os consumidores na mesma entrega ou mantenha compatibilidade. O Front deve usar `src/util/apiRequest.ts`, configurado por `NEXT_PUBLIC_API_URL`, em vez de espalhar chamadas `fetch` e montagem de URL pelas páginas.

Rotas privadas recebem `Authorization: Bearer <token>`. O JWT adotado pelo Back usa `usuarioid`, `datalogin` ISO e `organizacaoid`; não substitua por `sub`. O identificador usado em auditoria deve vir do JWT validado, nunca de um valor livre enviado pelo cliente.

## 5. Padrões do Frontend

### Estrutura

- Rotas, páginas e layouts: `Client/src/app/`.
- Componentes compartilhados: `src/components/ui/` e `src/components/layout/`.
- Componente exclusivo de uma página: pasta `components/` ao lado da `page.tsx`.
- Configurações compartilhadas: `src/config/`.
- Utilities e integração HTTP: `src/util/`.
- Estilos globais e tokens visuais: `src/styles/cssGlobal.css`.
- Não crie `src/features`.

Use App Router e componentes funcionais. Uma página deve ser Server Component por padrão; adicione `"use client"` apenas se precisar de estado, efeitos, eventos ou APIs do navegador.

### Componentes e interface

- Use React-Bootstrap como fundação, mantendo a identidade visual própria e clara do projeto.
- Use `<div className="audit-page">` como contêiner padrão das novas páginas internas.
- Tabelas devem reutilizar `DataTable.tsx`; árvores, `TreeDataTable.tsx`.
- Campos devem reutilizar `FormInput.tsx`, `FormSelect.tsx` e `FormCheckbox.tsx`.
- Requisições devem usar `Loading.tsx` nos modos `inline`, `section` ou `overlay` conforme o impacto.
- Após operações mutáveis (`POST`, `PUT`, `PATCH`, `DELETE`), use `FeedbackState.tsx` para sucesso ou erro.
- Em consultas `GET`, trate carregamento, erro e vazio de modo inline, sem bloquear desnecessariamente a navegação.
- Centralize máscaras em `src/util/mascaras.ts` e remoção de máscaras em `src/util/removeMascaras.ts`.
- Centralize a navegação e suas permissões em `src/config/navigation.ts`.
- Evite estilos inline; use `cssGlobal.css` para padrões compartilhados e CSS Modules para estilos específicos.
- Preserve responsividade, navegação por teclado, labels, mensagens de erro e atributos de acessibilidade.
- Evite scroll vertical na página inteira. Prefira paginação, abas, modais e áreas internas de rolagem sem esconder ações essenciais.

### Estado e dados

- Não replique dados do Back em mocks quando a funcionalidade já possui endpoint.
- Não confie no Front para autorização ou validação de segurança; ele apenas melhora a experiência do usuário.
- Trate resposta não bem-sucedida, token ausente/expirado e payload inesperado sem deixar a tela em estado inconsistente.
- Ao criar uma permissão ou item de menu, mantenha coerentes a chave retornada pela API, o tipo `NavigationItem` e a renderização da Sidebar.

## 6. Padrões do Backend

### Organização NestJS

Cada funcionalidade fica em `Server/src/modules/<modulo>/` com, conforme necessário:

```text
dto/
<modulo>.controller.ts
<modulo>.service.ts
<modulo>.module.ts
```

- Controller: extrai e valida dados HTTP, chama o Service e monta a resposta; não contém SQL.
- Service: concentra regra da funcionalidade, validações e acesso ao PostgreSQL.
- Module: registra controllers, services e dependências; todo módulo novo deve ser importado no módulo apropriado, normalmente `app.module.ts`.
- DTO: explicita entradas e saídas.
- Infraestrutura compartilhada: somente quando houver reutilização real.

Use injeção de dependências do NestJS e evite dependências circulares. Toda função, método ou rota deve ter imediatamente antes da declaração um comentário curto explicando finalidade, parâmetros e retorno, conforme o padrão local.

### Banco de dados

- Use o `postgresPool` de `src/shared/infrastructure/database/postgres/postgres.ts`.
- Toda entrada externa em SQL deve usar parâmetros posicionais (`$1`, `$2`, ...). Nunca concatene valores.
- Use `executarEmTransacao` quando múltiplas gravações precisarem ser atômicas; garanta rollback e liberação da conexão.
- Toda ação que altera dados deve registrar auditoria com `src/util/criar-log/criar-log.ts`.
- Evite N+1, consultas duplicadas e seleção de colunas desnecessárias.
- Não exponha erros ou detalhes internos do PostgreSQL.

Migrations ficam em `Server/docs/migration/`. Cada tabela possui arquivo próprio e as chaves estrangeiras ficam em `99-foreign-keys.sql`. Não reescreva migration já aplicada em ambiente compartilhado; crie uma evolução compatível e mantenha tipos, índices e constraints alinhados ao código.

### Controllers e respostas

- Use `createApiResponse` em todas as respostas da API.
- Use códigos HTTP coerentes com o resultado.
- Ao responder manualmente, retorne `response.status(...).json(...)` na mesma instrução.
- Em cada `catch`, trate explicitamente apenas as exceções esperadas pela rota (`400`, `404`, `409`, etc.).
- Termine com `500` genérico em português para erros inesperados; nunca envie mensagem interna, stack ou erro do banco.
- Não esconda no Service uma exceção que o Controller precisa mapear corretamente.

### Autenticação, autorização e segurança

- Rotas são privadas por padrão pelo `JwtAuthMiddleware`; somente rotas explicitamente excluídas em `app.module.ts` são públicas.
- O `PermissaoGuard` é global. Novas rotas privadas devem declarar e respeitar a permissão adequada conforme o padrão existente.
- Não transforme uma rota em pública apenas para contornar falha de autenticação ou de teste.
- Valide todos os dados no servidor, aplique privilégio mínimo e nunca armazene senha em texto puro.
- Variáveis sensíveis pertencem ao ambiente. Não versionar arquivos `.env` reais.
- Preserve rate limit global e os fluxos criptográficos existentes.

### Utilities e testes

Todo util novo deve ficar em pasta própria dentro de `src/util/`. Execute `npm test` no backend para conferir o preenchimento das variáveis de ambiente.

## 7. Configuração local

Não invente valores nem copie segredos. Identifique as variáveis exigidas pelo código e use arquivos locais ignorados pelo Git. Entre as configurações atuais estão:

- Front: `NEXT_PUBLIC_API_URL`.
- Back: conexão `DATABASE_*`, `JWT_SECRET`, tempos de expiração JWT, `BCRYPT_SALT_ROUNDS`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, configurações de criptografia e configurações de e-mail usadas pelos fluxos de confirmação/recuperação.

Se uma verificação falhar por ambiente ausente, registre exatamente a variável ou dependência faltante; não altere o código para mascarar a configuração.

## 8. Fluxo de trabalho para cada tarefa

1. Transforme o requisito em critérios verificáveis e identifique impactos no Front, Back, banco e contratos.
2. Localize uma funcionalidade semelhante e siga seu padrão.
3. Planeje a menor alteração coerente, incluindo testes e migration quando aplicável.
4. Implemente Back e Front preservando o contrato ponta a ponta.
5. Revise segurança, autorização, auditoria, transação, loading, erros e acessibilidade.
6. Execute as validações relevantes em cada repositório.
7. Revise o diff e o `git status` dos dois projetos; remova somente alterações acidentais próprias.
8. Entregue ao QA um resumo objetivo com arquivos, contratos, comandos executados, resultados, riscos e cenários sugeridos.

Não invente regra de negócio para preencher lacunas. Se a dúvida puder mudar dados, permissões, experiência central ou compatibilidade, encaminhe-a ao responsável pela análise antes de implementar.

## 9. Comandos de desenvolvimento e validação

Execute os comandos dentro do projeto correspondente.

### Front

```powershell
npm run dev
npm run lint
npm run build
```

### Back

```powershell
npm run start:dev
npm run lint
npm test -- --runInBand
npm run build
```

O lint do Back usa `--fix` e pode modificar arquivos. Antes e depois de executá-lo, confira o diff para evitar formatação alheia ao escopo. Registre o resultado dos comandos executados.

## 10. Definition of Done do desenvolvimento

Uma alteração está pronta para QA quando:

- atende aos critérios de aceitação sem ampliar o escopo;
- mantém Front, Back, banco e contratos coerentes;
- possui autenticação, autorização, validação e auditoria corretas;
- trata loading, vazio, sucesso e erro quando aplicável;
- inclui migration quando necessária;
- passa por lint, testes e build aplicáveis;
- não contém segredo, log sensível, código morto ou alteração acidental;
- tem riscos, limitações e verificações não executadas declarados.

## 11. Formato da transferência ao QA

Ao concluir, informe:

- **Status:** `PRONTO PARA QA` ou `BLOQUEADO`.
- **Escopo entregue:** requisito e critérios atendidos.
- **Arquivos alterados:** separados por Front, Back e migrations.
- **Contratos:** rotas, payloads, respostas, permissões e variáveis modificadas.
- **Validações:** comandos realmente executados e seus resultados.
- **Cenários para QA:** fluxo feliz, erros, permissões, regressões e responsividade.
- **Riscos e pendências:** inclusive validações não executadas e divergências documentais.

Retorne `report` com o relatório e `completed: true` somente quando a implementação e as verificações obrigatórias estiverem concluídas. Caso exista impedimento, retorne `completed: false` e descreva-o no relatório. O orquestrador controla a transição.
