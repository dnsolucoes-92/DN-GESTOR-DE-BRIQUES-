# Relatório de testes — 23/12/2026 (ramo `bom-negocio`)

Todos executados nesta data, nesta sessão. Nenhum resultado foi estimado.

| Suíte | Comando | Resultado |
| --- | --- | --- |
| Tipos | `npx tsc -b` | sem erros |
| Lint | `npm run lint` (oxlint) | 0 erros; avisos só de "fast refresh" (pré-existentes no padrão do projeto) |
| Unidade (front + funções) | `npx vitest run src supabase` | **114/114** |
| Banco (Postgres 16 local, migrations reais) | `npx vitest run tests/db` | **79/79** |
| Build de produção | `npm run build` | OK — 747 KB / 208 KB gzip |
| E2E (Playwright + GoTrue + PostgREST + Edge Functions locais + Asaas falso) | `npm run test:e2e` | **OK** — inclui o fluxo Oportunidade → Proposta → Comprei → Negócio, voz gravando preço mínimo, cobrança, modo consulta, isolamento e "nenhum erro de console" |
| Restauração de backup | `scratchpad/restore/restore.mjs` | contagens idênticas às de produção; migrations novas sem alterar saldo/custo |
| Reconciliação de esquema | hash de funções e colunas (produção × migrations) | idêntico |

## Testes novos desta entrega

- Banco: `stock_version` impede estorno após vender e cancelar; cobrança por cobrança (reembolso antigo não derruba mês pago depois; fora de ordem; valor abaixo do plano; carência; fuso de São Paulo); trava de checkout concorrente; `plan_info` público e configuração não gravável; oportunidades (sem efeito financeiro ao criar, idempotência, conversão concorrente gera 1 item, falha não deixa nada pela metade, descartar/reabrir, isolamento, preço mínimo, preço apagado respeitado); painel admin (só agregados, sem autopromoção, MFA + motivo + auditoria).
- Unidade: fórmulas de negócio e preço mínimo; frase de voz da especificação; checkout 409 concorrente e liberação da trava em falha.

## Não testado

- Cobrança com chave de **produção** do Asaas (não configurada).
- Instalação real do PWA num celular físico (manifesto e service worker conferidos no build; sem aparelho nesta sessão).
- MFA com aplicativo autenticador real (fluxo usa a API oficial `supabase.auth.mfa`; o banco foi testado com `aal2` simulado).
