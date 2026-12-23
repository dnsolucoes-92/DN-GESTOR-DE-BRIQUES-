# Arquitetura — BOM NEGÓCIO (antes Organizador de Briques)

## Visão geral

```
React (Vite) ──supabase-js──► Supabase
                               ├─ Auth (GoTrue): contas e sessões (JWT)
                               └─ PostgREST ──► PostgreSQL
                                                 ├─ RLS em todas as tabelas de negócio
                                                 ├─ Views (security_invoker) para leitura
                                                 └─ RPCs transacionais para estoque/financeiro
```

O front-end usa apenas a chave pública (anon). **Toda regra de segurança e integridade está no banco**: esconder um botão na interface nunca é a proteção.

## Modelo de dados

| Tabela | Papel |
| --- | --- |
| `businesses`, `business_members` | Negócio e membros com papel (`owner`, `admin`, `operator`, `viewer`) |
| `contacts`, `categories` | Cadastros opcionais |
| `inventory_items` | **Lote de aquisição**: custo histórico próprio, `quantity_on_hand`, `extra_unit_cost` (acréscimos por unidade) |
| `inventory_cost_additions` | Acréscimos de custo (conserto, peças, limpeza) — append-only, com estorno lógico |
| `purchases`, `purchase_items` | Compra (rascunho → confirmada → cancelada) e seus itens |
| `sales`, `sale_items` | Venda; cada item referencia um lote e congela `unit_cost` e o rateio do desconto |
| `stock_movements` | Toda entrada/saída de estoque (append-only) |
| `operation_payments` | Recebimentos (venda) e pagamentos (compra) — append-only |
| `payment_reversals` | Estorno vinculado a um lançamento (1:1) |
| `expenses` | Despesas operacionais (cancelamento lógico) |

Views de leitura: `v_sales`, `v_purchases` (com `paid` e `balance`), `v_inventory`, `v_payments` (com `reversed`).
Resumo do painel: `business_summary(business, from, to)`.

### Integridade

- Valores monetários em `numeric(14,2)`; quantidades inteiras. O front-end calcula em centavos inteiros e envia strings decimais (nunca float).
- FKs compostas `(id, business_id)` impedem que uma operação de um negócio referencie dados de outro.
- `stock_movements`, `operation_payments` e `payment_reversals` têm trigger que bloqueia `UPDATE`/`DELETE` (inclusive para o dono do banco).
- Índices únicos impedem movimentação duplicada para o mesmo item de compra/venda (ex.: cancelar duas vezes).
- Invariante testada: `quantity_on_hand` de cada lote = soma das suas movimentações.

## Regras de negócio (Documento Mestre, seção 6)

| Regra | Implementação |
| --- | --- |
| Venda ≠ recebimento; compra ≠ pagamento | Saldo = total − soma dos lançamentos não estornados (`v_sales.balance`, `v_purchases.balance`) |
| Lançamento acima do saldo | Bloqueado em `private.insert_payment`, com a linha da operação travada (`FOR UPDATE`) |
| Rastreabilidade | Toda alteração de saldo gera `stock_movements` com tipo, operação, data e responsável |
| Custo histórico | `sale_items.unit_cost` é copiado do lote na confirmação (aquisição + acréscimos); o custo de aquisição só pode ser informado se era desconhecido (trigger) |
| Acréscimo de custo | `inventory_cost_add`: o valor é dividido pelas unidades em estoque **naquele momento** e somado a `extra_unit_cost` (capitalizado: vira custo da mercadoria vendida só quando ela vende; não é despesa). Peça sem saldo não recebe acréscimo (a mensagem orienta a lançar despesa). Estorno (`inventory_cost_reverse`) só enquanto o saldo for o mesmo do lançamento, para não distorcer o custo de unidades já vendidas. `inventory_item_register` cadastra a peça e seus gastos numa transação |
| Desconto | Rateado proporcionalmente entre os itens; o arredondamento fica no item de maior valor (soma exata) |
| Cancelamento | Preserva o registro, devolve ao estoque (venda) ou retira (compra, só se nada saiu), e **exige** estorno explícito dos lançamentos |
| Atomicidade | Cada RPC é uma transação; os lotes são travados em ordem de `id` com `FOR NO KEY UPDATE` |
| Duplicidade | `client_ref` (UUID gerado por formulário) torna `purchase_save`, `sale_save` e pagamentos idempotentes |

Por que `FOR NO KEY UPDATE`: inserir `sale_items` segura `KEY SHARE` nos lotes (pela FK). Com `FOR UPDATE`, duas vendas simultâneas do mesmo lote entravam em deadlock — o teste de concorrência detectou isso. `NO KEY UPDATE` é compatível com `KEY SHARE` e exclusivo entre si, serializando as vendas corretamente.

## Segurança

- RLS habilitado em todas as tabelas. Leitura: qualquer membro do negócio. Escrita direta: só cadastros simples (contatos, categorias, despesas, dados descritivos do lote), por `operator` ou acima, e **só nas colunas permitidas** (grants por coluna).
- Estoque e financeiro só mudam por RPCs `SECURITY DEFINER` com `search_path = ''`, que validam usuário, participação e papel (`private.assert_role`).
- `anon` não tem acesso a nada. Os privilégios padrão do Supabase são revogados em `20261207000300_privileges.sql` e concedidos explicitamente.
- Titularidade: só `owner` concede/altera `owner` e `admin`; ninguém altera o próprio papel (exceto owner rebaixando a si mesmo com outro owner presente); o negócio nunca fica sem owner (operações de membros serializadas por lock no negócio).
- Helpers internos no schema `private`, não exposto pela API.

## Indicadores

| Indicador | Critério |
| --- | --- |
| Vendido, CMV, despesas | Competência: data da venda / da despesa, dentro do período |
| Recebido, pago | Data do lançamento, desconsiderando estornados |
| A receber, a pagar, estoque | Posição atual (independe do período) |
| Resultado operacional estimado | Vendas líquidas − custo dos lotes vendidos − despesas. Itens sem custo informado são sinalizados |
| Dinheiro em estoque | Saldo × (custo de aquisição + acréscimos). Peças sem custo nenhum ficam de fora e são contadas à parte |
| Gastos de preparação | Saída de caixa pela data do acréscimo (aparecem em Dinheiro → Entradas e saídas); entram no resultado só via CMV |
| Lucro previsto (estoque) | Preço anunciado (ou sugerido) − custo total por unidade; não é calculado sem o custo de aquisição |
| Peça parada | Mais de 30 dias desde `acquired_on`, com saldo |

## SaaS: configuração self-service

- **Inquilino = negócio** (`businesses`). Cada conta pode criar até 20 negócios; todo dado de negócio é isolado por RLS (`business_id in member_business_ids(...)`).
- **Assistente inicial** (`src/components/SetupWizard.tsx`): nome → segmento (`src/lib/segments.ts`, categorias sugeridas) → categorias editáveis + módulos opcionais. Tudo é criado por **uma única chamada** `create_business(p_name, p_segment, p_categories, p_module_expenses, p_module_contacts)` (transacional; limita 50 categorias; ignora vazias/repetidas). A chamada só com `p_name` continua válida.
- **Módulos opcionais** (`businesses.module_expenses`, `module_contacts`, padrão `false`): controlam apenas a **interface** (menu, rotas com aviso, cartões do painel). O núcleo — compras, vendas, estoque, a receber/a pagar — é sempre ligado. Desligar não apaga dados, e despesas já registradas continuam entrando no resultado (o painel as mostra se houver valor no período). Alterar módulos/segmento exige papel **admin** (RLS `businesses_update` + grant por coluna).
- **Categorias**: admins renomeiam/excluem em Configurações. Exclusão só de categoria sem uso — a FK recusa se houver mercadoria ou compra ligada (histórico preservado).
- **Cobrança**: assinatura única de R$ 49,90/mês via Asaas, com 14 dias grátis (seção abaixo).

## Cobrança (Asaas)

- **Modelo**: uma assinatura por negócio (`business_subscriptions`). Todo negócio novo nasce em teste (`trial_ends_at = now() + 14 dias`, criado dentro de `create_business`).
- **Acesso**: `private.business_has_access(b)` = teste vigente **ou** `paid_until + 3 dias de carência > now()`. O **status** (`trialing/active/past_due/canceled`) é informativo; quem decide são as **datas**. Assim, cancelar mantém o acesso até o fim do período pago.
- **Sem acesso = modo somente consulta**: leitura, gestão de membros e configurações continuam liberadas; escrita de operação é recusada **no servidor**: `assert_role(..., 'operator')` lança `PT402` (HTTP 402 no PostgREST) e as políticas de INSERT/UPDATE de cadastros usam `private.writable_business_ids('operator')`. A interface esconde os botões (`canOperate` considera a assinatura), mas isso é só conforto.
- **Escrita só pelo servidor**: o navegador lê colunas selecionadas da assinatura (sem `asaas_customer_id`). `billing_link_subscription` e `billing_apply_event` só são executáveis pela `service_role`.
- **Edge Function `billing`** (JWT obrigatório; `owner`/`admin` checados no servidor):
  - `checkout`: cria o cliente no Asaas (CPF/CNPJ validado e enviado direto ao Asaas, **não é gravado** no nosso banco), cria a assinatura (`billingType UNDEFINED` = Pix/boleto/cartão à escolha do cliente, `MONTHLY`, 49,90) com 1º vencimento no fim do período coberto (teste ou pago) e devolve o link da fatura. Reaproveita assinatura ativa existente.
  - `cancel`: remove a assinatura no Asaas e marca `canceled`.
- **Edge Function `asaas-webhook`** (sem JWT; autenticada pelo header `asaas-access-token` = `ASAAS_WEBHOOK_TOKEN`, comparação em tempo constante). `billing_apply_event` é idempotente (`billing_events`, chave = id do evento):
  - `PAYMENT_RECEIVED/CONFIRMED` → `active`, `paid_until = max(paid_until, vencimento + 1 mês)` (meia-noite de São Paulo);
  - `PAYMENT_REFUNDED/CHARGEBACK_REQUESTED` → recua `paid_until` para o vencimento;
  - `PAYMENT_OVERDUE` → `past_due` (se sem acesso); `SUBSCRIPTION_DELETED/INACTIVATED` → `canceled`.
  - Erro de banco → 500 (o Asaas reenvia); evento irrecuperável → 200 com `invalid`.
- **Segredos** (Supabase → Edge Functions → Secrets; nunca no repositório): `ASAAS_API_KEY` (chave com `_hmlg_` usa o sandbox automaticamente), `ASAAS_WEBHOOK_TOKEN`, opcional `ASAAS_API_URL`. Sem eles, as funções respondem 503 (falham fechadas).
- **Lógica testável**: `supabase/functions/_shared/billing.ts` é TypeScript puro (testado no Vitest); os `index.ts` são só a cola com o Deno.

## Front-end

- `src/lib/api.ts`: única camada de acesso a dados; erros do Supabase são lançados (nunca há sucesso silencioso).
- TanStack Query: cache e estados de carregamento/erro; mutações **não** são repetidas automaticamente; após uma mutação, todos os dados são revalidados.
- `src/lib/errors.ts`: traduz erros técnicos; mensagens de negócio vêm em português das próprias RPCs.
- Navegação: **Início**, **Estoque**, **Movimentações** (compras + vendas), **Dinheiro** (a receber, a pagar, entradas e saídas, despesas) e o botão **Novo/+** (Vendi, Comprei, Cadastrar peça). Configurações e Contatos ficam fora do menu principal. Endereços antigos (`/vendas`, `/compras`, `/financeiro`, `/despesas`) redirecionam.
- **Cadastro por voz** (`src/lib/voice-parse.ts` + `VoiceItemEntry`): a Web Speech API do navegador (pt-BR) converte a fala em texto — no Chrome isso passa pelo serviço de reconhecimento do navegador; em navegadores sem suporte a pessoa escreve a frase. A interpretação (compra, valor pago, gastos feitos/previstos, preço/faixa) é determinística, no próprio navegador, sem custo nem chamada a terceiros, e só **preenche o formulário** para conferência.

## Migrations

| Arquivo | Conteúdo |
| --- | --- |
| `20261207000100_foundation.sql` | Negócios, membros, helpers de autorização e validação |
| `20261207000200_operations.sql` | Cadastros, estoque, compras, vendas, financeiro, views, resumo, RLS |
| `20261207000300_privileges.sql` | Revogação dos privilégios padrão e grants explícitos |
| `20261210000400_saas_setup.sql` | Segmento e módulos opcionais por negócio, `create_business` com estrutura inicial, exclusão de categoria sem uso |
| `20261211000500_billing.sql` | Assinatura por negócio, eventos do Asaas, modo somente consulta (`PT402` + RLS de escrita) |
| `20261212000600_cost_additions.sql` | Acréscimo de custo na mercadoria, cadastro com gastos, custo da venda e resumo com custo total |

Novas tabelas/funções devem incluir seus próprios `revoke`/`grant` na migration que as cria.


## Evolução de 23/12/2026 (migrations 0700–0900)

- **`stock_version`** em `inventory_items`: contador que só sobe quando o saldo muda (trigger). O estorno de um acréscimo de custo exige a mesma versão do momento do lançamento.
- **Cobrança por cobrança**: `billing_payments` (uma linha por pagamento do Asaas, estados paid/refunded/underpaid/legacy). `paid_until` é recalculado como o maior `covers_until` pago. `billing_config` guarda preço, teste e carência; `plan_info()` é a leitura pública. Trava de checkout atômica em `business_subscriptions.checkout_lock_until`.
- **Oportunidades**: `opportunities` + `opportunity_offers` (imutável). `opportunity_convert` chama `inventory_item_register` dentro da mesma transação, com `FOR UPDATE` na oportunidade. `v_inventory` expõe `opportunity_id` e `min_price`.
- **Administração**: `private.platform_admins` (fora da API), `admin_overview()` só com agregados, `admin_update_plan()` com aal2 e auditoria em `admin_audit_logs`.
- **Front-end**: `src/pages/Opportunities.tsx`, `src/pages/Admin.tsx`, `src/components/PricingCard.tsx`, `src/lib/deal-math.ts`, `usePlan()` em `src/lib/billing.ts`, PWA em `public/manifest.webmanifest` + `public/sw.js`.
