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

## Aplicação em produção (23/12/2026, com autorização do dono)

| Verificação | Resultado |
| --- | --- |
| Migrations 0700, 0800, 0900 (`apply_migration`) | aplicadas sem erro |
| `plan_info()` | BOM NEGÓCIO — R$ 49,90, 14 dias de teste, 3 de carência |
| Saldo e custo de cada mercadoria (`v_inventory`) | iguais aos de antes (0 un. / R$ 300; 1 un. / R$ 620) |
| `stock_version` / acréscimo de custo | 2 e 1 / acréscimo = 1 (continua estornável) — igual ao ensaio |
| Pagamento legado | 1 linha, cobre até 27/01/2027 |
| Permissões | anônimo não lê oportunidades nem converte; `billing_apply_event` e `platform_admins` fechados a usuários |
| Teste de fumaça (transação desfeita) | oportunidade → proposta → comprei: custo R$ 480, preço R$ 1.000, vínculo ok, dono é admin; nada gravado |
| Contagens após tudo | idênticas às do backup (vendas 1, compras 2, itens 2, pagamentos 3, eventos 2, negócios 2, usuários 2) |
| Edge Functions | `billing` e `asaas-webhook` v4; sem credencial → 401 |
| Advisor de segurança | nenhum erro; só avisos esperados (RPCs com verificação interna; `plan_info` público de propósito; proteção de senha vazada desligada) |
