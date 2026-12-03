# SaaS Starter — Backend

## Visão geral

O SaaS Starter Backend é uma base genérica e reutilizável para aplicações SaaS, construída com NestJS e TypeScript.

O objetivo é oferecer uma estrutura simples, organizada e preparada para expansão sem adicionar camadas arquiteturais antes que elas sejam necessárias.

## Tecnologias

- Node.js
- NestJS
- TypeScript
- PostgreSQL
- `pg`
- Jest

## Arquitetura

O projeto utiliza a organização modular padrão do NestJS.

Cada funcionalidade deve possuir seu próprio diretório em `src/modules/`, contendo Controller, Service, Module e DTOs.

```text
modules/
└── example/
    ├── dto/
    ├── example.controller.ts
    ├── example.service.ts
    └── example.module.ts
```

- Controllers tratam requisições e respostas HTTP.
- Services concentram validações, regras da funcionalidade e acesso aos dados.
- Modules registram as dependências da funcionalidade.
- DTOs definem os formatos de entrada e saída.
- Recursos compartilhados permanecem em `src/shared/`.

## Princípios de desenvolvimento

- Manter módulos independentes e com responsabilidades claras.
- Utilizar injeção de dependências do NestJS.
- Priorizar código legível, testável e de fácil manutenção.
- Evitar abstrações e camadas sem necessidade real.
- Utilizar consultas PostgreSQL parametrizadas.
- Manter o backend independente do frontend.

## Organização e modularidade

Novas funcionalidades devem seguir o padrão NestJS já utilizado em `src/modules/permissoes/`.

Execute `npm test` para verificar se as variáveis globais obrigatórias estão preenchidas. O teste usa `.env` quando presente e `.env.dev` nos demais casos. As falhas listam apenas os nomes das variáveis.

As regras detalhadas estão em [agents/AGENTS.md](../agents/AGENTS.md).

### Instalação do banco de dados

Para um banco vazio, use apenas os arquivos SQL de [docs/migration/base](docs/migration/base), em ordem numérica, com `99-foreign-keys.sql` por último. A base consolida o schema até a migration 20. Planos, perfis, permissões, vínculos e a configuração global padrão são inseridos nos arquivos que criam suas respectivas tabelas.

Em um banco existente, use apenas as migrations históricas pendentes em [docs/migration](docs/migration). A base consolidada é destinada a instalações novas.

### Geração de mensalidades Pix

Em bancos existentes, a migration `11-faturamento-pix.sql` registra a competência inicial das organizações Pix com base na data de implantação em São Paulo. A migration `12-planos-valor-positivo.sql` exige planos com valor positivo.

O backend verifica as competências elegíveis ao iniciar e após o intervalo definido em **Configurações Globais → Pix**, com padrão de 60 segundos após cada ciclo. O cadastro Pix gera a primeira mensalidade no próprio mês para permitir o pagamento imediato. As mensalidades seguintes vencem no dia do cadastro, limitado ao último dia de cada mês, e são geradas cinco dias antes, inclusive quando essa data cai no mês anterior. A rotina recupera competências faltantes desde a competência inicial cadastrada e preserva os vencimentos das mensalidades já emitidas.

Em bancos existentes, aplique as migrations aprovadas `19-calendario-e-aviso-mensalidades-pix.sql` e `20-intervalos-faturamento-pix.sql` após a migration 18 e antes de iniciar esta versão. Cada nova mensalidade em aberto fica pendente de aviso ao usuário responsável pela organização. O backend usa o SMTP das Configurações Globais, consome o aviso antes de enviar e registra falhas no log, sem reenvio automático.

Configure `MERCADO_PAGO_ACCESS_TOKEN` no ambiente do backend. `MERCADO_PAGO_BASE_URL` aponta para `https://api.mercadopago.com` por padrão. Use credenciais de teste para homologação.

A migration `13-sincronizacao-reembolsos-pix.sql` habilita o registro dos reembolsos feitos no Mercado Pago. A atualização afeta apenas o histórico de pagamentos. A quitação e o acesso à organização são preservados.

Aplique a migration aprovada `18-webhook-pix.sql` depois das migrations de faturamento e da configuração global. Ela remove os campos usados pelas rotinas periódicas de pagamento e reembolso.

### Webhook do Mercado Pago

No painel da integração, habilite o evento **Order (Mercado Pago)** e cadastre a URL pública HTTPS terminada em `/webhooks/mercado-pago`. Configure a assinatura secreta do ambiente correspondente em `MERCADO_PAGO_WEBHOOK_KEY`. Em desenvolvimento, um túnel HTTPS pode encaminhar o webhook para o backend HTTP local. Use o ambiente de teste do painel para simular uma notificação com o ID de uma Order de teste.

O webhook valida a assinatura, consulta a Order pela API e aplica seu estado em uma transação. Uma falha no processamento devolve HTTP 503 para permitir o reenvio pelo Mercado Pago. Reembolsos alteram o histórico e preservam a quitação. Para recuperar notificações de Orders já conhecidas durante a transição, use o reenvio na aba Webhooks da integração, quando disponível.

`GET /pagamentos` lista o estado persistido das mensalidades da organização autenticada. A tela usa essa rota ao abrir e durante a espera pela confirmação de um Pix válido, no intervalo definido em **Configurações Globais → Pix**, com padrão de 5 segundos. `POST /pagamentos/:id/pix` solicita a emissão do Pix. `POST /pagamentos/ativacao/pix` prepara a primeira mensalidade para uma organização Pix pendente que ainda não a recebeu.

## Objetivo final

Construir uma fundação backend modular, simples e reutilizável, permitindo a evolução de diferentes produtos SaaS sem comprometer a manutenção do projeto.
