# AGENTS.md — SaaS Starter

## Escopo

Este repositório contém um template genérico e reutilizável para produtos SaaS:

- `Client/`: aplicação frontend.
- `Server/`: aplicação backend.

Antes de implementar uma tarefa, consulte o `README.md` do projeto afetado e os arquivos existentes. Priorize simplicidade, reutilização, legibilidade e alterações estritamente relacionadas ao escopo solicitado. Não adicione dependências sem uma necessidade justificada.

## Regras gerais

1. Preserve o caráter genérico do template; não introduza regras de um produto específico sem solicitação explícita.
2. Reutilize componentes e padrões existentes antes de criar novos.
3. Evite duplicação, abstrações prematuras e complexidade desnecessária.
4. Use TypeScript e mantenha contratos e interfaces claramente tipados.
5. Não altere arquivos não relacionados à tarefa.
6. Escreva textos visíveis, mensagens e descrições em português correto, com acentuação, ortografia e pontuação revisadas. Identificadores técnicos, URLs e chaves de contratos podem permanecer em ASCII.
7. Antes de concluir, execute as verificações relevantes de tipos, lint, testes e build; corrija os erros introduzidos pela alteração.
8. Informe de forma breve o que foi alterado e quais verificações foram executadas.

## Frontend — `Client/`

### Stack e estrutura

O frontend utiliza Next.js com App Router, React, TypeScript, React-Bootstrap e Bootstrap.

```text
src/
├── app/          # Rotas, páginas e layouts
│   └── rota/
│       ├── components/ # Componentes exclusivos da rota
│       └── page.tsx
├── components/
│   ├── ui/       # Componentes reutilizáveis
│   └── layout/   # Sidebar, header e layouts
├── config/       # Configurações da aplicação
├── mocks/        # Dados fictícios
├── hooks/        # Hooks reutilizáveis
├── util/         # Funções auxiliares e integrações reutilizáveis
├── styles/       # Estilos complementares
└── types/        # Tipagens compartilhadas
```

Crie diretórios apenas quando necessários. Não use `src/features`. Componentes exclusivos de uma página devem ficar em uma pasta `components/` ao lado da respectiva `page.tsx`; mantenha em `src/components/` apenas componentes compartilhados entre páginas.

### Desenvolvimento

- Use componentes funcionais, pequenos e com responsabilidades bem definidas.
- Use Client Components somente quando a interatividade exigir.
- Use o roteamento nativo do Next.js e mantenha rotas, menus e links válidos. A sidebar deve indicar a página ativa.
- Centralize máscaras em `src/util/mascaras.ts` e seus removedores em `src/util/removeMascaras.ts`; não replique máscaras nas páginas.
- Preserve estados consistentes de carregamento, erro, vazio e sucesso.
- Garanta responsividade e acessibilidade.

### Interface e estilos

React-Bootstrap é a biblioteca padrão. Priorize seus componentes nativos, mas personalize a interface para evitar a aparência padrão do Bootstrap. Use uma identidade moderna e profissional, preferencialmente com paleta clara, contrastes equilibrados, espaçamentos consistentes, bordas arredondadas e sombras sutis.

Mantenha `src/styles/cssGlobal.css` como fonte de variáveis CSS, paleta, tipografia, estilos globais, personalizações compartilhadas do Bootstrap e padrões visuais reutilizáveis. Importe-o no layout raiz depois dos estilos do Bootstrap. Use CSS Modules para estilos específicos e evite estilos inline ou valores visuais repetidos.

### Componentes compartilhados

- Use `<div className="audit-page">` como contêiner principal de novas `page.tsx`.
- Use `src/components/ui/DataTable.tsx` para tabelas. Estenda-o quando a necessidade puder ser compartilhada; não duplique paginação ou estruturas de tabela nas páginas.
- Use `src/components/ui/FormInput.tsx`, `FormSelect.tsx` e `FormCheckbox.tsx` para formulários. Preserve rótulos, textos auxiliares, erros e atributos de acessibilidade. Só use `Form.Control`, `Form.Select` ou `Form.Check` diretamente quando os componentes compartilhados não atenderem ao requisito.
- Use `src/components/ui/Loading.tsx` em requisições de API, escolhendo entre `inline`, `section` e `overlay` conforme a área afetada.
- Use `src/components/ui/FeedbackState.tsx` para sucesso ou erro após operações que alteram dados (`POST`, `PUT`, `PATCH` e `DELETE`). Em consultas `GET`, prefira `Loading` e estados inline para carregamento, erro e ausência de dados.
- Evite rolagem vertical na página. Quando necessário, limite a rolagem a uma área interna bem definida, mantendo ações essenciais visíveis.

### Fase 1

Enquanto o projeto estiver na Fase 1, use somente dados fictícios locais, centralizando conjuntos reutilizáveis em `src/mocks/`. Não implemente requisições HTTP, clientes de API, persistência, autenticação ou sessões reais, autorização, gerenciamento real de usuários, cobranças, pagamentos, integrações externas ou regras de negócio específicas. Simule operações quando necessário e mantenha os dados fáceis de substituir em fases futuras.

Todas as páginas da Fase 1 devem ser navegáveis. Botões demonstrativos devem produzir uma interação visual coerente sem depender de autenticação real.

### Validação do frontend

Além das regras gerais, confirme que as rotas alteradas são acessíveis, que a interface responde corretamente em diferentes tamanhos de tela e que não restaram imports, arquivos ou componentes desnecessários.

## Backend — `Server/`

### Stack e arquitetura

O backend utiliza Node.js, NestJS, TypeScript, PostgreSQL com `pg` e Jest. Siga a organização modular padrão do NestJS. Não introduza DDD, Clean Architecture, Use Cases, Entities ou contratos de repositório sem necessidade explicitamente aprovada.

```text
src/
├── modules/
│   └── example/
│       ├── dto/
│       │   └── create-example.dto.ts
│       ├── example.controller.ts
│       ├── example.service.ts
│       └── example.module.ts
├── middleware/
├── shared/
│   └── infrastructure/
├── util/
└── main.ts
```

- Controllers recebem requisições, extraem parâmetros, chamam Services e montam respostas HTTP. Devem permanecer simples e sem SQL.
- Services concentram validações, regras da funcionalidade e acesso ao banco.
- Modules registram Controllers, Services e dependências. Registre cada módulo novo no módulo responsável pela aplicação.
- DTOs definem formatos de entrada e saída.
- `shared/` contém infraestrutura realmente compartilhada; `middleware/` contém comportamentos HTTP anteriores às rotas.
- Use a injeção de dependências do NestJS e evite dependências circulares.

### Utilities

Cada utility deve ter uma pasta própria em `src/util/`, por exemplo `src/util/jwt/jwt.ts`. Use sempre `src/util/criar-log/criar-log.ts` para registrar ações que alterem dados no banco.

### Banco de dados e migrations

#### Acesso de leitura ao banco de desenvolvimento

Antes de implementar mudanças que envolvam persistência, use `CODEX_DATABASE_URL` para consultar o catálogo do PostgreSQL de desenvolvimento em uma transação somente leitura. Confira tabelas, colunas, tipos, relacionamentos, índices e constraints relevantes. Compare a estrutura encontrada com os models e as migrations versionadas. Não presuma a existência de tabelas ou colunas.

Não execute `INSERT`, `UPDATE`, `DELETE`, `DROP`, `TRUNCATE` ou `ALTER` diretamente no banco. Mudanças estruturais devem passar exclusivamente por migrations versionadas e aprovadas pelo usuário.

Consulte dados pessoais ou sensíveis apenas quando indispensável à tarefa. Nunca exponha a URL de conexão ou outras credenciais em logs ou respostas. Se o acesso estiver indisponível, informe ao usuário o impedimento e a parte da validação que ficou pendente.

- Use o `postgresPool` centralizado em `src/shared/infrastructure/database/postgres/`.
- Use parâmetros posicionais (`$1`, `$2`, etc.) em todas as consultas. Nunca concatene valores externos em SQL.
- Use variáveis de ambiente para conexão e dados sensíveis.
- Use transações quando uma operação exigir consistência entre múltiplas alterações.
- Evite consultas duplicadas e acessos desnecessários.
- Não exponha ao cliente erros ou detalhes internos do PostgreSQL.

Migrations ficam em `docs/migration/`. Cada tabela deve ter seu arquivo SQL e toda alteração estrutural deve possuir uma migration. Não altere migrations já aplicadas em ambientes compartilhados. Mantenha tipos, índices e constraints alinhados ao código e execute o arquivo de chaves estrangeiras após a criação das tabelas.

### APIs, autenticação e erros

- Use Controllers do NestJS para endpoints REST, valide todas as entradas e escolha códigos HTTP adequados.
- Padronize respostas com `createApiResponse`.
- Ao responder manualmente, use `return response` na mesma instrução que chama `status` e `json`.
- Em cada `catch` de Controller, trate explicitamente as exceções esperadas pela rota e seus códigos, como `400` para `BadRequestException`, `404` para `NotFoundException` e `409` para `ConflictException`.
- Após os casos esperados, retorne `500` com mensagem genérica em português. Nunca exponha mensagens internas, stack traces ou detalhes do banco.
- Não use um tratador genérico compartilhado se ele puder associar à rota exceções que a operação não produz; mantenha o tratamento específico visível no `catch`.
- Use o usuário autenticado pelo JWT para auditoria; não aceite livremente esse identificador do cliente.
- O payload JWT padrão contém `usuarioid` numérico, `datalogin` em ISO e `organizacaoid` numérico. Não use `sub`.
- Proteja rotas privadas com o middleware JWT e nunca exponha ou registre senhas, tokens, credenciais ou outros dados sensíveis. Não armazene senhas em texto puro.

### Código e testes

- Use nomes claros e responsabilidades bem definidas; evite funções, classes e módulos excessivamente grandes.
- Toda função, método ou rota deve ter, imediatamente antes da declaração, um comentário breve que explique sua finalidade, parâmetros e retorno. Evite comentários que apenas repitam o código.
- Mantenha somente o teste Jest dedicado ao preenchimento das variáveis globais obrigatórias. O teste lê `.env` quando presente e `.env.dev` nos demais casos.
- Não adicione testes funcionais, unitários, de Controller, Service, utility, middleware ou E2E sem uma nova decisão explícita do projeto.

### Validação do backend

Além das regras gerais, confirme que os módulos seguem o padrão NestJS e que alterações estruturais no banco possuem migrations. Execute os testes relevantes e remova imports ou código desnecessário.

## Princípio fundamental

O SaaS Starter deve permanecer uma fundação reutilizável, simples, organizada, extensível e visualmente consistente, com backend modular alinhado aos padrões do NestJS e sem camadas arquiteturais desnecessárias.
