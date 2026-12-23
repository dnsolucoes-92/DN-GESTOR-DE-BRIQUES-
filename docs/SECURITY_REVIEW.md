# Revisão de segurança — 23/12/2026

| Área | Controle | Evidência |
| --- | --- | --- |
| Isolamento entre assinantes | RLS em todas as tabelas novas (`opportunities`, `opportunity_offers`, `billing_config`, `billing_payments`, `admin_audit_logs`); FKs compostas `(id, business_id)` | Teste "permissões e isolamento entre assinantes" (DB) e consulta direta à API no E2E |
| Escrita | Somente por RPC `SECURITY DEFINER` com `search_path = ''` e `assert_role`; grants de tabela só `select`; único update direto permitido é a coluna `min_price` (operador do próprio negócio, ≥ 0) | Testes de oportunidades e preço mínimo |
| `anon` | Sem acesso a tabelas novas nem RPCs; só `plan_info()` (preço público) | `revoke … from public, anon` em todas as funções novas; teste `plan_info` |
| Administração da plataforma | Lista `private.platform_admins` fora da API (só SQL direto); `admin_overview` devolve **apenas agregados** (nenhum nome, item ou valor de cliente); `admin_update_plan` exige **aal2 (MFA)** e motivo; toda consulta/alteração vai para `admin_audit_logs` (imutável) | `tests/db/platform-admin.test.ts` |
| Autopromoção | Não existe RPC ou tabela exposta que conceda admin | Teste "não-admin negado, sem autopromoção" |
| Cobrança | Webhook com token; eventos idempotentes; reembolso terminal por cobrança; fora de ordem ignorado; valor abaixo do plano não libera; trava de checkout contra assinatura duplicada | `tests/db/billing.test.ts`, `supabase/functions/_shared/billing.test.ts` |
| PWA | Service worker só guarda arquivos públicos do próprio domínio; nunca respostas do Supabase/Asaas | `public/sw.js` (origem diferente → sempre rede) |
| Sessão | Ao sair, o cache de consultas em memória é limpo | `src/lib/auth.tsx` (`SIGNED_OUT` → `queryClient.clear()`) |
| Voz | Áudio não é armazenado; interpretação só preenche o formulário | `src/lib/voice-parse.ts`, fluxo de confirmação |
| Segredos | Front só com chave pública (anon); chaves do Asaas e service role apenas em segredos das Edge Functions | `.env.example`, revisão do bundle |
| Link do anúncio | Só `http(s)`, até 500 caracteres (banco) e aberto com `rel="noopener noreferrer nofollow"` | migration 0800, `Opportunities.tsx` |

## Pendências

- Cabeçalhos de segurança (CSP, HSTS) no Render: configurar no painel (não há API disponível nesta sessão).
- SMTP próprio (limite de 2 e-mails/hora no padrão do Supabase).
- Enumeração de e-mail ao adicionar membro (risco baixo, já registrado).
