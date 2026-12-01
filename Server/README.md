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

### Geração de mensalidades Pix

Para habilitar a geração, aplique em ordem as migrations aprovadas `11-faturamento-pix.sql` e `12-planos-valor-positivo.sql` antes de iniciar esta versão. A primeira migration registra a competência inicial das organizações Pix existentes com base na data de implantação em São Paulo.

O backend verifica as competências elegíveis ao iniciar e a cada minuto. A rotina recupera competências perdidas desde a competência inicial da organização. Novos cadastros Pix geram a primeira mensalidade na transação do cadastro para permitir pagamento imediato e mantêm a competência e o vencimento calculados pelo calendário. A criação da mensalidade não chama o Mercado Pago.

Configure `MERCADO_PAGO_ACCESS_TOKEN` no ambiente do backend. `MERCADO_PAGO_BASE_URL` aponta para `https://api.mercadopago.com` por padrão. Use credenciais de teste para homologação.

A migration `13-sincronizacao-reembolsos-pix.sql` habilita o registro dos reembolsos feitos no Mercado Pago. A atualização afeta apenas o histórico de pagamentos. A quitação e o acesso à organização são preservados.

Após a migration `14-intervalos-polling-pix.sql`, use **Configurações Globais → Pagamentos** para definir em minutos os intervalos de atualização da tela, confirmação de Pix e sincronização de reembolsos. Os padrões são de um minuto. Use 720 minutos para 12 horas. O backend reavalia a configuração sem reiniciar, e a tela recebe o valor atualizado na próxima consulta.

`GET /pagamentos` lista as mensalidades da organização autenticada. `POST /pagamentos/:id/pix` solicita uma Order e devolve os dados atualizados do Pix quando disponíveis. `POST /pagamentos/ativacao/pix` prepara a primeira mensalidade para uma organização Pix pendente que ainda não a recebeu. O backend consulta as tentativas ativas e registra a quitação após confirmação oficial, inclusive se a tela estiver fechada.

## Objetivo final

Construir uma fundação backend modular, simples e reutilizável, permitindo a evolução de diferentes produtos SaaS sem comprometer a manutenção do projeto.
