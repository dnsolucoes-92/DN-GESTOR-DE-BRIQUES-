# Status de execução — missão BOM NEGÓCIO (23/12/2026)

Legenda: **IV** implementada e validada · **IP** implementada, validação parcial · **P** pendente · **B** bloqueada · **FE** fora do escopo.

| Fase | Item | Status | Observação |
| --- | --- | --- | --- |
| 01 | Auditoria e reconciliação BN-001…007 | IV | `TECHNICAL_AUDIT.md` |
| 02 | Integridade financeira (stock_version, idempotência, concorrência, estornos) | IV | testes de banco |
| 03 | Multi-inquilino e segurança | IV | `SECURITY_REVIEW.md` |
| 04 | Fluxo Oportunidades → Negócios → Financeiro | IV | E2E |
| 05 | Navegação Início/Oportunidades/Negócios/Financeiro | IV | E2E |
| 06 | Identidade visual preto/branco + azul/vermelho | IV | revisão visual das capturas |
| 07 | Voz com confirmação; grava preço mínimo | IV | unidade + E2E |
| 08 | Fórmula de preço mínimo | IV | unidade; cartão no negócio |
| 09 | PWA (manifesto, ícones, SW, cache limpo ao sair) | IP | instalação em aparelho real não testada |
| 10 | Assinaturas (config central, idempotência, fora de ordem, reembolso, checkout) | IV (sandbox) | cobrança real **B**: chave de produção do Asaas |
| 11 | Painel admin (agregados, auditoria, MFA, sem autopromoção) | IP | MFA real não testado; dono cadastrado como admin em produção (23/12) |
| 12 | Página comercial | IV | sem números/depoimentos inventados |
| — | Backup e restauração | IV | ensaio local com dados reais |
| — | Banco de produção com migrations 0700–0900 | IV | aplicadas em 23/12 com autorização; dados conferidos (ver TEST_REPORT) |
| — | Edge Functions novas em produção | IV | `billing` v4 e `asaas-webhook` v4; recusam acesso sem credencial (401) |
| — | Troca do ramo no Render após homologação | **B** | só pelo painel do Render (dono) |
| — | Rewrite `/*` e cabeçalhos no Render | **B** | painel do Render |
| — | Domínio próprio + SMTP | **B** | decisão do dono |
| — | Hibernação do banco | **P** | plano Pro ou ping periódico |
