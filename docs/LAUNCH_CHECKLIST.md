# Checklist de lançamento

> **Atualização 23/12/2026 — BOM NEGÓCIO.** Status consolidado da nova versão em `docs/EXECUTION_STATUS.md`; testes em `docs/TEST_REPORT.md`; publicação em `docs/DEPLOYMENT_RUNBOOK.md`. A tabela abaixo é o histórico até 15/12.

Estado em 15/12/2026. Legenda: ✅ feito e verificado · 🟡 feito, verificação parcial · ⛔ pendente/bloqueador · ➖ fora do escopo do MVP.

## Bloqueadores de lançamento

| # | Item | Estado | Ação |
| --- | --- | --- | --- |
| B1 | Projeto Supabase de produção criado e migrations aplicadas | ✅ | Projeto `organizador-de-briques` (sa-east-1, ref `tkwbirhdvrlwaoisxjbm`), criado em 11/12/2026. As 5 migrations (incluindo `billing`) foram aplicadas e o esquema foi conferido contra o banco testado (funções, políticas, grants e colunas idênticos por hash). O acesso anônimo à API é recusado (401). |
| B2 | Hospedagem do front-end (build estático) | ✅ | **Desde 14/12/2026 no ar em https://organizador-de-briques.onrender.com** (Render, site estático `organizador-de-briques`, workspace "DN's workspace"). Motivo da troca: o Netlify recusou todo deploy por créditos da conta esgotados ("Skipped due to account credit usage exceeded", conferido de novo em 14/12/2026). O Render monta direto do GitHub (repositório público), ramo `ccr-42dd988f-7joqtv`, com deploy automático a cada push. Build: `npm ci && npm run build && cp dist/index.html dist/404.html`; publica `dist`. Variáveis (todas públicas por design): `NODE_VERSION=22`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_LEGAL_NAME`, `VITE_LEGAL_EMAIL`. **Limitação:** rotas diretas (ex.: `/termos`) abrem o app pelo `404.html`, mas respondem com código 404; para código 200 é preciso criar no painel do Render a regra Rewrite `/*` → `/index.html` (Settings → Redirects/Rewrites). Os cabeçalhos de segurança do `netlify.toml` não valem no Render (podem ser adicionados no painel, em Headers). O endereço antigo do Netlify segue no ar com a versão de 13/12 (sem os termos). |
| B2.1 | URL do site no Supabase Auth | ✅ | Atualizada em 14/12/2026 pela API de gerenciamento: Site URL = `https://organizador-de-briques.onrender.com`; Redirect URLs = Render, Netlify (antigo) e `http://localhost:5173/**`. Os e-mails usam o endereço de onde o usuário está (`window.location.origin`), que precisa estar nessa lista. |
| B2.2 | Fluxo principal em produção | ✅ | Testado em 13/12/2026 no site publicado (celular emulado): login, criação do negócio (teste grátis de 14 dias), compra, venda com margem correta e tela Início, sem erros nem overflow. Conta de teste: `briques.teste.deploy2026@mailinator.com`, negócio "Teste de Produção" (login bloqueado). Reteste em 13/12/2026: o link de confirmação ainda leva para `localhost:3000`. |
| B3 | Auth em produção: SMTP próprio | ⛔ | URL do site resolvida (B2.1). O SMTP padrão do Supabase está limitado a **2 e-mails por hora** (lido da configuração em 13/12/2026). Conta no Resend criada e chave de API funcionando, mas sem domínio verificado. O usuário decidiu deixar o domínio para depois. **Falta:** domínio próprio → verificar no Resend (registros DNS) → configurar o SMTP do Supabase Auth (`smtp.resend.com`, porta 465, usuário `resend`) e aumentar o limite de envios. |
| B4 | Cobrança: Asaas, R$ 49,90/mês, 14 dias grátis | 🟡 | **Testado de ponta a ponta no Asaas sandbox em 13/12/2026**, pelo site publicado: segredos `ASAAS_API_KEY`/`ASAAS_WEBHOOK_TOKEN` ativos (funções saíram do 503); checkout com CPF de teste criou a assinatura (1ª fatura no fim do teste grátis); webhook `PAYMENT_CREATED` aceito com o token; pagamento confirmado no painel do sandbox → `PAYMENT_RECEIVED` → assinatura `active` com `paid_until` +1 mês; cancelamento pelo app → `canceled`, mantendo o período pago. **Falta:** trocar a chave do sandbox pela de produção (e cadastrar o webhook no Asaas de produção com o mesmo token) quando for lançar. Dados de teste em produção (negócio "Teste de Produção") mantidos: os pagamentos são imutáveis por regra do banco e o papel do banco não pode desligar essa regra. O login da conta de teste foi bloqueado (`banned_until` = 2999-12-31; testado: "User is banned"). |
| B5 | Termos de uso e política de privacidade (LGPD) para cadastro público | ✅ | Implementado em 13/12/2026: páginas públicas `/termos` e `/privacidade` (com ou sem login), aceite obrigatório no cadastro com a versão registrada na conta (`raw_user_meta_data.terms_version`), links no login e em Configurações. Responsável e contato vêm de `VITE_LEGAL_NAME`/`VITE_LEGAL_EMAIL`; o build de produção falha sem eles. Testado no E2E (aceite exigido e registrado). Nome e e-mail definidos pelo usuário e salvos nas variáveis do Netlify (13/12/2026). **Publicado em 14/12/2026 no Render** (conferido no navegador: `/termos` e `/privacidade` abrem com o nome do responsável). **Falta:** revisão por advogado recomendada (texto-base, não parecer jurídico). Contas criadas antes não têm o aceite registrado (só a conta de teste). |

## Captação (página de venda e anúncios)

| Item | Estado | Observação |
| --- | --- | --- |
| Página de venda em `/` para visitantes (`src/pages/Landing.tsx`) | ✅ | 15/12/2026. Quem já tem conta vai direto ao app. Login em `/entrar`, cadastro em `/cadastro` (endereços para anúncios). Promessas conferidas no código (sem cartão no teste, Pix/boleto/cartão, sem fidelidade, dados em São Paulo, papéis de equipe, histórico imutável). Sem depoimentos ou números inventados; o celular de demonstração é marcado como "tela ilustrativa". Testada no E2E e em 390×844 e 1440×900, sem rolagem horizontal. |
| Nome do produto num só lugar | ✅ | `src/lib/brand.ts`. O `index.html` (título, metatags e endereço da imagem de compartilhamento) é estático e precisa ser trocado à parte. |
| Origem do cadastro (utm_*) | ✅ | Os parâmetros `utm_source`, `utm_medium`, `utm_campaign`, `utm_content` e `utm_term` da primeira visita com anúncio vão para `raw_user_meta_data` do usuário. Verificado localmente em 15/12/2026. |
| Meta Pixel / Google Analytics 4 | 🟡 | Código pronto e desligado (`src/lib/analytics.ts`). Para ligar: `VITE_META_PIXEL_ID` e/ou `VITE_GA4_ID` nas variáveis do Render. Eventos: `Lead` (clique em "Testar grátis") e `CompleteRegistration` (conta criada). **Antes de ligar:** atualizar a Política de Privacidade e avaliar aviso de cookies (LGPD). |
| Imagem de compartilhamento (`public/og.jpg`, 1200×630) | ✅ | Endereço absoluto no `index.html`; trocar quando houver domínio próprio. |
| Tamanho do pacote | 🟡 | 200 KB gzip com a página de venda (antes 184 KB). Dividir por rota é otimização futura (P3). |

## Segurança, autenticação e autorização

| Item | Estado | Evidência |
| --- | --- | --- |
| RLS em todas as tabelas com dados de negócio | ✅ | Testes "Isolamento entre negócios" (DB) e consulta direta à API no E2E |
| Escritas críticas só via RPC; grants por coluna | ✅ | Testes tentam alterar saldo, custo, movimentações e pagamentos diretamente: negado |
| `anon` sem acesso | ✅ | Teste "anon não executa RPCs nem lê tabelas" |
| Papéis e titularidade (último owner, autopromoção) | ✅ | 6 testes em "Negócio e membros" |
| Funções `SECURITY DEFINER` com `search_path` vazio | ✅ | Revisão do código das migrations |
| Somente chave anon no front-end | ✅ | `src/lib/supabase.ts`, `.env.example` |
| Recuperação de senha | ✅ | Testada no E2E com link real do GoTrue (depende de SMTP em produção — B3) |
| Enumeração de e-mails ao adicionar membro | 🟡 | Admins conseguem saber se um e-mail tem conta. Risco baixo; aceitar ou trocar por convite por e-mail. |
| Limite de negócios por usuário | ✅ | 20 (em `create_business`) |
| Rate limiting de API | 🟡 | Depende dos limites padrão do Supabase Auth; sem limite próprio nas RPCs. |

## Banco de dados e integridade

| Item | Estado | Evidência |
| --- | --- | --- |
| Valores em `numeric`, sem float | ✅ | Schema; utilitários em centavos com testes |
| Transações atômicas e locks determinísticos | ✅ | Teste "estoque insuficiente bloqueia a venda inteira" |
| Concorrência sobre o mesmo estoque/saldo | ✅ | 4 vendas simultâneas do último item → 1 sucesso, 3 "Estoque insuficiente"; 3 recebimentos simultâneos → só 1 cabe no saldo |
| Histórico imutável e estornos | ✅ | Triggers + testes |
| Idempotência contra duplo envio | ✅ | Teste "venda duplicada" |
| Invariante saldo do lote = soma das movimentações | ✅ | Teste dedicado |
| Despesas: valor com mais de 2 casas é arredondado pelo tipo da coluna | 🟡 | A interface valida; chamadas diretas à API arredondam em vez de recusar. Baixo impacto. |
| Datas padrão do servidor em UTC | 🟡 | A interface sempre envia datas locais; valores padrão do banco (ex.: data de ajuste) usam UTC. Exibição usa `created_at`. |

## Performance

| Item | Estado | Observação |
| --- | --- | --- |
| Índices em chaves de negócio, datas e FKs | ✅ | Migrations |
| Políticas RLS com initplan (`in (select …)`) | ✅ | Evita reavaliação por linha |
| Listas limitadas (500) com aviso | ✅ | `LimitNotice`; busca é local sobre os 500 mais recentes |
| Paginação/busca no servidor | ⛔ (P2) | Necessária quando um negócio passar de ~500 itens por lista |
| Bundle JS | 🟡 | 184 KB gzip, sem divisão por rota (otimização futura) |

## Interface, responsividade e erros

| Item | Estado | Evidência |
| --- | --- | --- |
| Estados de carregamento, vazio e erro | ✅ | Componentes `Loading`, `EmptyState`, `ErrorState` em todas as listas |
| Validação no front-end e no backend | ✅ | Formulários + RPCs |
| Mensagens de erro compreensíveis | ✅ | `src/lib/errors.ts` + mensagens das RPCs |
| Mobile sem rolagem horizontal | ✅ | Verificado no E2E (390×844) |
| Sem erros de console no fluxo principal | ✅ | Verificado no E2E |
| Acessibilidade básica (rótulos, foco, roles) | 🟡 | Rótulos associados e foco visível; sem auditoria com leitor de tela |

## Logs, monitoramento, backup e custos

| Item | Estado | Ação |
| --- | --- | --- |
| Logs de banco/API | 🟡 | Disponíveis no painel do Supabase; nenhum alerta configurado |
| Monitoramento de erros no front-end (ex.: Sentry) | ⛔ (P2) | Não integrado |
| Backup | ⛔ | Verificado em 13/12/2026 pela API: nenhum backup listado e PITR desligado (indica plano gratuito, sem backups baixáveis). Antes de dados reais: plano Pro (backups diários) ou rotina própria de `pg_dump`, e um teste de restauração. |
| Custos | 🟡 | Supabase (plano gratuito serve para validação; Pro recomendado em produção por backups) + hospedagem estática (geralmente gratuita) |

## Build, dependências e CI

| Item | Estado | Evidência |
| --- | --- | --- |
| Typecheck | ✅ | `npm run typecheck` |
| Lint | ✅ | `npm run lint` (só avisos de fast-refresh, sem efeito em produção) |
| Build | ✅ | `npm run build` |
| `npm audit` | ✅ | 0 vulnerabilidades na instalação |
| Build exige `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` | ✅ | Sem elas o pacote sairia só com a tela de "configure o .env"; agora o build falha com mensagem clara. Bundle: 184 KB gzip (code-splitting por rota é P3) |
| Workflow de CI (`.github/workflows/ci.yml`) | ✅ | Executando no GitHub a cada push; últimas execuções com sucesso (13/12/2026) |

## Funcionalidades do Documento Mestre

| Módulo | Estado |
| --- | --- |
| Fases 1–3: fundação, compras, estoque, vendas, financeiro, estornos, despesas | ✅ |
| Fase 4: painel, navegação, busca, estados vazios, responsividade | ✅ |
| Contatos | ✅ (módulo opcional) |
| SaaS self-service: assistente de configuração, segmentos, categorias, módulos opcionais | ✅ (testes de banco + E2E) |
| Acréscimo de custo na mercadoria (preparação/conserto) | ✅ (9 testes de banco + E2E) |
| Cadastro de peça por voz ou frase | ✅ (25 testes do interpretador + E2E pelo caminho escrito; microfone real só testável manualmente) |
| Navegação em 4 itens + botão Novo, Estoque com filtros e lucro previsto | ✅ (E2E desktop e 390×844) |
| Fotos de mercadorias | ⛔ (P2) — exige Supabase Storage com políticas |
| Entregas (4.7) | ⛔ (Fase 5) |
| Relatórios além do painel | ⛔ (Fase 5) |
| Comprovante de negociação (seção 5) | ⛔ (Fase 5) |
