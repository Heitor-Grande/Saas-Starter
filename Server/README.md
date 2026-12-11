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

Para um banco vazio, use apenas os arquivos SQL de [docs/migration/base](docs/migration/base), em ordem numérica, com `99-foreign-keys.sql` por último. A base consolida o schema até a migration 26. Planos, perfis, permissões, vínculos e a configuração global padrão são inseridos nos arquivos que criam suas respectivas tabelas.

Em um banco existente com o schema na versão 20, aplique em ordem somente as migrations pendentes de 21 a 26 na [raiz de docs/migration](docs/migration). Os arquivos 01 a 10 e 99 na raiz compõem a versão anterior da base, até a migration 20. As migrations incrementais de 11 a 20 estão no histórico do Git anterior ao commit de consolidação dessa base.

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

Se a confirmação ainda não aparecer, **Verificar pagamento** consulta a Order já emitida via `POST /pagamentos/:id/pix/verificar` e aplica o estado oficial pelo mesmo fluxo do webhook.

O backend também concilia Orders Pix pendentes ao iniciar e após o **Intervalo de atualização Pix**, inclusive com a tela fechada. Os logs do NestJS registram o início e o fim de cada ciclo de faturamento e de atualização Pix com a data e a hora da execução.

A cada ciclo de faturamento, o backend marca como `ATRASADO` a organização que tiver uma mensalidade Pix ou da assinatura de cartão atual vencida e em aberto. O atraso começa no dia seguinte ao vencimento, no horário de São Paulo. Enquanto o status estiver em atraso, o acesso da organização fica restrito a **Pagamentos**. A confirmação do pagamento libera as demais áreas se não houver outra pendência.

### Assinaturas mensais no cartão

O responsável escolhe cartão no cadastro de uma nova organização e autoriza a cobrança recorrente em `/pagamentos` após confirmar o e-mail e entrar. O Mercado Pago recebe os dados do cartão em campos seguros. O backend recebe apenas o token de autorização e usa o valor do plano no banco.

Em bancos existentes, antes de habilitar o cadastro com cartão, aplique em ordem as migrations aprovadas `21-assinaturas-credito.sql` e `22-mensalidades-credito.sql`. Configure `MERCADO_PAGO_ASSINATURAS_BACK_URL` com a URL HTTPS do frontend terminada em `/pagamentos`, `NEXT_PUBLIC_MERCADO_PAGO_PUBLIC_KEY` no frontend e o Access Token e a chave de webhook no backend. Use credenciais da mesma aplicação do Mercado Pago. Habilite os eventos `subscription_preapproval` e `subscription_authorized_payment` no webhook existente, além do evento de Order para Pix.

A autorização do cartão mantém o cadastro pendente até a confirmação da primeira mensalidade. Uma recusa mantém o responsável em `/pagamentos`, inclusive enquanto houver retentativas. A aprovação posterior libera as demais áreas quando todas as mensalidades recusadas estiverem quitadas e a assinatura continuar válida.

Ao receber a autorização da assinatura, o backend procura a primeira fatura no Mercado Pago. O backend também concilia as ativações ao iniciar e após o intervalo definido em **Configurações Globais → Crédito**, com padrão de 60 segundos, inclusive com a tela `/pagamentos` fechada. As duas formas reaproveitam o processamento do webhook de fatura. A migration `23-intervalo-conciliacao-credito.sql` adiciona esse parâmetro ao banco.

Se o envio da autorização terminar sem resposta conclusiva, o backend procura a assinatura pela referência original nas consultas de conciliação. Quando encontra a assinatura, vincula o registro local e atualiza o status. Após cinco minutos do envio, uma busca completa sem assinatura correspondente libera o formulário para nova tentativa. Falhas na consulta mantêm a tentativa em análise.

O responsável pode cancelar a assinatura de cartão em **Pagamentos**. A rota `POST /pagamentos/credito/cancelar` usa a organização da sessão autenticada e confirma o encerramento da recorrência com o Mercado Pago antes de registrar o cancelamento. A organização passa a acessar apenas a área de Pagamentos, onde o histórico de mensalidades permanece disponível.

Em **Pagamentos**, o responsável pode trocar entre Pix e cartão com a organização paga, pendente ou em atraso. A troca consulta ou encerra cobranças em curso antes de habilitar o novo meio. Se uma transação ainda estiver em processamento, aguarde a confirmação para concluir a troca. As mensalidades em aberto preservam valor e vencimento. O histórico mantém as cobranças já pagas e as transferências.

Na troca para cartão, as mensalidades transferidas podem ser pagas individualmente em **Pagamentos**. A autorização da recorrência é feita no formulário de assinatura, e o primeiro vencimento da recorrência fica após as competências já emitidas. Na troca para Pix, a recorrência anterior é encerrada no Mercado Pago. Uma competência já paga continua quitada, e o Pix recorrente começa na próxima competência.

Em bancos existentes, antes de disponibilizar a reativação, aplique a migration `25-assinatura-das-mensalidades-credito.sql` após aprovação. Ela vincula as faturas existentes à assinatura que as originou, para que o pagamento de uma assinatura antiga não libere o acesso de uma nova.

Em bancos existentes, antes de disponibilizar a troca de forma de pagamento, aplique também a migration `26-troca-forma-pagamento.sql` após aprovação. As cobranças avulsas no cartão usam a Orders API e o evento **Order (Mercado Pago)** do webhook existente.

## Objetivo final

Construir uma fundação backend modular, simples e reutilizável, permitindo a evolução de diferentes produtos SaaS sem comprometer a manutenção do projeto.
