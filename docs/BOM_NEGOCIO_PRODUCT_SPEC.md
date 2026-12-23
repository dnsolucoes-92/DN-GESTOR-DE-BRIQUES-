# BOM NEGÓCIO — especificação do produto

**Posicionamento:** gestor inteligente de compra e revenda de bens.
**Para quem:** pessoas que compram bens usados ou novos para revender (bicicletas, motos, eletrodomésticos, móveis, celulares, peças).
**Problema:** o revendedor não sabe, antes de comprar, se o negócio vale a pena, e depois não sabe o resultado real de cada peça (compra + conserto + frete × venda).

## Fluxo principal

```
OPORTUNIDADE ──(Comprei)──▶ NEGÓCIO (estoque) ──(Vendi)──▶ FINANCEIRO
 simula, negocia            custo real, preço mínimo     resultado, a receber/pagar
 nada mexe em dinheiro       acréscimos de custo          despesas, movimentos
```

| Etapa | Tela | Regras |
| --- | --- | --- |
| Oportunidade | `/oportunidades` | Registrar não cria estoque nem lançamento financeiro. Estados: Avaliando → Negociando (ao registrar proposta) → Comprado ou Descartado (reabrível). Propostas são imutáveis. |
| Comprei | modal na oportunidade | Converte **uma única vez** (idempotente e seguro com dois cliques simultâneos) em mercadoria com quantidade 1, custo pago e gastos já feitos. Falha no meio não deixa nada pela metade. |
| Negócio | `/estoque/:id` | Mostra etapa derivada (Em preparação / À venda / Vendido / Arquivado), resultado por unidade, margem, retorno e preço mínimo. Link para a oportunidade de origem. |
| Venda | `/vendas/nova` | Já existente: à vista, entrada ou fiado; lucro na hora. |
| Financeiro | `/dinheiro` | Já existente: a receber, a pagar, despesas e movimentos. |

## Fórmulas (src/lib/deal-math.ts — testadas)

- Custo total = aquisição + investimentos
- Resultado = venda − custo total − custos de venda
- Margem = resultado ÷ venda · Retorno (ROI) = resultado ÷ custo total
- Preço mínimo = (custo + despesas fixas + lucro mínimo) ÷ (1 − taxa%) — arredondado para cima ao centavo; inválido com taxa ≥ 100%.
- Exemplo de referência: compra 500 + manutenção 200, venda 1.000 → resultado 300, margem 30%, retorno 42,86% (teste unitário e E2E).

## Entrada por voz

A frase falada (ou digitada) **só preenche o formulário**; nada é gravado sem a pessoa conferir e tocar em Salvar. Áudio não é armazenado (reconhecimento do navegador). Exemplo validado: "Comprei uma bicicleta por 500, gastei 150 com manutenção e quero vender por 1000". Quando a frase traz dois preços ("vender a 300, 400"), o maior é o preço de venda e o menor vira o preço mínimo do negócio.

## Navegação

Principal: **Início · Oportunidades · Negócios · Financeiro**. Secundária: Compras e vendas, Contatos, Configurações (e Administração, só para administradores da plataforma). Botão "Novo": Vi uma oportunidade, Vendi, Comprei, Cadastrar peça.

## Identidade

Preto e branco como base; **azul** para ações e informação; **vermelho** para alertas, despesas e perdas. Ícone: selo de "negócio fechado" preto com detalhe azul.

## Assinatura

Plano único (preço, dias de teste e carência no servidor, tabela `billing_config`; hoje R$ 49,90/mês, 14 dias, 3 dias). Sem assinatura ativa o negócio fica em modo consulta (dados preservados). Cobrança pelo Asaas — **ainda em sandbox**.

## Fora do MVP (deliberadamente)

Multi-moeda, emissão de nota fiscal, integração com marketplaces, previsão de preço por IA, app nativo (o PWA cobre instalação no celular).
