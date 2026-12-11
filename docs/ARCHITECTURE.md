# Arquitetura — Organizador de Briques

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
| `inventory_items` | **Lote de aquisição**: custo histórico próprio, `quantity_on_hand` |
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
| Custo histórico | `sale_items.unit_cost` é copiado do lote na confirmação; o custo do lote só pode ser informado se era desconhecido (trigger) |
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

## SaaS: configuração self-service

- **Inquilino = negócio** (`businesses`). Cada conta pode criar até 20 negócios; todo dado de negócio é isolado por RLS (`business_id in member_business_ids(...)`).
- **Assistente inicial** (`src/components/SetupWizard.tsx`): nome → segmento (`src/lib/segments.ts`, categorias sugeridas) → categorias editáveis + módulos opcionais. Tudo é criado por **uma única chamada** `create_business(p_name, p_segment, p_categories, p_module_expenses, p_module_contacts)` (transacional; limita 50 categorias; ignora vazias/repetidas). A chamada só com `p_name` continua válida.
- **Módulos opcionais** (`businesses.module_expenses`, `module_contacts`, padrão `false`): controlam apenas a **interface** (menu, rotas com aviso, cartões do painel). O núcleo — compras, vendas, estoque, a receber/a pagar — é sempre ligado. Desligar não apaga dados, e despesas já registradas continuam entrando no resultado (o painel as mostra se houver valor no período). Alterar módulos/segmento exige papel **admin** (RLS `businesses_update` + grant por coluna).
- **Categorias**: admins renomeiam/excluem em Configurações. Exclusão só de categoria sem uso — a FK recusa se houver mercadoria ou compra ligada (histórico preservado).
- **Cobrança/planos**: não implementado (decisão de negócio e de fornecedor pendente).

## Front-end

- `src/lib/api.ts`: única camada de acesso a dados; erros do Supabase são lançados (nunca há sucesso silencioso).
- TanStack Query: cache e estados de carregamento/erro; mutações **não** são repetidas automaticamente; após uma mutação, todos os dados são revalidados.
- `src/lib/errors.ts`: traduz erros técnicos; mensagens de negócio vêm em português das próprias RPCs.

## Migrations

| Arquivo | Conteúdo |
| --- | --- |
| `20261207000100_foundation.sql` | Negócios, membros, helpers de autorização e validação |
| `20261207000200_operations.sql` | Cadastros, estoque, compras, vendas, financeiro, views, resumo, RLS |
| `20261207000300_privileges.sql` | Revogação dos privilégios padrão e grants explícitos |
| `20261210000400_saas_setup.sql` | Segmento e módulos opcionais por negócio, `create_business` com estrutura inicial, exclusão de categoria sem uso |

Novas tabelas/funções devem incluir seus próprios `revoke`/`grant` na migration que as cria.
