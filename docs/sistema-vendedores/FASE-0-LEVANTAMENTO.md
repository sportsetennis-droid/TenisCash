# Sistema dos Vendedores — Fase 0: levantamento

Data: 04/12/2026. A especificação é a "Sistema dos Vendedores — especificação para o Claude Code", de 03/12/2026, do Douglas.

Nesta fase não foi escrito código. Foram feitas só consultas de leitura no banco de produção e no código. A fase 1 só começa depois que o Douglas aprovar este levantamento.

## 1. O que o histórico de vendas mostra hoje

Fonte: tabela `Sale` em produção, consultada em 04/12/2026. As vendas canceladas ficaram de fora.

| Dado | Valor |
|---|---|
| Vendas lançadas no TenisCash | 3.718, de 05/06/2026 a 03/12/2026 |
| Vendas com cliente identificado | **176 (4,7%)** |
| Vendas sem loja | 1 |
| Vendas sem vendedor | 0 (o campo é obrigatório) |

Clientes identificados são separados pelo que levaram na 1ª compra. A 2ª compra só conta se vier pelo menos 7 dias depois da 1ª, como manda a regra da especificação.

| 1ª compra | Clientes | Voltaram | Mediana até a 2ª compra | Clientes com 60 dias já passados | Voltaram em até 60 dias |
|---|---|---|---|---|---|
| Calçado | 96 | 8 | 56 dias | 77 | 2 |
| Roupa | 14 | 4 | 14,5 dias | 13 | 3 |
| Acessório | 9 | 1 | 122 dias | 9 | 0 |
| **Total** | **120** | **13** | **24 dias** | **99** | **5 (5%)** |

**Conclusão: o histórico não confirma nem nega os 60 dias.** Só 4,7% das vendas têm cliente, então o "5% em 60 dias" mede falta de cadastro, não falta de retorno. A mediana do calçado (56 dias) é compatível com o que o Douglas informou, mas a amostra é pequena: só 8 clientes de calçado voltaram.

Vendas com cliente identificado, últimos 2 meses, por loja (cliente / total de vendas):

| Loja | out/2026 | nov/2026 |
|---|---|---|
| Baratão | 1 / 72 | 0 / 16 |
| Bessa | 6 / 128 | 6 / 204 |
| Campina | 0 / 35 | 0 / 24 |
| Pirâmide (Tambaú) | 5 / 207 | 19 / 313 |
| Tambiá | 0 / 241 | 0 / 281 |

**É o maior bloqueio da prova 1.** Sem cliente na venda, nenhuma métrica de retorno, indicação ou safra existe. A meta da especificação para o vendedor ("compras com cliente cadastrado") tem piso de 90%; hoje o número é perto de 5%.

## 2. ERP Chianca

- No código do TenisCash não existe importação nem exportação de vendas da Chianca. O nome Chianca aparece só no fiscal: certificado, série 1 e layout do cupom.
- No PC (`C:\Chianca`) está o cliente da Chianca: IntegraCH, WS_CHNet e as pastas de emissão de NF-e. Os dados ficam no servidor deles, acessados por web service. Não foi achada nenhuma exportação de vendas com CPF e vendedor.
- **Próximo passo:** perguntar à Chianca se o sistema gera um arquivo diário (CSV ou XML) com CPF do cliente, vendedor, loja, data, itens, valor e custo. Sem isso, o histórico anterior a junho de 2026 não entra na conta.

## 3. Modelo de dados: o que reaproveita, o que falta, o que conflita

| Entidade da especificação | Reaproveita | Falta | Conflita / decisão |
|---|---|---|---|
| Loja | `Store` (nome, código, cidade, ativo, CNPJ por `FiscalIssuer`) | Data de abertura e de fechamento; organização | `active` sem data |
| Vendedor | `User` com `role=seller`: loja, lojas extras, data de admissão, código V001, ativo; cargo em `UserJobTitle` | Nível na Escola; status além de ativo e inativo | Não há tabela de vendedor: **usar o User**, sem criar outra |
| Cliente | `User` (`lgpdAccepted` e data) | Vendedor responsável, loja de origem, origem, aceite de anotações e aceite de mensagens separados, com data | Existem 3 formas de cliente: `User`, `SellerClient` e `CrmContact`. **Proposta: o User é o cliente oficial**, e as outras duas apontam para ele |
| Compra | `Sale`: vendedor obrigatório, loja exigida pelo PDV, cliente, total, `referralCode`. `SaleItem.unitCost` | Código de ação; número da compra do cliente | `Sale.storeId` é opcional no schema, mas o PDV exige. O cliente é opcional, e esse é o bloqueio do item 1 |
| Atendimento | Partes em `CustomerInteraction`, `LostSale` e `SellerProductionDay` | Registro único de atendimento, com ou sem compra | A informação está espalhada em 3 lugares |
| Nota (áudio) | Transcrição já existe no webhook do WhatsApp: Whisper local, sem custo, com Groq ou OpenAI de reserva | Nota com transcrição, resumo e ganchos; o áudio apagado depois | A especificação cita n8n + W-API; **o TenisCash usa a Evolution**, e o fluxo pode rodar nela, sem n8n |
| Significado / Ação | `Campaign` (sem código), `QROffer` (12 placas fixas com cupom) | Ação com código único e QR ligada à venda; Significado | O QR atual é de placa fixa, não um por ação |
| Parceiro | `Partner` (criadores com cupom e comissão) | Tipo academia, time, clínica, escolinha ou arena; responsável na loja | Hoje o Partner é criador de conteúdo. Parceiro de ação pode ser um cadastro separado |
| Indicação | `SellerReferralCode` (código, vendedor, cliente de origem, venda convertida) | Indicação de cliente para cliente, com a trava de CPF novo e compra | Hoje a indicação está presa à jornada de comissão |
| Contato agendado | `SellerTask` (tipos: acompanhamento, pós-venda, reativação), `SellerCustomerAssignment.nextActionDate` | Geração automática de 30 dias, 90 dias e ganchos; lista diária no WhatsApp | Sem gerador automático hoje |
| Escola / Certificação | `SellerTraining`, `Quiz`, avaliação do RH | Trilha, progresso com formador, 5 níveis, página pública | O curso existente é de infoprodutos pagos e não serve para isso |
| Custo mensal | `OperatingExpense` (por loja, usado no Raio-X), `AccountPayable`, `FinTitle` | Custo por mês e por loja com histórico; custo da matriz | Há 3 sistemas de contas a pagar |
| Objetivo / Revisão semanal | `SellerWeeklyInterview`, `SellerMonthlyGoal` (meta em R$) | Objetivo por métrica com piso, meta e referência; RevisãoSemanal | — |
| Consentimento | `Consent` (escopo, data, revogação), `User.lgpdAccepted` | Saída de mensagens que fique gravada | Hoje o "parar" do robô dura só 24 h, em memória |
| Painéis | Ranking e comissão (loja.html), painel de vendas, carteira do vendedor | Painéis de Vendedor, Loja, Ação e Significado da especificação | — |

## 4. Decisões que o Douglas precisa tomar antes da fase 1

1. **Cliente obrigatório na venda.** Proposta: o PDV não fecha venda sem cliente (CPF ou telefone), com um botão "cliente não quis se identificar" que conta contra o piso de 90%. Sem isso, a prova 1 não sai do zero.
2. **Cliente oficial = User; vendedor = User com papel de vendedor.** Nada de tabela nova para os dois; só os campos que faltam (migração só aditiva).
3. **WhatsApp pela Evolution que já está no ar,** sem montar n8n + W-API, reaproveitando a transcrição local que já existe.
4. **Chianca:** alguém pede à Chianca a exportação diária de vendas com CPF e vendedor.
5. **Janela de 60 dias:** fica valendo como proposta até a fase 1 juntar dados. A reconferência acontece depois de 3 meses com o cliente identificado.
