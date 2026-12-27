# Eixo do Esporte

**Decisão do Douglas (26/12/2026):** o Eixo do Esporte é o eixo da empresa. Toda a Sports & Tennis se divide nele: produto, etiqueta, layout (VM), venda, compra, comunicação e abertura de loja. A implantação começa pela etiqueta, porque a etiqueta puxa o VM. Vale para todas as lojas de uma vez.

Os nomes: **Viver no Esporte · Começar no Esporte · Praticar no Esporte · Performar no Esporte**, sempre com "no Esporte". Rótulos curtos nas telas internas e relatórios: "Viver", "Começar", "Praticar", "Performar". Nunca "Performance", nem "iniciante / intermediário / avançado", nem "casual" ou "lifestyle" para nomear o eixo em texto que o consumidor ou o cliente vê.

Viver é a base; as três fases são o movimento. Em todo relatório, Viver aparece separado das três fases.

## 1. As definições (Decisão do Douglas)

| Eixo | O que é |
|---|---|
| **Viver no Esporte** | A base: viver o esporte sem se movimentar. É a linha casual (exemplo: tênis de rua, de passeio) e tudo o que não se encaixa nas três fases. Viver no esporte não garante que a pessoa começou, pratica ou performa. |
| **Começar no Esporte** | A pessoa sai do zero. |
| **Praticar no Esporte** | A pessoa vira regular. |
| **Performar no Esporte** | A evolução que vem da regularidade da prática. |

- O princípio do performar é a regularidade na prática. Como cada pessoa evolui, ela mesma descobre; a empresa não define isso por ela.
- O vilão da narrativa, deixar o esporte pra depois, vale para as três fases.
- O nível de movimento da pessoa vem do somatório do que ela compra (item 5). Quem compra em Viver e numa fase está naquela fase; quem só compra em Viver vive o esporte sem se movimentar.
- Quem comprou para uma fase e depois só compra em Viver dá **sinal de desistência**. É sinal, não prova: a prova vem da conversa com o cliente.

**O que o estudo diz:**
- No modelo de desenvolvimento da participação no esporte (Côté), depois da fase de entrada a pessoa pode seguir para o alto rendimento ou ficar na prática recreativa. O modelo foi feito com crianças e jovens. Fontes: https://doi.org/10.3389/fspor.2021.741495 · https://digitalcommons.usu.edu/hper_facpub/105
- A Decathlon divide as linhas de produto por nível de quem usa: 100 para iniciante, 500 para intermediário e 900 para avançado. Fontes: https://www.decathlon.co.uk/c/htc/how-to-choose-kiprun-running-shoes-100-500-or-900_bb56b85f-31b3-4cf4-b236-46c045d966e3 · https://www.decathlon.ca/en/lp/c/decathlon-experience

**Conclusão (não é estudo):** praticar é um lugar onde a pessoa pode ficar, não só uma passagem para performar.

## 2. Eixo do produto

**Regra (Decisão do Douglas):** o eixo do produto é decidido por quem usa o produto e para quê, não pela sola. O grip só diz se o tênis serve para o esporte em si.

| Nível escolhido | Eixos marcados automaticamente |
|---|---|
| Viver | Viver (só a linha casual; não acende nenhuma fase) |
| Começar | Começar |
| Praticar | Começar e Praticar |
| Performar | Começar, Praticar e Performar |

Nas fases a regra é cumulativa. Produto de fase não acende Viver, e produto de Viver não acende fase.

| Exceção | Eixos | Por quê (Decisão do Douglas) |
|---|---|---|
| Tênis de placa de carbono e outros produtos muito fortes de performance | só Performar | Não é indicado para quem está começando. |
| Tênis de pós-treino (recuperação, descanso) | só Praticar | Quem está começando ainda não tem treino de que se recuperar, e o tênis não faz evoluir. |

- **Eixo principal:** produto de fase = a fase mais alta marcada; produto de Viver = Viver. Decide a faixa na loja, em que eixo a venda conta e quanto pesa no nível de movimento. Calculado na consulta.
- **Critério por esporte:** um texto por esporte, escrito pelo Douglas (tabela `EixoCriterio`), dizendo o que põe um produto daquele esporte em cada nível e o que vai para Viver. Sem critério, a tela mostra "falta critério deste esporte".
- **Onde se classifica:** `/admin/eixo` (só admin): filtros por esporte, marca, categoria e eixo ("sem eixo"); escolher o nível marca os eixos da regra; desmarcar para as exceções; edição em lote; contador de produtos com eixo no topo.

## 3. Etiqueta

- Nomes completos, com "no Esporte". Bloco em pilha, como uma escada, com Viver embaixo (a base): PERFORMAR NO ESPORTE, PRATICAR NO ESPORTE, COMEÇAR NO ESPORTE, linha divisória, VIVER NO ESPORTE.
- As quatro linhas aparecem sempre. Acesas = eixos do produto (fundo laranja da marca, letra branca); apagadas = contorno cinza, letra cinza. Cores e versão curta ("NO ESPORTE" uma vez e os quatro verbos) na configuração.
- A etiqueta em livrinho é feita fora do sistema. Por isso `/admin/eixo/etiquetas` gera a folha A4 com o nome do produto e o bloco de cada produto selecionado, para imprimir, cortar e colar na capa. Produto sem eixo não gera bloco: aparece "produto sem eixo".

## 4. Layout (VM)

- Cada esporte tem o seu espaço na loja. Dentro dele, três faixas: Começar, Praticar e Performar no Esporte. Cada produto de fase fica na faixa do seu eixo principal.
- Viver no Esporte tem espaço próprio, com a linha casual, fora das faixas dos esportes.
- O eixo é a base; a cor é secundária (26/12/2026). Ordem: esporte → eixo (faixa) → cor (claros, escuros, coloridos) dentro de cada faixa. Dentro de Viver, por cor. Vale também para a torre de tênis.
- A posição física das faixas e do espaço de Viver em cada loja é definida pelo Douglas no layout da loja. Zero opinião de vendedor.
- Proposta (não é estudo): a faixa Começar fica onde o olho bate primeiro ao entrar, porque é ela que traz cliente novo.
- **Regra 8 do VM:** em cada espaço de esporte, três faixas na ordem Começar, Praticar, Performar no Esporte; cada produto na faixa do seu eixo principal; Viver no Esporte em espaço próprio; dentro de cada faixa e de Viver, organizar por cor (claros, escuros, coloridos). O TenisCash ainda não tem a lista de premissas do VM nem a lista de conferência do vídeo de chegada; quando tiver, a regra 8 e o item "faixas do eixo em ordem" entram nelas.

## 5. Venda: o nível de movimento da pessoa

- **Nível calculado:** itens comprados para a própria pessoa nos últimos 6 meses (prazo editável em `/admin/eixo`). O nível é a fase mais alta entre os eixos principais desses itens; só Viver no prazo = Viver no Esporte; sem compra no prazo = falta dado. É sinal; quem confirma é a conversa.
- **A pergunta na venda:** no PDV, o campo "Nível de movimento" já vem com o nível calculado. O vendedor pergunta: "Vai começar, já pratica, participa de provas ou joga em algum clube?" Vai começar = Começar; já pratica = Praticar; participa de provas ou joga em algum clube = Performar; nenhuma, usa no dia a dia = Viver. O valor confirmado fica na venda (`VendaEixo.eixoPessoa`).
- **É para você?** Se não (presente, filho), os itens dessa venda não entram no nível da pessoa.
- **Seção 17:** o "Nível de movimento" substitui o "Começando agora?". Nível = Começar no Esporte abre "Esporte" e "Aceita que a gente acompanhe pelo WhatsApp da loja?" e cria o registro de iniciante com os contatos dos dias 7, 21, 45 e 80. A Seção 17 não estava no sistema: não houve migração, e os textos das mensagens de acompanhamento (e a de "depois de parou") ainda faltam; a tela mostra isso.
- **Contagem:** na venda por eixo, a venda conta pelo eixo principal do produto; o nível da pessoa tem o seu próprio indicador.
- **Sinal de desistência:** criado na venda para a própria pessoa quando ela já comprou item de fase e esta compra é só de Viver, ou quando o vendedor confirma Viver no Esporte. Vai para a lista do vendedor que vendeu o último item de fase (`/meus-clientes`, "Meus clientes hoje"); se ele saiu, passa aos vendedores ativos da loja. Pergunta pronta: "E aí, ainda tá praticando {esporte}?". WhatsApp só para quem aceitou mensagens da loja; sem aceite, o aviso aparece no PDV quando o vendedor escolhe o cliente. Respostas: continua praticando (sai da lista), parou (fica "parou"; nova compra de fase marca "recomeçou"), continua mas compra em outro lugar ("compra fora"), sem resposta (continua na lista). Um sinal aberto por cliente.

## Onde está no sistema

| O quê | Onde |
|---|---|
| Regras (puras) | `src/services/eixo/regras.js` |
| Banco e dados | `src/services/eixo/banco.js` (tabelas `ProdutoEixo`, `EixoCriterio`, `EixoConfig`, `VendaEixo`, `EixoIniciante`, `EixoIniciante_contato`, `SinalDesistencia`) |
| API | `/api/eixo` (`src/routes/eixo.js`) |
| Classificação | `/admin/eixo` |
| Etiquetas | `/admin/eixo/etiquetas` |
| Vendedor | `/meus-clientes` e o campo "Nível de movimento" no PDV |
| Gestão | card "Eixo do Esporte" (`/gestao/eixo-do-esporte`) e item "Eixo do raio" na Avaliação de ponto (tabela `PontoEixoRaio`) |
| Teste antes de cortar | campos "Teste do eixo" nas transferências do Omnicanal |
| Testes | `node scripts/test-eixo.js` |

---

# Seção 18.1 — Eixo por esporte (Decisão do Douglas, 27/12/2026)

O eixo passa a ser marcado **por esporte**: para cada produto, escolhe-se o esporte e, dentro dele, as fases. Um mesmo tênis pode servir a mais de um esporte, com eixo diferente em cada um (ex.: Skechers Arch Fit = Começar e Praticar em caminhada e em academia; corrida, não).

## Onde está no sistema

| O quê | Onde |
|---|---|
| Lista de esportes (editável) | tabela `EixoEsporte`; tela `/admin/eixo` → "Esportes". Lista inicial com 18 esportes; academia e musculação separados, com a descrição de cada um; futebol de campo, society e futsal separados (proposta do Claude, o Douglas pode juntar) |
| Fases por esporte | tabela `ProdutoEsporteEixo` (produto × esporte, só fases, trava no banco) |
| Esporte principal e Viver | `ProdutoEixo.esportePrincipalId` e `ProdutoEixo.viver`. `ProdutoEixo.eixos` guarda os eixos do esporte principal (faixa da parede, etiqueta e relatórios) e é recalculado a cada gravação |
| Regras puras | `src/services/eixo/regras.js` (`validarProduto`, `eixosEfetivos`, `esporteDaVenda`, `nivelPorEsporte`, `esporteSugerido`, `linhaTambem`) |
| Classificação | `/admin/eixo`: tabela esporte × fase por produto, esporte principal, Viver, critério ao lado de cada esporte; filtros esporte, eixo, marca, categoria, modalidade do cadastro, "sem eixo", "sem esporte principal"; lote que soma o esporte sem apagar os outros |
| Etiqueta | `/admin/eixo/etiquetas`: esporte principal no topo, pilha acesa pelo esporte principal, linha "Também: …" (só nomes quando não cabe); produto sem esporte principal mostra o aviso |
| Venda | PDV (`/loja`): campo "Esporte" acima do nível, aberto com o esporte principal do item de fase mais alto; é o mesmo campo do iniciante (Seção 17). `VendaEixo.esporteId` |
| Nível por esporte | `GET /api/eixo/nivel` devolve `porEsporte`; o campo do nível abre com o calculado do esporte da compra |
| Gestão | card "Eixo do Esporte": filtro por esporte no topo; item 1 com a tabela esporte × eixo (cada peça uma vez, no esporte da compra ou no principal); item 2 pelo esporte principal; item 4 conta o produto em todos os esportes e fases (cobertura) |

## Decisões de implementação (marcadas)

- **Produto de Viver** conta como classificado sem esporte principal (o esporte é opcional para Viver, item 2.1). O contador mostra à parte quantos produtos de fase estão sem esporte principal.
- **Lote:** produto de Viver não recebe fase (fica de fora, com o motivo); produto sem esporte principal recebe o esporte do lote como principal. Lote "Viver" só marca os produtos sem fase.
- **Giro:** vendidas, estoque e transferidas contam pelo esporte principal e eixo principal do produto, a mesma régua nos dois lados da divisão.
- **Migração:** os produtos classificados na Seção 18 com fase foram para a fila "sem esporte principal" com as fases guardadas (`fasesSemEsporte`); ao escolher o primeiro esporte na tela, as fases guardadas entram nele. A coluna antiga não é apagada (o deploy só faz mudança aditiva no banco).
- **VM (item 4):** ordem na loja = esporte principal → eixo principal → cor.
