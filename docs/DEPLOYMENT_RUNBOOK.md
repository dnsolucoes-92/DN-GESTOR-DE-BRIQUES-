# Runbook de publicação — BOM NEGÓCIO

Ordem obrigatória. Cada passo diz quem faz e como verificar.

## 0. Pré-requisitos (feitos em 23/12/2026)

- [x] Testes verdes no ramo `bom-negocio` (banco 79, unidade 114, E2E completo).
- [x] Backup lógico de produção exportado e **restaurado com sucesso** num banco local.
- [x] Esquema de produção idêntico às migrations até `20261212000600` (hash de funções e colunas).
- [x] Ensaio: migrations 0700–0900 aplicadas sobre a cópia restaurada sem alterar saldos/custos.

## 1. Banco (Supabase) — exige autorização explícita do dono

Aplicar, nesta ordem, com o MCP `apply_migration` ou SQL Editor:

1. `20261223000700_integrity_billing.sql`
2. `20261223000800_opportunities.sql`
3. `20261223000900_platform_admin.sql`

São **aditivas e compatíveis com o site atual**: o front-end antigo e as funções antigas continuam funcionando (a nova `billing_apply_event` aceita a chamada antiga de 4 parâmetros; `v_inventory` só ganha colunas).

Verificar: `select public.plan_info();` devolve o plano; `select count(*) from public.billing_payments where state = 'legacy';` = número de assinaturas com `paid_until`.

## 2. Edge Functions

Publicar `billing` e `asaas-webhook` (pasta `supabase/functions`, com `_shared`). Verificar: abrir Configurações → Assinatura no app e iniciar um checkout no sandbox; webhook responde 200.

## 3. Administrador da plataforma

Somente por SQL direto (não há caminho pela API, por desenho):

```sql
insert into private.platform_admins (user_id)
select id from auth.users where email = '<e-mail do dono>';
```

No primeiro acesso a `/admin`, configurar o aplicativo autenticador (MFA) para poder alterar o plano.

## 4. Front-end (Render) — homologação e troca

1. Homologar o ramo `bom-negocio` (pode-se criar um segundo site estático no Render apontando para ele, ou rodar localmente com `npm run dev`).
2. Aprovado: no painel do Render, serviço `organizador-de-briques` → Settings → Branch → `bom-negocio`. O deploy automático publica.
3. No mesmo painel: Redirects/Rewrites `/*` → `/index.html` (Rewrite) e Headers de segurança.

## 5. Pós-publicação

- Abrir o site, entrar, criar oportunidade, "Comprei", vender. Conferir Início.
- Instalar no celular (Adicionar à tela inicial) e conferir ícone/nome.
- `get_advisors` (segurança) no Supabase sem alertas novos.

## Reversão

| Problema | Ação |
| --- | --- |
| Front-end com defeito | Render → Settings → Branch de volta para `ccr-42dd988f-7joqtv` (ou "Rollback" no deploy anterior). O banco novo é compatível com o front antigo. |
| Função de cobrança com defeito | Republicar a versão anterior de `billing`/`asaas-webhook` (Supabase guarda as versões). |
| Dados corrompidos | Restaurar pelo backup diário do Supabase (plano pago) ou pelo backup lógico JSON, como no ensaio (`session_replication_role = replica`, colunas geradas omitidas). |

## Hibernação (plano gratuito)

O projeto hiberna após inatividade e a primeira chamada falha. Soluções: plano Pro do Supabase (recomendado antes de tráfego pago) **ou** um ping periódico ao endpoint de saúde. Agendamentos do GitHub Actions só rodam no ramo padrão do repositório.
