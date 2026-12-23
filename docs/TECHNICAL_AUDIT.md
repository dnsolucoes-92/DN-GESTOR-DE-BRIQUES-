# Auditoria técnica — 23/12/2026

Escopo: reconciliação dos itens BN-001…BN-007, estado real de produção, esquema e integridade.

## Estado encontrado em produção (leitura, 23/12/2026)

| Item | Achado |
| --- | --- |
| Supabase `tkwbirhdvrlwaoisxjbm` (sa-east-1, PG17) | Banco **hibernado** (plano gratuito): a primeira chamada após inatividade expira. Uma requisição normal à API o acorda. |
| Migrations remotas | 9 registros (a `operations` foi aplicada em 4 partes) = 6 arquivos locais até `20261212000600`. |
| Reconciliação de esquema | Hash de **todas as 63 funções** (`public`/`private`) e das colunas de **todas as 20 tabelas/views** em produção comparado com um banco montado só pelas migrations do repositório: **idênticos**. Políticas RLS: listadas e coerentes, não comparadas por hash com o local. |
| Dados | 2 usuários, 2 negócios, 2 compras, 1 venda, 2 mercadorias, 1 acréscimo de custo, 2 eventos de cobrança. 1 assinatura cancelada (pago até 27/01/2027, sandbox), 1 em teste até 28/12/2026. |
| Front-end | Render, site estático, ramo `ccr-42dd988f-7joqtv`, deploy automático a cada commit. Sem manifesto PWA. |

## BN-001…BN-007

| ID | Tema | Causa / achado | Situação |
| --- | --- | --- | --- |
| BN-001 | Tempo esgotado no Supabase | Hibernação do projeto gratuito (`get_issues`: "currently hibernated"). Não é defeito de código. | Diagnosticado. Mitigação documentada no runbook (plano pago ou ping periódico). |
| BN-002 | Estorno de acréscimo depois de vender e cancelar | A trava comparava o **saldo** do lote; vender e cancelar devolve o mesmo saldo e liberava o estorno indevidamente. | Corrigido com `stock_version` (contador que só sobe) — migration 0700, teste dedicado. |
| BN-003 | Cobrança: estorno antigo revogava período pago posterior; eventos fora de ordem; checkout duplicado | O acesso era um único `paid_until`. | Corrigido: livro `billing_payments` por cobrança; reembolso é terminal só para a própria cobrança; `RECEIVED` depois de `REFUNDED` é ignorado; valor abaixo do plano não libera; trava atômica de checkout (2 min). Migration 0700 + testes. |
| BN-004 | Backup e restauração | Não havia ensaio. | Backup lógico (JSON) de todas as tabelas de negócio exportado em 23/12/2026 e **restaurado num banco local**: contagens idênticas; em seguida as migrations novas aplicadas sobre a cópia sem alterar saldos e custos. |
| BN-005 | Parâmetros de cobrança espalhados | Preço/teste/carência fixos no código (front e função). | Centralizados em `billing_config`; front lê `plan_info()`; função lê a tabela. |
| BN-006 | Painel administrativo | Não existia. | Implementado só com agregados, auditoria imutável, MFA (aal2) para alterar o plano, sem autopromoção. |
| BN-007 | Produto (oportunidades, navegação, identidade, PWA) | Não existia. | Implementado e coberto por E2E. |

## Riscos remanescentes

- Banco compartilhado entre o site atual e a homologação (não há projeto de staging; criar um tem custo). Por isso as migrations novas foram desenhadas **compatíveis com o front-end e as funções atuais**.
- Pacote JS de 208 KB gzip (antes 200 KB); divisão por rota é P3.
- Cobrança real depende da chave de produção do Asaas (titularidade do usuário).
