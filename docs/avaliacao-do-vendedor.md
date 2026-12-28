# Avaliação do vendedor (Seção 22)

Decisão do Douglas, 28/12/2026. Uma tela que puxa sozinha, do TenisCash, os números de cada vendedor, para a reunião individual do Douglas com cada um. Ninguém digita nada para montar a avaliação.

- **Admin:** `/gestao/avaliacao-vendedor` (card "Avaliação do vendedor", o 19º da Gestão).
- **Vendedor:** `/minha-avaliacao` (botão "📊 Minha avaliação" no menu da loja). Vê só os números dele.
- **Código:** `src/services/avaliacao/regras.js` (contas), `src/services/avaliacao/banco.js` (dados), `src/routes/avaliacao.js` (`/api/avaliacao`), `public/avaliacao-vendedor.html`.
- **Testes:** `node scripts/test-avaliacao.js` (os 15 da seção, mais formato e acesso).

## Regras (item 0)

1. **Tudo vem do sistema.** Sem dado, a tela mostra "falta dado" com o motivo (ex.: "falta dado: câmera não ligada"), nunca zero.
2. **O vendedor se compara com ele mesmo.** Mês atual (dia 1 até hoje) contra o mês anterior pelos mesmos dias (no dia 10, o anterior vai do dia 1 ao dia 10; dia 31 contra fevereiro vira o último dia de fevereiro). Ao lado, a média dos 3 meses fechados (média dos valores mensais que têm dado). A comparação com a equipe fica escondida e só o admin abre (botão "Comparar com a equipe": média dos vendedores ativos das mesmas lojas, mês atual).
3. **Formato:** dinheiro com 2 casas; percentual e variação com 1 casa, meio para cima (o mesmo `num.js` da Gestão).
4. **Acesso:** admin vê todos. O vendedor vê só os dele: se pedir outro vendedor, o servidor devolve os dele. Equipe, reunião, regras e lista de vendedores: só admin.
5. **Variação:** seta para cima ou para baixo, sem cor de "bom" ou "ruim".

## Os indicadores

Venda = `Sale` com status `completed` e `sellerId` do vendedor, no dia de Fortaleza. Cada indicador é calculado na consulta; nada calculado é gravado.

### Bloco 1 — Volume

| Indicador | Conta | De onde vem |
|---|---|---|
| Vendas (R$) | soma de `Sale.totalAmount` | vendas |
| Clientes atendidos | com câmera ligada: atendimentos atribuídos a ele (`Atendimento.vendedorId`, Seção 21) | Seção 21 |
| Clientes que compraram | sem câmera: clientes diferentes que compraram com ele (conta TenisCash ou cliente da carteira) | vendas |
| Venda por hora trabalhada | vendas ÷ horas | horas do **ponto** (`ClockIn`, entrada → saída no mesmo dia, até 16 h); sem ponto, a **escala** da Gestão (`GestaoEscala`). A conta das horas é a mesma do mecanismo 11 (`horasPonto`/`horasEscala`). Sem nenhum: "falta dado: horas" |
| Conversão | atendimentos dele ligados a venda ÷ atendimentos dele × 100 | Seção 21. Sem câmera: "falta dado: câmera não ligada" |

"Câmera ligada" = alguma loja do vendedor tem contador ativo (`ContadorDispositivo`) que já mandou sinal e foi criado até o fim do período.

### Bloco 2 — Qualidade da venda

| Indicador | Conta |
|---|---|
| Peças por venda | peças vendidas ÷ número de vendas |
| Ticket médio | vendas (R$) ÷ número de vendas |
| Preço médio por peça | vendas (R$) ÷ peças vendidas |
| Venda casada | vendas com tênis ou chuteira que também têm meia ou acessório ÷ vendas com tênis ou chuteira × 100 |
| Desconto médio | (Σ preço de tabela × qtd − Σ preço vendido) ÷ Σ preço de tabela × qtd × 100, nos itens do período |
| Eixo que ele vende | peças por fase (Começar, Praticar, Performar) em % das peças de fase; Viver em % do total. Mesma régua do card Eixo do Esporte (seção 18.1: esporte da compra, senão o principal) e a mesma conta (`vendaPorEixo`) |
| Roupa da marca própria | peças de roupa da marca própria ÷ peças de roupa × 100 |

**Mapa de categorias (para o Douglas conferir na aba Regras).** O item entra pela categoria do produto (texto contido, sem acento e sem maiúscula):
- calçado: `tenis`, `chuteira`;
- meia/acessório: `meia`, `acessorio` (e o item cujo nome começa com "MEIA", mesmo em outra categoria);
- roupa: `roupa`, `vestuario`;
- marca própria (texto na marca): `sports & tennis`, `sports e tennis`, `sports&tennis`, `esportes e tenis`.

A aba Regras lista as categorias vendidas nos últimos 90 dias e em que conta cada uma entra. As listas mudam ali, sem deploy.

**Preço de tabela.** A venda não gravava o preço de tabela. Desde a Seção 22, cada item ganha `SaleItem.precoTabela` = `Product.price` no momento da venda, gravado por SQL logo depois da venda (fora da transação: a venda nunca trava por isso). O preço promocional do card conta como desconto, porque o preço de tabela é o `price`. Venda anterior sem preço de tabela: "falta dado". Se no mês houver itens com e sem, a conta usa os que têm e avisa quantos ficaram fora.

### Bloco 3 — Relacionamento

| Indicador | Conta |
|---|---|
| Cadastros completos | vendas cujo cliente tem cadastro completo ÷ vendas × 100. Venda sem cliente conta como incompleta |
| Ofertas no digital | ofertas registradas pelo botão "Oferecer produto" no período; ao lado, "ofertas que viraram venda" |
| Recompra da carteira em 60 dias | janelas de 60 dias que terminaram no período e em que o cliente voltou ÷ janelas que terminaram no período × 100 |

**Cadastro completo.** O TenisCash não tinha regra de cadastro completo. Proposta em uso, **a confirmar pelo Douglas**: **nome, telefone (WhatsApp) e CPF** (os dados que o PDV pede). Nome com 2 letras ou mais (e diferente de "Cliente"), telefone com 10 dígitos ou mais e CPF com 11 dígitos. A lista muda na aba Regras (campos possíveis: nome, telefone, cpf, nascimento, email, cidade). Os dados vêm da conta TenisCash (`User`) ou, se a venda só tem o cliente da carteira, de `SellerClient`.

**Recompra.** Usa a mesma regra da comissão de recompra (`src/services/recompra.js`, `classify`): cada compra vinculada a cadastro abre um prazo de 60 dias a partir do dia seguinte; venda do mesmo vendedor para o mesmo cliente dentro do prazo é a recompra e fecha o ciclo; só vale desde o início da regra (14/12/2026). Cada prazo aberto é uma janela (`windows`); a janela "terminou no período" quando o último dia do prazo cai no período. Até as primeiras janelas vencerem (fevereiro de 2027), o indicador mostra "falta dado".

## Ofertas no digital (item 2)

- Na carteira do vendedor (`/recompra.html`, a mesma do prazo de recompra), cada cliente com WhatsApp ganha o botão **"Oferecer produto"**. Ele busca o produto (os com estoque na loja dele vêm primeiro), e o sistema abre o WhatsApp (`wa.me`) com a mensagem pronta: nome do cliente, produto, **preço em 10x sem juros com o total pequeno** e o link da foto (`/p/<produto>`). O vendedor revisa e envia: o sistema não manda nada sozinho.
- Cada clique grava uma `OfertaDigital` (vendedor, cliente, produto, loja, horário).
- **Oferta que virou venda:** o cliente comprou o produto oferecido em até 7 dias depois do clique (com qualquer vendedor). O `vendaId` é preenchido na primeira consulta que acha a compra.
- Só o vendedor oferece, e só para cliente da carteira dele (que já comprou com ele): o servidor recusa outro cliente. Admin e conta de loja veem a carteira sem o botão.
- Troca no fiscal (`src/routes/fiscal.js`) também grava o preço de tabela da venda nova.

## A reunião (item 3)

Aba "Reunião", aberta pelo admin para um vendedor:
1. Os números (aba Números): mês atual, anterior, variação e média.
2. O vendedor escolhe **um** indicador para melhorar no próximo mês, a meta em número e como vai fazer em uma frase. **Um por mês**: a segunda escolha no mesmo mês é bloqueada ("um ponto por vez").
3. Nota do Douglas: campo livre (pode ser completada depois).
4. Na reunião seguinte a tela abre com a meta anterior, o resultado (valor do indicador no mês da meta, até hoje se ainda não acabou) e a diferença (resultado − meta). O resultado fica gravado na primeira reunião salva depois que o mês da meta acabou (mês em andamento não congela num valor parcial).
5. Histórico de todas as reuniões. O vendedor vê as metas e o histórico dele em "Minhas metas", sem a nota do Douglas.

## Dados

- `OfertaDigital`: `id`, `vendedorId`, `clienteId`, `produtoId`, `lojaId`, `ts`, `vendaId?`.
- `ReuniaoVendedor`: `id`, `vendedorId`, `data`, `mes` (único por vendedor), `indicadorEscolhido`, `metaValor`, `comoVaiFazer`, `notaAdmin`, `resultadoValor?`, `periodoInicio`, `periodoFim`, `criadoPor`.
- `SaleItem.precoTabela` (fora do modelo Prisma de propósito; ver acima).
- `AvaliacaoConfig` (`id='geral'`): `janelaOfertaVendaDias` (7), `mesesMedia` (3), mapa de categorias, campos do cadastro. `janelaRecompraDias` (60) vem da regra da recompra que já existe (`RECOMPRA_DIAS`).
- Tudo criado no boot de forma aditiva (`ensureSchema`); o deploy não roda `prisma db push`.
