# Roteiro de vídeo do produto (Seção 19)

Tela: **teniscash.com.br/roteiro**. O administrador escolhe só o produto. O sistema pesquisa o produto na internet e escreve o roteiro de um vídeo curto, em que um vendedor fala olhando para a câmera. O vídeo leva a pessoa a se imaginar praticando o esporte com aquele produto.

Código:
- `src/services/roteiro/regras.js`: regras puras, como a conferência, a oferta, a legenda e a confirmação de fatos.
- `src/services/roteiro/ia.js`: as duas chamadas à IA.
- `src/services/roteiro/banco.js`: tabelas e fluxo.
- `src/roteiro/instrucao.md`: instrução da escrita.
- `src/routes/roteiro.js` e `public/roteiro.html`: rotas e tela.

Testes:
- `node scripts/test-roteiro.js` (26 testes de regra).

## Os 8 blocos, sempre nesta ordem

| # | Bloco | Quem escreve |
|---|---|---|
| 1 | Conexão (aviso, nunca pergunta — dono 28/12/2026): "Não deixe o esporte pra depois." | sistema |
| 2 | Empatia: frase `empatia` de `MarcaFrase` | sistema |
| 3 | Imaginar praticando (começa com "Imagina") | IA |
| 4 | Dificuldade do início | IA |
| 5 | Prazer ao fazer | IA |
| 6 | Ganho social | IA |
| 7 | Oferta: nome, parcelas, total e "Nas lojas Sports & Tennis" | sistema |
| 8 | Chamada: frase `chamada` de `MarcaFrase` | sistema |

O produto entra duas vezes e nunca abre o vídeo. A primeira é dentro da cena, como parte do corpo (blocos 3 a 5). A segunda é na oferta (bloco 7). Cada bloco tem uma tomada, que diz o que filmar naquele trecho.

## Regras

1. **Só o produto é escolhido.** O sistema decide o resto:
   - esporte: o esporte principal do Eixo (Seção 18.1);
   - eixo: a fase mais baixa marcada nesse esporte;
   - marco: tabela `EsporteMarco`;
   - preço: o preço de venda;
   - parcelas: `RoteiroConfig.parcelas`, padrão 10 sem juros, pela regra do dono de 15/12/2026;
   - lojas: as lojas Sports & Tennis com estoque do produto. A Loja 04 (e-commerce) e o Baratão ficam fora.
2. **A IA escreve só os blocos 3 a 6**, a linha da legenda e as tomadas. Preço, parcelas e lojas nunca passam pela IA. Nome e marca vão só para a pesquisa.
3. **As frases fixas vêm de `MarcaFrase`**: empatia, plano e chamada.
4. **A IA só usa fato confirmado.** Fato sem fonte não entra. Se a pesquisa não confirmar nada, a IA fala do produto de forma simples ("o tênis no pé").
5. **Palavras proibidas no roteiro** (Seção 19, 28/12/2026): movimento, básico, cabe no bolso, custo-benefício, tuas primeiras semanas, preguiça, não faça isso, você precisa praticar. Ficam em `regras.js` (`PROIBIDAS`).
   - A narrativa geral (`docs/narrativa-da-marca.md`) não tem mais lista desde 26/12. Esta lista vale só para o roteiro, porque a Seção 19 a pediu de novo.
6. **Também é proibido**:
   - desconto, cashback, comissão, porcentagem e preço;
   - promessa de saúde ou de corpo;
   - outra marca;
   - "você precisa".
7. **Ninguém publica sem aprovação.** O roteiro nasce rascunho, e o vendedor só vê depois que o admin aprova.

## Como a pesquisa confirma um fato

- A pesquisa é uma chamada à API da Anthropic com busca na web (`web_search_20260318`), com no máximo `pesquisaMaxBuscas` buscas.
- Um fato é **confirmado** quando aparece no **site oficial da marca** (tabela `MarcaDominio`) **ou** em **2 sites de domínios diferentes**.
- Rede social e fórum não contam como fonte.
- Um link que a busca não devolveu de fato também não conta (proteção contra link inventado).
- Fato que as fontes contradizem fica não confirmado, e o alerta mostra os links.
- A pesquisa fica guardada (`PesquisaProduto`) e é reaproveitada por `pesquisaValidadeDias` (padrão 90). O botão "Pesquisar de novo" refaz na hora.

## Conferência do servidor

Depois que a IA responde, o servidor confere:

- se todos os campos vieram preenchidos;
- se não há palavra proibida nem termo da regra 6;
- se não há número. Passam só a hora do dia, os números do marco e os de um fato confirmado;
- se cada termo técnico está num fato confirmado ou no cadastro;
- a duração: palavras ÷ `palavrasPorMinuto` × 60. Mais de 15% acima do alvo gera o aviso "roteiro longo".

Se a conferência reprova, o sistema gera de novo **uma vez**, mandando a lista de erros. Se reprovar de novo, o roteiro aparece com os erros em vermelho, e o Aprovar fica desligado até alguém corrigir à mão.

## A base de cada bloco

- **Imaginar o processo, e não o resultado.**
  - Pham e Taylor (1999): quem se imaginou fazendo o caminho rendeu mais do que quem imaginou só o resultado.
  - Kappes e Oettingen (2011): fantasiar o resultado pronto baixa a energia.
- **Detalhe dos sentidos.** Green e Brock (2000): quanto mais a pessoa entra na história, mais a história muda a atitude dela.
- **Começo pesado que fica leve.** Schultz (1997): quando vem melhor do que o esperado, o cérebro dá mais recompensa.
- **Ganho social.**
  - Izuma (2008): a boa reputação ativa o mesmo sistema de recompensa do dinheiro.
  - Leary: o sociômetro.

**Aviso:** a ordem dos blocos é montagem do Claude, e nenhum estudo testou essa sequência. Por isso existe a aba **Resultados**. Nela, o admin registra cada post: link, data, loja e visualizações. Ele também pode registrar um post normal do mesmo produto, para comparar. A aba mostra as vendas do produto na loja do post nos 7 dias antes e nos 7 dias depois (`janelaVendasDias`). Isso é um indicador, não uma prova.

## IA usada (sem crédito pago)

Ordem (dono 28/12/2026: "Já tem saldo na antropic"): primeiro a Anthropic; se ela falhar, a Groq e depois o Gemini, sozinho. Antes disso (dono 28/12: "Faça isso sem precisar de crédito em api") a ordem era: a Groq grátis (`IA_GRATIS_URL`/`IA_GRATIS_KEY`, já no Railway): pesquisa com `groq/compound` (busca na web embutida; reserva `gpt-oss-120b` com `browser_search`) e escrita com `IA_GRATIS_MODEL`. Depois o Google Gemini (a chave do Google de 28/12 deu 403, sem permissão para o Gemini) (`GOOGLE_API_KEY`, já no Railway, uso gratuito), com a busca do Google. O modelo é `ROTEIRO_GEMINI_MODELO` (padrão `GEMINI_VISION_MODEL`; reserva `gemini-2.5-flash`). A Anthropic (`ANTHROPIC_API_KEY`, `ROTEIRO_MODELO`) só entra se não houver chave do Google. Os links das fontes vêm do que a busca do Google devolveu de verdade.
