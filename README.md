# Organizador de Briques

Aplicativo para quem compra mercadorias para revender: registra compras, organiza o estoque por lotes (com custo histórico), registra vendas, controla o que falta receber e pagar, despesas e o resultado do negócio.

**Modelo SaaS (self-service):** qualquer pessoa cria uma conta e, num assistente de 2 passos, monta a estrutura do próprio negócio — nome, o que compra e vende (segmento com categorias sugeridas e editáveis) e módulos opcionais. Por padrão o app mostra só o essencial: **compras, vendas, estoque e o que falta receber/pagar**. *Contatos* e *Despesas* podem ser ligados depois em Configurações (desligar só esconde; nenhum dado é apagado). Cada negócio é isolado dos demais por RLS.

**No dia a dia:** quatro telas — *Início* (lucro, dinheiro em estoque, a receber, a pagar, peças paradas), *Estoque* (custo, preço, lucro previsto, dias parada, botão Vender), *Movimentações* (compras e vendas juntas) e *Dinheiro* — e o botão **+** (Vendi / Comprei / Cadastrar peça). A peça pode ser cadastrada **falando** (“comprei uma bicicleta, paguei 150, gastei 30 com pneu e quero vender a 300”) ou digitando, e o que se gasta para deixá-la vendável entra no **custo** dela (150 + 50 = 200).

> Especificação do produto: Documento Mestre (v1.0). Arquitetura e regras: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Prontidão para produção: [`docs/LAUNCH_CHECKLIST.md`](docs/LAUNCH_CHECKLIST.md).

## Stack

| Camada | Tecnologia |
| --- | --- |
| Front-end | React 19 + TypeScript + Vite, Tailwind CSS 4, TanStack Query, React Router |
| Backend | Supabase (PostgreSQL + Auth + PostgREST) |
| Regras críticas | Funções PL/pgSQL transacionais (`SECURITY DEFINER`) + Row Level Security |
| Testes | Vitest (unitários e integração com Postgres), Playwright (E2E) |

## Configuração

1. Crie um projeto no [Supabase](https://supabase.com).
2. Aplique as migrations de `supabase/migrations/` em ordem:
   - com a CLI: `supabase link --project-ref <ref>` e `supabase db push`; ou
   - colando cada arquivo, em ordem, no SQL Editor.
3. Em *Authentication → Providers*, mantenha o login por e-mail habilitado. Recomenda-se manter a confirmação de e-mail ligada em produção.
4. Copie `.env.example` para `.env.local` e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (apenas a chave **anon**). Para o build de produção, defina também `VITE_LEGAL_NAME` e `VITE_LEGAL_EMAIL` (responsável e contato exibidos em `/termos` e `/privacidade`; sem eles o build falha).
5. Cobrança (Asaas): publique as funções (`supabase functions deploy billing` e `supabase functions deploy asaas-webhook`; `supabase/config.toml` já desliga o JWT só do webhook), defina os segredos `ASAAS_API_KEY` e `ASAAS_WEBHOOK_TOKEN` em *Edge Functions → Secrets* e cadastre no Asaas o webhook `https://<ref>.supabase.co/functions/v1/asaas-webhook` com o mesmo token. Detalhes em `docs/ARCHITECTURE.md` → Cobrança.
6. `npm install` e `npm run dev`. O `npm run build` exige as duas variáveis definidas (no `.env.local` ou no ambiente do provedor de hospedagem) e falha sem elas.

## Scripts

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Typecheck + build de produção em `dist/` |
| `npm run typecheck` / `npm run lint` | Verificação de tipos / lint (oxlint) |
| `npm run test:unit` | Testes unitários (dinheiro, datas, erros, cobrança) |
| `npm run test:db` | Testes de integração do banco (precisa de Postgres local, veja abaixo) |
| `npm run test:e2e` | Fluxo completo no navegador (precisa do stack E2E, veja abaixo) |

### Testes de banco

Rodam as migrations num Postgres 16 comum, com um *shim* (`tests/db/supabase-shim.sql`) que reproduz roles, `auth.uid()` e os privilégios padrão do Supabase. Cobrem RLS, permissões por papel, transações, concorrência e regras de negócio.

```bash
# Postgres local com usuário postgres/postgres
TEST_DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
```

### E2E

Sobe um "mini Supabase" local (Postgres + GoTrue + PostgREST, os mesmos serviços do Supabase) e roda o fluxo pela interface:

```bash
# Binários: GoTrue (github.com/supabase/auth/releases, ex. auth-v2.169.0-x86.tar.gz) em $E2E_BIN/gotrue
#           PostgREST (github.com/PostgREST/postgrest/releases, v12) em $E2E_BIN/pgrst
E2E_BIN=/caminho/bins npm run e2e:stack up
npm run e2e:web &           # Vite com proxy /auth/v1, /rest/v1 e /functions/v1
DENO=/caminho/deno tests/e2e/functions.sh up   # Edge Functions reais + Asaas falso
npm run test:e2e            # opcional: passe uma pasta para salvar screenshots
```

## Estrutura

```
supabase/migrations/   Schema, RLS, funções transacionais e privilégios
supabase/functions/    Edge Functions de cobrança (billing, asaas-webhook) e lógica compartilhada
src/lib/               Cliente Supabase, API, tipos, dinheiro, datas, erros, contexto
src/components/        UI reutilizável e componentes de operação
src/pages/             Telas (painel, estoque, compras, vendas, financeiro, despesas, contatos, configurações)
tests/db/              Testes de integração do banco
tests/e2e/             Stack local e fluxo E2E
docs/                  Arquitetura e checklist de lançamento
```
