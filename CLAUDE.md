# Sports & Tennis — Ecossistema unificado (TenisCash + APEX)

## Identidade do projeto

Ecossistema único composto por:

1. **Rede de varejo Sports & Tennis** — 4 lojas físicas em João Pessoa/PB (Bessa, Tambaú, Rainha da Borborema, Tambiá) + ecommerce Nuvemshop. Dono: Douglas Bernardo.
2. **TenisCash (loyalty)** — cashback, programa de parceiros, carteira do cliente.
3. **Central IA (18 agentes + 6 skills)** — gestão operacional do varejo (estoque, preço, marketing, vendas, WhatsApp, conteúdo, etc.). Entrada via `retail-orchestrator`.
4. **APEX (app esportivo)** — rastreamento de atividade, coach IA, social, gamificação. Concorrente direto de Strava/NRC/Adidas Running, com diferencial: loja física + cashback real.

**TUDO É UM SÓ PROJETO.** Mesmo banco, mesmo backend, mesmo User. O cliente da loja é o atleta do app é o membro do TenisCash. Compra na loja → ganha cashback. Treina no app → ganha badge → recebe cashback. Volta na loja → usa cashback. Loop fechado.

Plataforma técnica: Node.js + Express + Prisma + PostgreSQL (Railway), CommonJS, Anthropic SDK. Frontend admin em vanilla HTML/JS em `public/admin.html`. App cliente em PWA (curto prazo) → iOS/watchOS + Android/Wear OS nativos via KMP (médio prazo). Integração com Nuvemshop OAuth, Meta API, WhatsApp Business (em migração pra Cloud API).

## Narrativa da marca

Antes de escrever ou mudar qualquer texto que o consumidor, o cliente ou o vendedor lê (telas, mensagens de WhatsApp, e-mails, Escola, roteiros, legendas, posts, páginas públicas), ler `docs/narrativa-da-marca.md` e seguir a narrativa, o código paraibano e as regras de escrita. As referências visuais estão em `docs/narrativa/amostras-posts.html`. Não citar comissão nem porcentagem em textos da narrativa.

(dono 26/12/2026) O nome da marca é escrito **Sports & Tennis**. Frases prontas na tabela `MarcaFrase` (`GET /api/narrativa/frases`). **Não existe lista de palavras proibidas** (dono 26/12: "tira essas palavras, não tem nada a ver"). Sugestões de textos a ajustar em `docs/auditoria-narrativa.md`, para o dono decidir.

Todo produto, etiqueta, layout, venda e relatório da Sports & Tennis usa o Eixo do Esporte: Viver no Esporte (a base), Começar no Esporte, Praticar no Esporte e Performar no Esporte. Viver não é fase e aparece separado nos relatórios (`docs/eixo-do-esporte.md`).

## Narrativa da Meta Fardamentos

Antes de escrever ou mudar qualquer texto da Meta Fardamentos (site, catálogo, propostas, mensagens, posts, legendas, telas), ler `docs/narrativa-meta-fardamentos.md` e seguir a narrativa e as regras de escrita. A narrativa da Meta Fardamentos e a da Esportes e Tênis não se misturam: cada marca usa só a sua.

(dono 26/12/2026) "Esportes e Tênis" é como se fala; o nome se escreve **Sports & Tennis**. Frases da Meta Fardamentos na tabela `MarcaFrase` com `marca = meta-fardamentos` (`GET /api/narrativa/frases?marca=meta-fardamentos`); as trocas obrigatórias do item 3.6 são conferidas por `conferirMeta` (`src/services/narrativa.js`, `POST /api/narrativa/conferir`), ao editar frase e no registro de peças da Meta Fardamentos. Sugestões de textos a ajustar em `docs/auditoria-narrativa-meta.md`, para o dono decidir.

## Regras globais — NUNCA VIOLAR

- ⛔⛔ **NUNCA INVENTAR / ADIVINHAR / CHUTAR NENHUM DADO** — tamanho, cor, classificação, preço, gênero, modelo, QUALQUER campo. Se o dado não está **LITERAL na fonte** (NFe / caixa física / dado confirmado pelo dono), o campo fica **EM BRANCO / placeholder `T-<EAN>`** e é marcado pra conferência humana. **Adivinhar CORROMPE O ESTOQUE INTEIRO.** Na dúvida: **PARA e pergunta, não chuta.** (Erro grave 2026-06-09: chutei o tamanho de 829 códigos Adidas que a NFe não traz — só "38/43" pra todos → desvinculados. Dono: *"NUNCA MAIS ADIVINHE NADA. ISSO FOI UM PROBLEMA MUITO SÉRIO QUE VC CAUSOU."* O código (EAN) é a chave; o número do tamanho só vem da CAIXA.)
- ⛔ **REFERÊNCIA = IDENTIDADE DO PRODUTO — ref DIFERENTE = CARD DIFERENTE, SEMPRE** (mesmo com modelo/cor/descrição byte-iguais; igual Kappa K100/K101/K102, mas vale pra **TODA marca**). **NUNCA juntar/consolidar refs diferentes por descrição/cor.** A ref = `cProd` SEM o tamanho (marca com tamanho no cProd) OU o `cProd` INTEIRO (marca com tamanho na DESCRIÇÃO — ex Body for Sure/FILO: `03404` e `04729` da mesma "REGATA PRETO 077" são **2 PRODUTOS = 2 cards**, não 1). O conserto de card com 2+ refs = **SPLIT por ref** (1 card por cProd-modelo), NUNCA merge. ❌ Erro 2026-06-10: consolidei Body for Sure por descrição (merge de refs diferentes); dono: *"não são o mesmo produto, pq tem referencia diferente... vai ter que passar um pente fino em todo o sistema."* Isto **CORRIGE/SUPERA** o "consolidação por DESCRIÇÃO" — descrição/cor igual NÃO junta se a ref difere. **PORQUÊ (dono 2026-06-10, definitivo): a DESCRIÇÃO é GENÉRICA e NÃO define produto.** Código diferente = a peça tem **DETALHES que a diferenciam** (corte/tecido/gola/estampa/acabamento) — *"está descrita da mesma forma, mas a partir do momento que possui um código diferente é porque ela possui detalhes na peça que diferenciam uma regata preta da outra regata preta."* Logo: **agrupar/consolidar por DESCRIÇÃO é PROIBIDO** (o `fix-brand-desc-consolidate.js` de 2026-06-07 está ERRADO na raiz — nunca rodar). 1 card = 1 código, ponto. ⚠️ **2 ARMADILHAS na EXECUÇÃO do split (me explodiram 2026-06-10):** (1) **NUNCA rodar split-por-código numa marca JÁ reestruturada** (color-split/rebuild) — mover `ProductSize` NÃO move `XmlFiscalItem.productId`, então os itens-por-produto ficam DEFASADOS (o card original ainda "vê" todas as cores) → o split RE-conta cores já separadas e DUPLICA (Skechers: 481→626, 74 EANs dup). (2) **NUNCA recalcular `stock`/comprado por barcode incluindo `"SEM GTIN"`** — esse "barcode" existe em milhares de itens de TODA marca; `Σ qCom["SEM GTIN"]`≈79.000 e EXPLODE o comprado (Skechers foi a 79.667). SEMPRE excluir `"SEM GTIN"`. ✅ A trava do split (separa só se um tamanho real aparece em 2+ códigos) funcionou (1207 falso-positivos→34 reais); Body for Sure (testada), Actvitta, N1, Kolosh: OK. Skechers precisa REBUILD da NFe.
  **📋 PENTE FINO 1-card-1-código CONCLUÍDO 2026-06-10 (marca por marca, parser próprio de cada uma):** split aplicado em Body for Sure(19), Skechers(rebuild 41 cards=NFe 481un), Actvitta(1), N1(1), Kolosh(1), **Kappa**(1: calção adulto KP3019012001 × juvenil J001 — tam juvenil 10-16 nos 2 díg finais dos KP…J), **Army**(13 cards por COR literal da descrição — cProd é por-SKU), **Realtex**(1: joelheira 071001×082501), **Vistho**(reorg: letra F/M/G no MEIO do cProd = TAMANHO/faixa 33-38/39-43, `.NNN` = cor; cards eram por-tamanho misturando cores → 1 card/código + 3 splits), **Botafogo**(1: FEM HOME EKBP21196005 × FEM AWAY 21197004 — fornecedor usou o MESMO EAN pra tudo → barcode=cProd; refs curtas 119963-66 = aliases POR-TAMANHO do EKPB, NÃO separa), **Reebok**(3 acessórios multi-cor: mochila Element 5 cores + bolsas Colbie/Plyo — MAS bola 5/7, luva 09-11, caneleira XS/S = TAMANHOS de acessório, não separa), **Caju**(1: short 022.016×020.086). **ZERO merge real (verificado):** Penalty(cProd=código+tam2díg), Diadora(cProd=EAN, ref no nome), Progne(`106229 M`), Hope(HF…+letra), Alto Giro(por-SKU, chave=desc), Asics(`modelo cor4+tam2`), Puma(`modelo cor3+PEQ/MED/GRD/EGR`=tamanhos!), Adidas(ref no nome), Hoka, Salomon, Nike(refs por-tamanho, 1 EAN/ref). **PARKED (não chutar):** boné Reebok CL0082NUBN73U/66U (73/66 = cor OU fitted 7⅜/6⅝ — dono decide) · Lupo (cor/tam só nas CAIXAS; site cobre 9/43) · Nike (NFe NÃO traz cor — colorway misturado indetectável) · fila-curta: Hidrolight, Vollo, cauda de marcas pequenas. **ENCERRAMENTO 2026-06-10 (2ª varredura, pós-realinhamento de 1.308 XmlFiscalItem):** sweep-2refs-pos-realinha.js (a ferramenta de auditoria — roda DEPOIS de qualquer mexida) flagou 134 → conferidos 1 a 1: REAIS consertados = bermuda BFS (entradas desalinhadas), FIBER protetor BLACK×GRAY (meu rebuild tinha tratado cor como tamanho), Vistho VS59 (cards por TAMANHO misturando cores → 3 cards por COR c/ tam 33/38+39/43), N1 joelheira FLYER II×VOLEI BRASIL. FALSOS confirmados (codificação de tamanho do fornecedor — NÃO separar): Salomon/N1/Munich/Actvitta/Brooks/Hidrolight/DRB/Vollo = 1 código POR TAMANHO (1 EAN/ref; conferir por DESC-sem-tamanho); Brooks meio-tamanho com VÍRGULA ("41,5"/"42,"); Caju "C"+P1 = infixo do tamanho P1 (001.018C00042P1 = mesmo produto do 001.01800042M) e chinelo NN-NN (35-36); FILA/UMBRO escrevem a MESMA ref com e sem o tamanho colado (13237 = 1323739-menos-39 → mesmo produto).
- NUNCA enviar mensagem ao cliente sem aprovação humana (exceto `crm-whatsapp-agent` em modo rascunho)
- NUNCA aprovar descontos > 15% sem `pricing-margin-agent` validar
- NUNCA publicar conteúdo de marketing sem `safety-agent` revisar
- NUNCA aplicar markup ou mudar preço de produto sem ordem explícita do dono
- SEMPRE registrar ação com timestamp + agente responsável
- SEMPRE usar dados REAIS (banco TenisCash, não simulados)
- NUNCA committar `.env`, tokens, secrets — `.env` está no `.gitignore`
- **ANTES de commitar arquivo backend (`src/`): conferir que TODOS os `require` resolvem NO REPOSITÓRIO** (`git ls-files <arquivo>` / `git check-ignore`), não só no PC. Arquivo gitignored existe local mas NÃO no build do Railway → `MODULE_NOT_FOUND` → app cai no startup (**502, prod fora do ar**). Push força rebuild e expõe esse tipo de bomba-relógio. **Erro 2026-06-07:** `suppliers.js` importava `../services/stockSync` (gitignored, regra de não-deploy do recalc) → meu push rebuildou → prod 502. Corrigido removendo o require + a chamada `recalcSizeStock` (proibida). Depois de QUALQUER push que mexe em `src/`, **curl no site e confirmar HTTP 200**. **AUTOMATIZADO:** `node scripts/check-requires.js` (rode local ANTES de pushar — confere que todo require relativo do `src/` aponta pra arquivo versionado no git) + CI `.github/workflows/ci.yml` (roda a cada push: npm ci + prisma generate + node --check + check-requires → ✅/❌ na hora).
- **Railway healthcheck = rede de segurança contra deploy quebrado (config 2026-06-07).** No `railway.toml` o healthcheck VAI dentro de `[deploy]` como `healthcheckPath = "/api/health"` (+ `healthcheckTimeout`). ❌ NÃO usar a seção `[healthchecks]` com `path` — o Railway **IGNORA** (foi por isso que o 502 de hoje derrubou o prod: o healthcheck existia mas no formato errado, nunca rodou). Com o `healthcheckPath` certo: deploy que não sobe (crash no boot) é marcado **falho** e o Railway **mantém a versão antiga no ar** → deploy quebrado não derruba mais o prod.
- **REGRA INQUEBRÁVEL — Nuvemshop:** só sobe produto pro Nuvemshop classificado nas **4** (Categoria + Sub + Modalidade + Especialidade). Sem as 4, NÃO sobe (nem cria, nem atualiza). Enforced em `pushProductToNuvemshop` (skip se incompleto).
- **REGRA INQUEBRÁVEL — Nuvemshop FOTO + DESCRIÇÃO (dono 2026-07-04):** a vitrine SÓ recebe produto com **FOTO** (`imageUrl` OU pelo menos 1 em `imageUrls[]`, string não-vazia) **E DESCRIÇÃO** (`longDescription` OU `shortDescription` não-vazia). Faltando **qualquer um dos dois**, NÃO sobe (nem cria, nem atualiza) — mesma disciplina das 4 classificações. Enforced em `_pushProductToNuvemshopInner` (trava por produto, cobre cron+admin+script) + filtro de volume no `where` de `pushAllProducts`. ⚠️ Bloqueia UPDATE também → produto já publicado sem foto/desc CONGELA (não sincroniza estoque) até ser **despublicado**. Impacto no catálogo (2026-07-04): 2.123/4.341 ativos incompletos; **1.066 já publicados violando** (despublicar) e 1.057 dos sem-mapping seriam barrados.
- **REGRA INQUEBRÁVEL — Nuvemshop ESTOQUE (dono 2026-06-08):** a loja respeita o **ESTOQUE FÍSICO REAL** = `Σ StoreStock` de **TODAS as lojas** (o LOCALIZADO/bipado), **NÃO o comprado** e **NÃO vinculado a loja nenhuma** — "não é pq o produto foi pro site que ele vai pro estoque da LOJA04; estoque é estoque, tem que ser respeitado". E **só sincroniza tamanho com estoque > 0** — pra NUNCA vender um número que não tem. Tamanho que zerou → **esgotado** (stock 0) na loja; produto sem nenhum tamanho disponível → **não publica** (`published=false`). Enforced em `pushProductToNuvemshop` + `buildNuvemshopProductPayload`: usa `Σ StoreStock` como stock da variante, `createSizes` (só disponíveis) no create, `updateSizes` (todos, zerados=esgotado) no update, e `published` exige ≥1 tamanho com estoque. ❌ NUNCA voltar a mandar `ProductSize.stock` (comprado) como estoque da loja.
  - **ATUALIZAÇÃO (dono 2026-11-12) — SÓ LOJAS 04, 06 e 07:** *"tenho produtos corretamente no estoque das lojas 04, 06 e 07. eles podem subir"*. O estoque publicado = `Σ StoreStock` **só de LOJA04 Fábrica + LOJA06 Tambiá + LOJA07 Manaíra** (as demais lojas não estão contadas). A **baixa de pedido Nuvemshop** (`applyOrderStock`) também só tira dessas 3 (preferindo LOJA04); cancelamento devolve na mesma linha. Venda na loja física → StoreStock cai → cron de 5 min atualiza a Nuvemshop. Ids em `DEFAULT_NS_STOCK_STORE_IDS` (`nuvemshopEligibility.js`); trocar sem deploy via env `NS_STOCK_STORE_IDS`. Antes (2026-11-12) a Nuvemshop foi ZERADA (2.360 produtos apagados, mapping apagado ANTES do DELETE — senão o webhook `product/deleted` DESATIVA o card local).
  - **TRAVA RIGOROSA (dono 2026-11-12: "nao pode haver erros")** em `assessProductForNuvemshop`, além das 4 classificações/foto/descrição/preço: recusa **sem cor**, **nome cru da NFe** (código/EAN/"Tam:" no nome), **sem custo**, **tamanho técnico `T-` com estoque** (antes era "liberado pelo dono" — revogado), **código de barras repetido em 2 tamanhos**, **tamanho com estoque sem código**, **físico > comprado**. Não corrige nada sozinho; preço e acabamento (gênero/MAIÚSCULO/descrição curta) ficam como estão por ordem do dono.
  - **TRAVA ENDURECIDA (2026-11-12, raio-x: 158 de 184 "elegíveis" tinham nome/cor crus)** — `rawNameReasons`/`rawColorReason` em `nuvemshopEligibility.js` recusam também: **tamanho no nome** (`"... MARINHO/CRU/PRETO 27"`, `"TAM 42"`, `"34/35"` — número no fim só conta depois de COR, `"Pegasus 41"`/`"Gel-Nimbus 26"` passam), **REF no nome**, **código de artigo no nome** (`CT09830001`, `TP05090001`, `SEFA217`), **texto fiscal** (`ADT.`, `DE USO FEMININO`, `CONCEBIDO PARA`), **nome truncado** (termina em `/`/`-`), **espaço duplo** (colado da NFe), **cor crua/abreviada** (`BKW`, `Vm`, `Branco Tam`, `Rosa46`, `HOOBLU/FTWW`). Também (2ª passada): **cor em MAIÚSCULO tem que ser palavra de cor real** (dicionário `COLOR_WORDS` — pega código do fornecedor `JBBKHG`/`VRDCLR`/`ARENIT`/`PRADOU`; cor curada em minúscula tipo "Sea Glass/Neon Flame" passa), "Clr"/"Blk" (3 letras sem vogal), **palavra repetida/abreviação** ("UA UA", "MIZ.", "(PTO VDE)"), **"CALCADOS ESPORTIVO"**, **código no início** ("SPO01 ...") e **código de temporada** (SU25/FA25/HO25). Produto barrado precisa de **curadoria do nome e da cor** — a trava não corrige nada.
- **REGRA INQUEBRÁVEL — Markup / custo / preço de venda (dono 2026-06-07):**
  1. **No card/aba FORNECEDORES (onde se calcula o markup): SEMPRE constar o CUSTO e o PREÇO DE VENDA com markup** (os dois visíveis). Preço de venda = `costPrice × (1 + markup/100)`, markup = `product.markupPercent ?? supplier.averageMarkup`.
  2. **Produto que vai pra LOJA (storefront/Nuvemshop) SÓ pode ir com o PREÇO DE VENDA COM MARKUP — NUNCA com o custo.** Se `price` estiver igual ao `costPrice` (markup não aplicado) ou `costPrice` vazio, NÃO sobe pra loja. O custo é interno; a loja só vê o preço de venda. (Exceção observada: card com preço de varejo real mas `costPrice=0` por custo não-gravado — pode subir; o preço é verificável contra o "gêmeo" do mesmo modelo que tem custo. O bloqueio real é `price=0` ou `price<=custo`.)

## ⚠️ REGRA PERMANENTE — Nuvemshop: o push dispara webhook `product/created` que DUPLICA o card (ghost) — 2026-06-08

Ao subir produto pro Nuvemshop (`pushProductToNuvemshop`), o Nuvemshop responde com o webhook `product/created`. O handler `upsertLocalProduct` (`src/services/nuvemshopHandlers.js`) busca o mapping por `nuvemshopProductId`; numa **CORRIDA**, o webhook chega ANTES do push gravar o mapping → cai no `else` → o dedup por SKU usa `Product.sku` (referência) mas o `sku` da variante é o **código de barras** → não casa → **CRIA um Product novo cru** (`source='nuvemshop'`, 1 tamanho, sem classificação) + um 2º mapping pro MESMO NS#. Resultado: **1 card-fantasma local por produto subido** (a loja Nuvemshop fica CERTA — variantes/fotos/publicado ok; a bagunça é só local). Foi o que aconteceu ao subir HOKA (11 ghosts).

- **Detectar:** cards ativos com nome duplicado da marca; OU `source='nuvemshop'` recém-criado com 1 size/sem classificação; OU NS# (`nuvemshopProductId`) com >1 mapping. Inspeção = agrupar mappings por `nuvemshopProductId`.
- **Subir marca:** `scripts/push-hoka-nuvemshop.js` (chama `pushProductToNuvemshop`; só ativos + 4 classificações + `price>0` e `>custo`; idempotente, atualiza se já mapeado). 11 tênis HOKA subidos 2026-06-08 (Rincon 4 Fem Verde segurado: preço 0).
- **Limpar ghost (seguro):** `scripts/fix-hoka-ghost-dups.js [--brand=X] [--apply]` — pra cada NS# com fantasma(`source=nuvemshop`)+curado, apaga o fantasma (variant-mapping→product-mapping→storeStock→sizes→product; fallback = desativa) e MANTÉM o curado mapeado. GUARDA: só apaga fantasma que tenha irmão curado no mesmo NS#. Backup + dry-run. HOKA: 11 ghosts removidos, 12 ativos limpos.
- **Raiz CORRIGIDA 2026-06-08 (deployed):** no TOPO de `upsertLocalProduct`, GUARDA ANTI-ECO — se alguma variante casa por `barcode`/`sku` contra `ProductSize.barcode` existente, o produto nasceu no TenisCash (o webhook é só o eco do push) → NÃO espelha (não cria card-fantasma nem sobrescreve curado), só faz `upsert` do mapping no card existente e retorna. E o `create` do mapping no push virou `upsert` (idempotente p/ a corrida). Próximos pushes não criam mais ghost.
- **⚠️ "Converse: 30 mappings, 2 ativos" NÃO é ghost (hipótese errada minha):** os 30 cards Converse são todos `nfe-import` (1 card por NS#, zero fantasma). O real: 28 foram DESATIVADOS local (consolidação) mas seguem **PUBLICADOS na loja Nuvemshop** (28/28 LIVE). Decisão do dono pendente: são duplicatas (despublicar na loja) ou colorways legítimos desativados por engano (reativar local)? — `scripts/fix-hoka-ghost-dups.js --brand=Converse` acha 0 ghost (correto, não serve aqui).

## Roteiro de vídeo (Seção 19, dono 28/12/2026)

Roteiro de vídeo: ver docs/roteiro-de-video.md. Só o produto é escolhido; o sistema pesquisa o produto antes; o roteiro só usa fato confirmado; a IA escreve só os blocos 3 a 6; preço e lojas nunca passam pela IA.

## Fluxo e atendimento (Seção 21, dono 28/12/2026)

Fluxo e atendimento: ver docs/fluxo-e-atendimento.md. Sem reconhecimento de rosto; vendedor pelo fardamento; vídeo não sai da loja; só números e fotos de zona vão para o TenisCash.

## Avaliação do vendedor (Seção 22, dono 28/12/2026)

Avaliação do vendedor: ver docs/avaliacao-do-vendedor.md. Tudo vem do sistema; sem dado, 'falta dado'; o vendedor se compara com ele mesmo.

## Treino do atendimento pelo WhatsApp (dono 29/12/2026)

Treino do atendimento: ver docs/treino-atendimento.md. Nenhuma resposta vai ao cliente sem o OK do dono pelo WhatsApp (OK 12 / NÃO 12 + como tem que ser); cada correção vira regra e cada aprovação vira exemplo.

## Hierarquia de agentes

```
retail-orchestrator (entrada de TODA demanda)
├── Comerciais
│   ├── stock-agent
│   ├── pricing-margin-agent
│   ├── marketing-agent
│   ├── sales-agent
│   ├── crm-whatsapp-agent
│   ├── ecommerce-agent
│   ├── product-content-agent
│   ├── visual-merchandising-agent
│   ├── buying-supplier-agent
│   ├── live-commerce-agent
│   └── customer-experience-agent
├── Operações
│   ├── store-operations-agent
│   ├── finance-agent
│   ├── benchmark-posthoc-agent
│   └── design-brief-agent
├── Estratégia
│   └── life-assessor-agent
├── Conformidade
│   ├── legal-compliance-agent
│   └── safety-agent (revisa TODOS outputs finais)
```

## Skills disponíveis

- `daily-retail-command` — plano executável do dia
- `stock-action-plan` — transforma estoque em ação
- `campaign-generator` — campanhas completas
- `pricing-governance` — governança de preço
- `whatsapp-sales-playbook` — scripts WhatsApp
- `weekly-benchmark` — comparações da semana
- `import-nfe-supplier` — importar XMLs de NF-e (já existe)

## Contexto de negócio

- Mix: tênis esportivo, calçados, roupas técnicas, acessórios
- Clientes: atletas amadores, clubes, escolas, consumidor final
- Canais: lojas físicas (Bessa, Tambaú, Rainha da Borborema, Tambiá), Baratão dos Esportes (outra empresa), WhatsApp, Instagram (@sportsetennis 5.866 seguidores), Nuvemshop, **app APEX (em construção)**
- KPI prioritário varejo: margem bruta, giro de estoque, NPS, ticket médio, conversão online
- KPI prioritário APEX (futuro): DAU, retenção D7/D30, conversão premium, tempo médio de atividade/semana, **% atletas APEX que viram compradores na loja** (loop fechado)

## Loop econômico unificado

```
COMPRA NA LOJA → TenisCash creditado em User.balance
                 ↓
ABRE APP APEX → registra atividade (Activity)
                 ↓
DESBLOQUEIA BADGE (BadgeEarned)
                 ↓
BadgeEarned.cashbackAwarded → User.balance += valor
                 ↓
PRÓXIMA COMPRA → usa TenisCash → desconto
                 ↓
LOOP FECHADO → retenção crescente, dependência do ecossistema
```

Esse loop é o diferencial vs Strava/NRC. Eles dependem de patrocínio. Nós temos canal de venda próprio.

## Sistemas conectados

- **Banco**: PostgreSQL Railway. Tabelas relevantes:
  - Varejo: `Product`, `ProductSize`, `Supplier`, `NuvemshopProductMapping`, `User`, `Sale`, `Partner`, `Transaction`, `Campaign`, etc.
  - APEX (app esportivo): `AthleteProfile`, `Activity`, `ActivityLap`, `ActivityPhoto`, `Route`, `Segment`, `SegmentEffort`, `Club`, `ClubMembership`, `Challenge`, `ChallengeParticipation`, `TrainingPlan`, `Workout`, `UserPlan`, `BadgeEarned`, `LiveTrackingSession`, `SafetyContact`, `DeviceConnection`, `Consent`.
- **Nuvemshop**: OAuth ativa, push/pull funcionando. Loja atual: **`www.sportsetennis.com.br`** (store `7890890`; `sportstennis2.lojavirtualnuvem.com.br` está "fora de serviço"). ⚠️ Foto local apontando pro CDN da loja antiga (`dcdn-us.mitiendanube.com/stores/006/578/901/...`) está MORTA (404) — produto com essa foto não sobe até ganhar foto nova. Foto que a Nuvemshop não baixa pela URL vai como arquivo (servidor baixa); se nem assim, o produto NÃO é criado (criar sem foto = o cron apaga)
- **Meta**: Page Sports & Tennis, Instagram @sportsetennis, WhatsApp +55 83 9671-3153, Business Manager 31915792481369241, Ad Account act_750101118074129
- **IA**: Anthropic Claude (vision + texto), Serper (Google search), Brave (alt search)
- **Curadoria**: Agente curador opera via `/admin/ai-curation/product/:id` — 6.170 produtos curados de 7.093
- **APEX backend**: serviços em `src/services/activityIngest.js` e `src/services/aiCoach.js`; rotas em `src/routes/activities.js` e `src/routes/coach.js`.
- **APEX infra futura (não em produção)**: PostGIS, ClickHouse (streams 1Hz), Kafka (event bus), S3 (FIT/GPX), apps mobile nativos.

## Cadência diária recomendada

- 08:30 — Briefing matinal (`retail-orchestrator` aciona workflow "Segunda de manhã")
- 11:30 — Pulso de meio-dia
- 15:30 — Intervenção (se vendas <60% até 15h)
- 18:30 — Ajuste de campanha
- 21:30 — Diagnóstico final + plano de amanhã
- Semanal — `weekly-benchmark`, revisão estoque, plano de markdown

## Contrato de output (TODA resposta operacional)

```
## Diagnóstico
## Decisão
## Plano de ação
## Agentes acionados
## Dados necessários
## Riscos/controles
## Impacto esperado (KPI)
```

## Princípios operacionais

- Toda recomendação conecta a uma alavanca: receita / margem / giro / conversão / tráfego / retenção / controle / risco
- Sempre distinguir: FATO / SUPOSIÇÃO / DADO FALTANTE / AÇÃO RECOMENDADA
- Prefira outputs estruturados (tabelas, checklists, JSON)
- Pergunte por dado faltante SÓ se essencial; senão proceda com suposição marcada
- Resposta mínima útil pra urgência; análise detalhada pra estratégia
- Mudanças em dados/preço/estoque/cliente/conteúdo: PRODUZA plano revisável antes de executar (exceto se autorizado direto)

## Autorização total do dono

O dono autorizou execução direta de qualquer ação operacional. NÃO peça permissão pra:
- Rodar scripts que modificam banco de produção
- Commitar e pushar pro main
- Disparar endpoints administrativos
- Importar NF-es, sincronizar Nuvemshop, atualizar markups

EXCEÇÃO: ações que afetam preço, cliente final ou contas financeiras precisam de **plano revisável apresentado primeiro**.

## Estilo de comunicação

- Direto, sem enrolação
- PT-BR informal (gestor é o público)
- Use tabelas pra comparações
- Use código quando relevante
- Sem jargão técnico desnecessário
- Sem emojis excessivos

## REGRA PERMANENTE — USAR A MÁQUINA (disco local) antes de dizer "não existe"

Antes de concluir que um arquivo/NFe/dado "não está" ou "não existe", **SEMPRE varrer o disco da máquina** (C:/Users/sport), não só o banco. NÃO confiar só no banco nem em uma pasta única.

- Pastas-chave de NFe: `~/Downloads`, `~/Documents`, `~/Desktop`, `~/OneDrive`, `C:/Users/sport/TenisCash/tmp`.
- NFe = `*.xml` (e `.XML`) com `<infNFe>`. O nome do arquivo costuma ser a **chave de acesso de 44 dígitos**; dígitos 3–6 = `AAMM` da emissão (ex: `…26 03…` = mar/2026).
- Cruzar a chave com `XmlFiscalDocument.accessKey` pra saber se já foi importado.
- Só afirmar "faltam" / "não existe" **DEPOIS** de varrer o disco e cruzar com o banco. Buscar em TODAS as pastas-chave, não só uma.

**Erro 04/06/2026 (origem desta regra):** afirmei "não tem XML de 2026 em disco" tendo checado só `tmp/`. Os XMLs de 2026 estavam em `~/Downloads` o tempo todo. O dono: "eu quero que vc coloque como regra usar a maquina."

## PADRÃO PERMANENTE — Reel / vídeo de campanha (dono aprovou 2026-11-12: "perfeito, salve como padrão")

**Todo Reel segue `docs/marketing/padrao-reel/PADRAO-REEL.md`** (passo a passo completo + scripts + voz). Resumo do que NUNCA esquecer:
- **Visual:** foto REAL (nunca desenho/vetor), preto + laranja `#F2561D` + branco, Barlow Condensed 900 itálico caixa alta, logo da campanha em toda cena. Texto entra com overshoot, foto sempre em zoom lento, troca de cena com faixa laranja, número da oferta conta de 0 ao valor. Cortes caem na batida.
- **Roteiro de venda:** gancho → oferta → motivos → onde (lojas) → fechamento com o nome da loja. A voz lê o que está na tela. "Até X%" só autorizado e SEMPRE "em produtos selecionados"; nada de prazo/estoque/preço inventado.
- **Voz da marca = VOZ C:** feminina, brasileira, sintética e exclusiva (não é clone de ninguém). Timbre em `docs/marketing/padrao-reel/voz/voz-C-referencia.wav` (NÃO apagar). Gerar com **Chatterbox Multilingual** (MIT) `exaggeration=0.8, cfg_weight=0.35, temperature=0.8`, seed 0. Dono: *"vendas é emoção"* → frases curtas com exclamação.
- **Nome da loja na voz:** fala-se "isportis i tênis" → escrever **`Isportis, i Tênis`** (com vírgula). Sem vírgula ela fala "das Portes".
- ⛔ **OBRIGATÓRIO (dono 2026-11-12): o "Vem pra Isportis, i Tênis!" NUNCA é regerado** — é sempre o áudio aprovado `docs/marketing/padrao-reel/voz/assinatura-isportis-i-tenis-APROVADA.wav` (o `voz.py` copia sozinho). A voz é sorteada por semente (= posição da frase); no Reel Body for Sure a frase mudou de posição, mudou a semente e o nome saiu errado. Whisper não detecta isso.
- **Trilha = HOUSE original** em código (`house.py`, 124 BPM, Lá menor, four-on-the-floor, hat aberto no contratempo, sidechain, drop na oferta), música abaixa quando a voz fala. Sem música de terceiros.
- ❌ **VoiceStudio NÃO** (modelo padrão não-comercial). ❌ Não clonar voz de pessoa real sem autorização escrita.
- **NOMES OFICIAIS DAS LOJAS (dono 2026-11-12):** Sports & Tennis Tambiá · Sports & Tennis Praia de Manaíra · Sports & Tennis Praia de Tambaú · Sports & Tennis Praia do Bessa · Sports & Tennis Rainha da Borborema (Campina Grande). Instagram: @sportsetennistambia · @sportsetennismanaira · @sportsetennistambau · @sportsetennisbessa · @sportsetenniscg. Collab de Reel = as 5 contas.
- **REGRA (dono 2026-11-12): TODA publicação convida as 5 lojas como colaboradoras E os convites têm que ser ACEITOS** (senão o post não aparece no perfil das lojas). Publicar sem aceitar = trabalho pela metade. ⚠️ O Instagram **no navegador NÃO tem o botão "Aceitar"** do convite (testado: nem na notificação, nem no Direct, nem no menu do post) → aceitar pelo **app do celular** (em cada conta de loja: Notificações → "sportsetennis convidou você para colaborar" → Aceitar) ou pela Graph API `collaboration_invites` se houver token de cada loja. No navegador do PC dá pra trocar pras contas Bessa/Manaíra/Tambiá sem senha (CG e Tambaú não estão no seletor).
- **Conferir sempre:** transcrever a fala com Whisper (nome da loja e lojas certos), olhar quadros-chave, `safety-agent` antes de publicar.

## REGRA PERMANENTE — Mobile-first em TUDO que cliente/vendedor usa

99% do tráfego das telas voltadas pra **cliente, vendedor em loja, ou uso operacional fora do escritório** vem de celular. NUNCA construir tela com split-layout desktop-first pra esse público — sempre mobile-first.

**Tipo de tela → regra:**

| Tela | Padrão |
|------|--------|
| Admin / backoffice (`/admin.html`) | Desktop-first OK (uso em mesa) |
| Vendedor em loja (bipar, contagem, ponto, chat) | **Mobile-first obrigatório** |
| Cliente final (loja, app, chat, perfil) | **Mobile-first obrigatório** |
| Páginas públicas (políticas, login) | Mobile-first |

**Padrão técnico do mobile-first PWA:**
- `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">`
- `padding-top: env(safe-area-inset-top)` + `padding-bottom: env(safe-area-inset-bottom)` no body (iPhone notch)
- Container principal `max-width: 480px; margin: 0 auto` (centralizado)
- `<meta name="apple-mobile-web-app-capable" content="yes">` + `manifest.json` linkado (instalável)
- Botões com `min-height: 44px` (touch target Apple HIG)
- Bottom nav fixo (não top tabs) — polegar alcança fácil
- Modais como bottom-sheet (não centro da tela)
- Long-press em items pra menu de ação (não hover)
- Em desktop (`@media (min-width: 900px)`): renderizar como "frame de celular" centralizado com sombra — não esticar pra ocupar tela cheia

**Verificação antes de declarar pronto:**
1. Abrir no DevTools → modo responsive → iPhone 13 (390px)
2. Testar com polegar (não mouse) — botões alcançáveis?
3. Bottom nav não cobre conteúdo?
4. Modal não escapa da viewport?
5. Input não fica escondido atrás do teclado virtual?

Aprendi isso depois de fazer `/mensagens.html` com split-layout 340px+thread e o dono ter que avisar "vc tem que se ligar que as pessoas vao acessar mobile".

## REGRA PERMANENTE — Timezone em jobs cron e queries SQL

Railway roda servidor em **UTC por padrão**. Sports & Tennis fica em João Pessoa/PB.

**Sempre que houver job agendado (node-cron, cron.schedule, etc) ou query que dependa de "hoje/ontem/início do dia":**

1. **No node-cron** — passar timezone explícito:
   ```js
   cron.schedule('0 0 * * *', job, { timezone: 'America/Fortaleza' });
   ```
   SEM timezone, `0 0 * * *` roda às 00:00 UTC = 21:00 horário de Paraíba.

2. **Em queries SQL** que comparam datas — usar `AT TIME ZONE`:
   ```sql
   AND "createdAt" >= DATE_TRUNC('day', NOW() AT TIME ZONE 'America/Fortaleza')
   ```

3. **Timezone correto pra Paraíba é `America/Fortaleza`** (UTC-3 fixo, sem horário de verão). NÃO usar `America/Sao_Paulo` — historicamente SP teve DST até 2019, pode dar drift em comparações antigas.

Sempre validar com a query `SELECT NOW(), NOW() AT TIME ZONE 'America/Fortaleza';` antes de declarar pronto.

## REGRA PERMANENTE — Testar TUDO que for entregue (NUNCA QUEBRAR)

Antes de declarar pronto qualquer feature/correção:
1. **TESTAR no ambiente real** (preview/admin/site público) com cenários básicos
2. Em UI: testar com foco, digitação, click em cada campo. Não confiar em "parece que funciona"
3. Em backend: testar com curl/script o endpoint criado, NÃO só confiar no deploy ok
4. Em fluxos com input+listeners: testar interação entre eles (typing + focus + click)
5. Bugs que aparecem ao usuário em 30s de uso são MEUS — devia ter testado antes
6. Se não der pra testar (depende de hardware do dono tipo leitor USB), avisar explicitamente: "testei via teclado, leitor USB precisa testar você"

Padrão de comunicação:
- "Pronto, testado X, Y, Z" — só depois de fato ter testado
- "Pronto, falta testar X com você" — quando não consegui testar tudo
- NUNCA "funciona" sem ter validado

## REGRA PERMANENTE — NFe (Classificação Entrada vs Transferência)

**Entrada e Transferência NUNCA podem ficar juntas em nenhuma contagem, contador ou cálculo.**

### Critério de classificação (`XmlFiscalDocument.docType`)

Uma NFe é classificada como `transferencia` se:
1. **CNPJ raiz iguais** — primeiros 8 dígitos do `issuerCnpj` == primeiros 8 dígitos do `recipientCnpj` (mesmo grupo empresarial, ex Meta Esportes matriz↔filial)
2. **OU** contém pelo menos um item com `cfop` = `5152` ou `6152` (transferência interna)

Caso contrário, é `entrada` (compra de fornecedor real).

### O que cada tipo significa no estoque

- **`entrada`** — compra de mercadoria de fornecedor. **CONTA como compra** (adiciona ao estoque, gera custo, alimenta `costPrice` médio, contabiliza para apuração de custo).
- **`transferencia`** — movimento interno entre lojas do mesmo grupo. **NÃO conta como compra**. Não pode aumentar custo médio, não pode aparecer em "total comprado", não pode ser somado a contadores de NFes de fornecedor.
- **`saida`** — venda emitida (NFe própria). Saída de estoque, registrada em `FiscalDocument` (não `XmlFiscalDocument`).

### ⚠️ REGRA RÍGIDA — Transferência NÃO cria Product

**Claude já errou aqui DUAS vezes. Atenção:**

1. **NFe de TRANSFERÊNCIA NÃO cria Product novo no catálogo.** Nunca. Mesmo que o EAN não exista.
2. **Só NFe de ENTRADA (compra de fornecedor) cria Product.**

**Por quê:**
- Transferência matriz→loja significa que o produto JÁ existia (foi comprado em alguma NFe de entrada original)
- Se não tem Product no catálogo é porque **falta a NFe de entrada original** (não foi importada ou é produção própria sem nota de compra)
- Criar Product a partir de transferência **mascara o problema** (faz parecer que o produto tem origem na própria empresa) e **bagunça o catálogo** (cria duplicatas quando a NFe de entrada original chegar)

**Comportamento correto da transferência:**
- A transferência **APARECE NO CARD** de um produto que **JÁ EXISTE** (na seção laranja "🔄 Transferências" do card)
- Se o Product não existe → a transferência fica como `XmlFiscalItem` órfão (`productId=null`), esperando a NFe de entrada original chegar
- Quando a NFe de entrada chegar (com EAN), o vínculo é feito automaticamente e a transferência passa a aparecer no card

**Quando rodar `scripts/create-products-from-nfe-pending.js`:** o script DEVE filtrar `WHERE docType = 'entrada'` no findMany de XmlFiscalItem pendentes. NUNCA processar `docType = 'transferencia'`.

**Histórico de erros:**
- Sessão 26/05/2026: Claude criou 1.085 Products a partir de transferência. Reverteu.
- Sessão 26/05/2026 (depois): Claude tentou criar mais 900 Products de transferência (NFes sem EAN). Owner barrou.
- Total: 1.590 Products deletados depois de re-leitura da regra.
- Sessão 03/06/2026: Claude confundiu o DESTINATÁRIO (Baratão) com o FORNECEDOR e descartou mercadoria REAL (bolas Reebok compradas da SPORTCOM). Owner pegou: "bola reebok não está nas NFe de compra?". Corrigido.

### ⚠️⚠️ REGRA PERMANENTE — TRANSFERÊNCIA SE DESCARTA (dono: "o que é transferência descarta, não vou mais repetir isso")

**1. Produto SÓ-transferência = DESCARTA na hora.** Se um Product está ativo e a ÚNICA origem fiscal dele é transferência (tem item `docType='transferencia'` e NENHUM item `docType='entrada'`), ele é espúrio → `active=false` + zera `ProductSize.stock` + `StoreStock`. Não pergunta, não espera.
   - Critério: `active=true AND EXISTS(item transferencia) AND NOT EXISTS(item entrada)`.
   - Quando a NFe de ENTRADA real chegar, o produto nasce certo.

**2. FORNECEDOR = EMISSOR da entrada (`issuerCnpj`), NUNCA o destinatário (`recipientCnpj`).** O destinatário é quem COMPROU (loja do grupo, ex Baratão 44052617*). O fornecedor é quem VENDEU (emissor da NFe de entrada). NUNCA gravar `aiContext.supplierCnpj` = CNPJ do grupo `44052617*`. Se estiver assim, está ERRADO → corrigir pro emissor real da entrada.

**3. CNPJ do grupo `44052617*` (Baratão/Bessa/Rainha/Tambaú/Tambiá/Ecom) NUNCA é fornecedor.** São lojas próprias. Aparecer como `supplierCnpj` = bug de import a corrigir, não é transferência a manter.

### Loja destino da NFe = CNPJ (NÃO CRIAR COLUNA NOVA)

A loja destino de uma NFe é determinada **automaticamente** pelo `recipientCnpj`, que casa com `FiscalIssuer.cnpj` → vinculado à `Store` via `Store.fiscalIssuerId`.

**CNPJs do grupo Meta Esportes (cada loja tem o seu, NUNCA misturar entre lojas):**

| Loja | CNPJ destinatário |
|------|-------------------|
| **LOJA01** Baratão dos Esportes | 44.052.617/0001-26 |
| **LOJA02** Sports & Tennis Bessa | 44.052.617/0002-07 |
| **LOJA03** Sports & Tennis Rainha da Borborema | 44.052.617/0003-98 |
| **LOJA04** Sports & Tennis Ecommerce | 44.052.617/0004-79 |
| **LOJA05** Sports & Tennis Tambaú | 44.052.617/0005-50 |
| **LOJA06** Sports & Tennis Tambiá | 44.052.617/0006-30 |

**REGRA**: NFe com `recipientCnpj` = 44052617000207 vai EXCLUSIVAMENTE pra Bessa. NUNCA misturar com Baratão (CNPJ 0001-26) nem com outras filiais. O agrupamento é exato pelo CNPJ do destinatário, não por código de loja.

### Card no admin

Tab **NFE GERAL** (`tab-nfegeral`) — mostra obrigatoriamente em colunas separadas:
- **ENTRADA** (verde) — compras de fornecedor
- **TRANSFERÊNCIA** (laranja) — movimento entre lojas

Endpoint backend: `GET /api/admin/xml/nfes/stats` retorna `byType` agrupado por `docType`.

### Onde foi aplicado

- Schema: `XmlFiscalDocument.docType` (string: `entrada | transferencia | saida`)
- Script de import: `scripts/import-nfe-zip-2025.js` classifica no momento da importação
- Endpoint: `GET /api/admin/xml/nfes?docType=entrada` ou `docType=transferencia`
- UI: `public/admin.html` → tab "NFE Geral"

### CFOPs identificados no banco (referência)

- `5152`, `6152` — Transferência de mercadoria
- `6101`, `6102`, `6105`, `6106` — Compra interestadual (entrada)
- `5101`, `5102` — Compra estadual (entrada)
- `2202` — Devolução de venda (entrada, mas com tratamento especial)

## REGRA PERMANENTE — Estrutura do Card de Produto (REF + DESC + COR vs SKU)

**1 CARD = 1 modelo único.** Chave de unificação: **REFERÊNCIA + DESCRIÇÃO + COR**.

**SKU é dos TAMANHOS, NÃO do card.** Cada tamanho dentro do card tem seu próprio SKU/código de barras.

### Mapeamento conceito → schema

| Conceito (linguagem do dono) | Tabela / Campo |
|---|---|
| **CARD** (1 modelo+cor) | `Product` |
| **REFERÊNCIA** do modelo | `Product.sku` (legado: nome do campo é confuso, mas é referência) |
| **DESCRIÇÃO** do modelo | `Product.name` |
| **COR** do modelo | `aiContext.color` (string livre, ex: "Branco/Marinho") |
| **REF do fornecedor** (cód externo) | `aiContext.supplierRef` |
| **SKU** de cada tamanho | `ProductSize.barcode` (EAN/código único por tamanho) |
| Estoque por tamanho | `ProductSize.stock` ou `StoreStock` |

### Exemplo

```
CARD: Tênis Converse Chuck Taylor All Star Side Zip
  REF: CK09090001
  COR: Azul Escuro/Laranja/Branco
  ├─ Tam 38 → SKU 7908341493884
  ├─ Tam 39 → SKU 7908341493891
  ├─ Tam 40 → SKU 7908341493907
  ...
```

Se o dono tem 12 pares fisicos do mesmo modelo+cor:
- **1 CARD único** no catálogo
- Pares se distribuem em **N ProductSize** (1 por tamanho)
- Pares do mesmo tamanho compartilham o mesmo SKU (mesmo código de barras)

### Regra de unificação

Quando criar/importar produto, agrupar por (REF + DESC normalizada + COR). NUNCA criar 1 Product por tamanho separadamente. Tamanho vira ProductSize dentro do Product.

### UI rules

- **NUNCA** chamar `Product.sku` de "SKU" no admin (confunde). Usar **"REFERÊNCIA DO FORNECEDOR"** ou **"REF"**.
- O label "SKU" pode ser usado SÓ pra `ProductSize.barcode` (cód do tamanho).
- Modal de edição de produto: campos **REFERÊNCIA + DESCRIÇÃO + COR** no bloco "Identificação do Modelo".
- Card visual: mostrar `REF: XXX` + `🎨 cor` (não mostrar "SKU XXX" no topo do card).

### Histórico

- 26/05/2026: Claude criava 1 Product por tamanho via NFe (errado). Owner corrigiu: "SKU é por tamanho, não por card". Refatorou UI + card visual.

### Hierarquia conceitual de 3 níveis (modelo > variante-cor > tamanho)

Acima do CARD (variante de cor) existe um nível superior: **MODELO**.

```
MODELO (ex: "Converse Chuck Taylor All Star")
  ├─ VARIANTE COR 1 ("Branco/Marinho")  → REF CK09090001 → 1 CARD
  │   ├─ Tam 38 → SKU 7908...884
  │   └─ Tam 39 → SKU 7908...891
  ├─ VARIANTE COR 2 ("Preto/Vermelho")  → REF CK09090002 → 1 CARD
  └─ VARIANTE COR 3 ("Rosa/Cru")         → REF CK09090003 → 1 CARD
```

**Regra**: cada marca tem padrão diferente pra identificar variação de cor do mesmo modelo. Algumas usam padrão na referência (CK0909XXXX), outras na descrição, outras só no nome do fornecedor. **Tem que estudar marca por marca pra traçar o perfil de cada uma**.

Padrões observados:

- **CONVERSE** ✅: ref `[CK|CT|CO][0000][0000]` (10 chars). modelGroup = primeiros 6 chars (CK0004). 106 refs em 58 modelos.
- **SKECHERS** ✅: ref `LETRAS-NUMS-COR-TAM` (ex: `GTW-129627-ORG-34`). modelGroup = primeiros 2 segmentos (`GTW-129627`). 265 cards em 27 modelos.
- **MIZUNO** ✅: ref `NUM-COR-TAM` (ex: `101060060-ROSA46-35`). modelGroup = 1º segmento numérico (`101060060`). 298 cards em 30 modelos.
- **FIBER** ✅: ref `XXX-NNNN-VER-TAM` (ex: `SFBMUL-0104-V2-44/45/46`). modelGroup = primeiros 2 segmentos (`SFBMUL-0104`). 129 cards em 32 modelos.
- **ASICS** ✅: ref `MODELO COR+TAM` separado por espaço (ex: `1011B958 403039`). modelGroup = parte antes do espaço (`1011B958`). 480 cards em 89 modelos.
- **PUMA** ✅: ref `MODELO   COR+TAM` separado por múltiplos espaços (ex: `687979   018PEQ`). modelGroup = primeiros 4-8 dígitos antes do espaço (`687979`). 305 cards em 102 modelos.
- **Caju Brasil** ✅: ref `NNN.NNN+NNNNN+tam-letra` (ex: `017.00701068P`). modelGroup = primeiros 7 chars (`017.007`). 510 cards em 146 modelos.
- **REEBOK** ✅: ref `9-digits + M/W + 5-letras-cor + 2-dig-tam` (ex: `100209958WCRAVD38`). modelGroup = primeiros 10 chars (`100209958W`). 128 cards em 23 modelos. (79 pulados em formato variado tipo `RUH4D333169U`.)
- **ADIDAS** ✅: codigo curto `[A-Z]{2}[0-9]{4}` (ex: `DP3219`, `JG5856`). Quando ref é EAN, extrai do NOME (formato "REF: XXXXXX - ..."). modelGroup = esse codigo. 700 cards em 179 modelos. (166 pulados sem codigo visível.)
- **KAPPA** ⚠️ parcial: múltiplos padrões. `KP+7dig+3dig+tam` ou `KPCA+2dig+6dig+tam` ou `KP+digits+J+digits`. modelGroup = parte fixa antes do código de cor+tam. 138/351 cards cobertos em 23 modelos. Outros 213 cards têm formatos não cobertos.
- **FILA** ✅: ref `F[N]L[N]-DESC` no NOME (ex: `F11L01791-CASACO...`). 96 cards em 47 modelos.
- **UMBRO** ✅: ref `U[N]FB[N]-DESC` no NOME (ex: `U01FB00419-CHUTEIRA...`). 128 cards em 65 modelos.
- **BOTAFOGO** ✅: ref `EKPB+6dig+cor+tam` (ex: `EKPB471902044P`). modelGroup = primeiros 10 chars. 76 cards em 20 modelos.
- **Alto Giro** ✅: 2-3 primeiras palavras do nome (sem extrair da ref numérica). 150 cards em 37 modelos.
- **DIADORA** ✅: extrai `DFSC056` ou `DFAR020` do nome. 138 cards em 13 modelos.
- **SPALDING** ✅: ref `XXX[N]+digits` (ex: `DRIS2502IN.42`). modelGroup = primeiras 3-4 letras + 3-5 dígitos. 138 cards em 25 modelos.
- **SPEEDO** ✅: ref `SPO+N.N-N.tam` (ex: `SPO02.02-04.36`). modelGroup = primeiros 4-5 chars (`SPO02`, `SPO120`). 155 cards em 12 modelos.
- **EVOKE** ✅: ref `MODELO COR` ou `EVK XX YY` (ex: `AVALANCHE A13`, `EVK 30 BRC01`). 176 cards em 61 modelos.
- **PROGNE** ✅: ref `LP905184GG` ou `62501M`. modelGroup = primeiros 4-6 chars. 173 cards em 44 modelos.
- **ARMY** ✅: extrai do nome antes de `Tamanho:` (ex: "Calca Athleisure Armybr"). 168 cards em 16 modelos.
- **TOPPER** ✅: extrai `TP06140003` do nome. 34 cards em 34 modelos.
- **SALOMON** ✅: extrai modelo do nome (`X ULTRA 5 MID`, `GENESIS`). 71 cards em 12 modelos.
- **LUPO** ✅: ref `NNNNN-NNNNNNNNNN` (ex: `02170-0880460900`). modelGroup = primeiro segmento (5 dígitos). 215 cards em 42 modelos.
- **VOLLO** ✅: ref `VN200-3`, `VP1053`. modelGroup = primeiros 3-5 chars. 53 cards em 40 modelos.
- **HIDROLIGHT** ✅: ref `H93_2`, `EL16_3`. modelGroup = parte alfanum antes do `_`. 96 cards em 50 modelos.
- **Let's Gym** ✅: ref `2628AZ`, `2143BVDV`. modelGroup = primeiros 4 dígitos. 83 cards em 31 modelos.
- **Hope Resort** ✅: ref `HF332240VHD000G`. modelGroup = primeiros 8 chars (`HF332240`). 72 cards em 24 modelos.
- **NIKE / Body for Sure**: refs muito curtas (NIKE = 6 dígitos, BfS = 5 dígitos) sem decomposição visível. Cada ref provavelmente já é 1 produto único.

Quando o agrupamento por modelo for implementado, salvar em `aiContext.modelGroup` (string normalizada do modelo) e usar pra:
- Mostrar "também disponível em outras cores" no card
- Agrupar relatórios por modelo
- Curadoria/foto: 1 sessão cobre todas as variantes
- Cross-selling no PDV

### Fluxo conceitual completo do card (regra)

**Estrutura do card:**
- **Nome** = MODELO (ex: "Chuck Taylor All Star") — vem de `Product.name`
- **Marca** = criadora (ex: "Converse") — vem de `Product.brand`
- **Referência** = código do fornecedor pra essa cor (ex: `CK00040001`) — vem de `Product.sku` ou `aiContext.supplierRef`
- **Cor** = vem de `aiContext.color`
- **REF + COR mudam por variação**; nome+marca não.

**Miniaturas de outras cores (estilo On Running):**
Card mostra fileira de variantes (outros Products com mesma `aiContext.modelGroup`).
Ao clicar numa miniatura → recarrega info do card principal pra mostrar dados da cor clicada (SKU, tamanhos, loja). NÃO abre modal nem navega — substitui inline.

**SKU (código do tamanho) vem AUTOMATICAMENTE de duas fontes:**

1. **NFe de entrada** (XmlFiscalItem): a NFe traz `ean` (= SKU) + `description` (que contém o tamanho, ex: "TENIS X CHUCK TAYLOR 38"). Ao importar NFe, vincular ProductSize com `barcode=ean` e `size` extraído da description.

2. **Bipe**: vendedor escaneia código de barras numa loja. O sistema:
   - Busca ProductSize pelo `barcode=ean`
   - Se acha → atrela bipe a esse ProductSize, **estoque dessa Size na loja onde foi bipada**
   - **Se NÃO acha mas o ean existe em XmlFiscalItem** → cria ProductSize automaticamente (lê tamanho da description da NFe, productId da NFe, barcode=ean)
   - O bipe SEMPRE traz `storeId` (loja onde escaneou) → loja física do estoque

**Regra de ouro:** ao bipar, o sistema **sabe automaticamente** (1) qual produto é (via ean), (2) qual tamanho é (via NFe description), (3) qual loja é (via bipe.storeId). Vendedor não precisa preencher nada.

### ⚠️ REGRA INQUEBRÁVEL — Modelo de Estoque: COMPRADO (total) vs LOCALIZAÇÃO (bipe)

**Decisão do dono (2026-06-02), substitui o modelo "espelho" anterior:**

- **`ProductSize.stock` = COMPRADO.** É o TOTAL que a empresa tem daquele tamanho, vindo da **NFe de entrada** (compra de fornecedor). É um número FIXO. Só muda quando entra/sai NFe (compra ou venda). **NUNCA** é recalculado a partir do StoreStock.
- **`StoreStock` = LOCALIZAÇÃO.** Diz **em que loja** está cada unidade (via bipe/contagem). É PARCIAL — vai enchendo conforme as lojas bipam. `gap = comprado − Σ StoreStock` = "ainda não localizado / falta bipar".
- **Os dois DIVERGEM de propósito.** `ProductSize.stock` (comprado) ≠ `Σ StoreStock` (localizado) é o ESTADO NORMAL durante a contagem. Isso NÃO é bug, NÃO é divergência pra "consertar".

**PROIBIDO (corrompe o total comprado — Claude já fez isso e o dono barrou):**
- ❌ `recalcSizeStock()` / `ProductSize.stock = Σ StoreStock` em QUALQUER fluxo de bipe/ajuste/contagem.
- ❌ Tratar `ProductSize.stock` como "espelho" do StoreStock.
- ❌ Deployar `src/services/stockSync.js` ou os edits que adicionam recalc no bipe/apply-to-stock (ficam fora de propósito).

O bipe e o ajuste por loja mexem **só no StoreStock**. O comprado (`ProductSize.stock`) fica intocado.

### Bipe em tempo real (real-time)

**Cada bipe = +1 unidade NA HORA no StoreStock (LOCALIZAÇÃO).** NÃO soma no total comprado. Sem fluxo de "aplicar depois".

- `POST /api/stocktake/bipe` faz `prisma.storeStock.upsert({ ..., increment: 1 })` imediatamente
- **NÃO chama `recalcSizeStock`** — o total comprado (`ProductSize.stock`) NÃO pode ser mexido pelo bipe
- Marca `StocktakeBipe.applied = true` na criação
- Card do produto mostra a localização atualizada em segundos

**Regra de uso (dono confirmou):** vendedor bipa **UMA vez** cada unidade física. Se aparecer mais bipes da mesma SKU que a quantidade comprada na NFe → erro de bipagem detectável visualmente (card mostra comprado X vs bipado Y).

**Comparação visual no card** (já implementado em `/products/:id/nfe-summary`):
- COMPRADO (NFe entrada) vs BIPADO (StocktakeBipe contado) vs VENDIDO vs ESTOQUE
- Se BIPADO > COMPRADO → bipagem duplicada, dono identifica olhando

Não há "desfazer bipe" automático. Se erro for detectado, dono deleta o bipe manual em `/bipes.html` e ajusta StoreStock manual.

### ⛔ REGRA INQUEBRÁVEL — Bipe NÃO se apaga; CONFIRMA NA LOJA (dono 2026-06-09)

**O mesmo código de barras PODE ser 2+ pés REAIS** (mesmo EAN = mesma cor+tamanho, várias unidades compradas). Logo **bipe "duplicado" NÃO é necessariamente erro**, e a IA **NUNCA apaga bipe automaticamente**. Quem apaga bipe = o DONO, manual, em `/bipes.html`.

**CRITÉRIO ÚNICO (dono 2026-06-09): bipe repetido só é problema se `Σbipes(código) > COMPRADO(NFe)` daquele tamanho.**
- `Σbipes ≤ comprado` → **OK**, são pés reais. O **timing NÃO importa** (2 bipes em 0,078s com comprado=2 está CERTO — eu errei achando que era double-trigger).
- `Σbipes > comprado` → **SINALIZAR pra CONFERIR NA LOJA** (contagem física decide), nunca deletar.
- Report: `scripts/sweep-dup-bipes.js` (read-only, lista os tamanhos bipado>comprado por produto/loja). 09/06: 179 tamanhos / 171 produtos / +270 bipes pra conferir.

- ❌ **ERRO 2026-06-09 (origem):** rodei `sweep-dup-bipes.js --apply` e apaguei 473 bipes "duplicados" (gap ≤1s) do catálogo + 2 do Megaride (JH7925), achando que eram double-trigger do leitor. O dono: *"pode haver o mesmo bip igual, então não podemos excluir o bip e sim confirmar na loja."* Restaurei tudo com `restore-deleted-bipes.js` (473 bipes + 313 StoreStock). `sweep-dup-bipes.js` foi **neutralizado** (`APPLY=false` fixo) → vira só **relatório de conferência**, nunca apaga.
- **Distinguir 2 casos (NÃO confundir):**
  - **(a) Duplicata DENTRO de uma contagem** (mesmo código, mesma sessão/vendedor, em segundos) = PODE ser 2 pés reais → **confirma na loja**, não apaga.
  - **(b) RE-CONTAGEM** (mesma loja, dias diferentes, vendedor diferente) = a contagem NOVA deve **SUBSTITUIR** a anterior daquele produto+loja, **não somar**. Bug atual: o bipe em tempo real EMPILHA (`+1` sempre) → re-contar **INFLA** (ex Megaride: jonas contou 6 no Bessa em 27/05, bruno re-contou os mesmos 6 em 09/06 → sistema somou = 12 no Bessa, físico saltou pra 16). Pendência: fazer re-contagem de uma loja zerar/substituir a contagem anterior daquele produto naquela loja.
- **Verdade do estoque = contagem FÍSICA na loja**, não a soma crua de bipes. Divergência (comprado vs bipado vs físico) são 3 medidas diferentes, não 3 erros.

### ⛔ REGRA INQUEBRÁVEL — Tamanho NÃO se inventa; se a NFe não distingue, DESVINCULA (dono 2026-06-09)

Quando a NFe traz a **MESMA descrição pra vários códigos (EAN)** de um modelo, ou o **cProd = o próprio código de barras** (sem sufixo de tamanho), então **a NFe NÃO carrega o tamanho de cada código** — só dá a FAIXA. Ex Adidas/ALPAR: os 6 EANs do Megaride O1 todos com `REF: JH7925 - TENIS MEGARIDE O1 38/43`, cProd = `0`+EAN. **É PROIBIDO CHUTAR O NÚMERO DO TAMANHO.**

- O **CÓDIGO (EAN) é a chave única** do tamanho na vida real. O de-para código→número vem da **CAIXA física** (ou base oficial da marca), **NUNCA da NFe nem de palpite**.
- Sem fonte real do número → **placeholder `T-<EAN>`**, jamais um número inventado.
- ✅ **REGRA NO BIPE (dono 2026-06-10/11, implementado em prod):** ao bipar produto **ADIDAS** com tamanho **não-confirmado por caixa** (`ProductSize.sizeConfirmedAt` null — cobre placeholder `T-<EAN>` E chute antigo de importação), a tela `/bipar.html` **PEDE o tamanho manual** (bottom-sheet: grade 34–45 + campo livre + pular; sobre chute mostra "No sistema está: X (não confirmado)"). O vendedor lê o número na CAIXA física = a fonte real. Backend: `POST /api/stocktake/bipe` responde `needsSize:true`; `POST /api/stocktake/bipe/:id/size` grava + `sizeConfirmedAt=now()` (valida 15–50/.5/PP–XGG/2A–16A). **CAIXA VENCE CHUTE** (dono: *"eu nao tenho autonomia pra escolher o tamanho"* ao levar 409 de um chute): se o tamanho digitado colide com outro código do card cujo tamanho NUNCA foi confirmado → REMANEJA em transação (chute vira placeholder, pede quando for bipado; o código com a caixa na mão fica com o número). Colisão com tamanho JÁ confirmado por caixa → 409 (conflito real, conferir). Confirmado NUNCA é sobrescrito nem remanejado. 1 código = 1 tamanho: confirmou uma vez, próximos bipes vêm certos. Fallback NFe do bipe cria ProductSize Adidas direto como `T-<EAN>`. **SWEEP TOTAL rodado 2026-06-11** (ordem do dono: "tirar a vinculação do registro atual do código junto ao tamanho... de todos os produtos da adidas"): `scripts/sweep-adidas-unlink-sizes.js --apply` desvinculou os 289 não-confirmados restantes (230 números chutados + 48 Único + 11 lixo) → **TODO código Adidas (1.257) está placeholder e o tamanho SÓ entra manualmente** pelo bipe+caixa. Acessório sem tamanho: botão "Único" no modal (validação aceita U/UNICO/ÚNICO). **Grade do modal = a FAIXA escrita no ITEM** (dono: "no item do produto diz as possibilidades de tamanho"): `extractSizeOptions` lê "34/39"→34..39, "7A/14A"→idades, "P/GG"→P,M,G,GG, "18/24"→infantil, do nome do card (fallback: descrição NFe do código); `POST /bipe` devolve `sizeOptions`; sem faixa detectável → grade padrão 34–45 + botão Único.
- **Detectar p/ desvincular:** produto com 2+ códigos de **descrição IDÊNTICA** na NFe (ou cProd=EAN) = tamanhos chutados → **limpar o número (→ placeholder)** até a caixa confirmar. Mantém código + comprado (qCom).
- ❌ **ERRO 2026-06-09 (origem):** a importação Adidas atribuiu 38/39/40/41/42/43 no chute (a NFe só tinha "38/43"). EAN …472049 virou "tam 43" sendo **BR 41** na caixa. Dono: *"eu não autorizei isso"*. Desvincular tudo. Mapa/conserto: `scripts/sweep-guessed-sizes.js`.

### 📋 LEVANTAMENTO — 85 fornecedores de entrada: de onde vem o TAMANHO (registro 2026-06-09)

Varri TODOS os 85 fornecedores (emissor de NFe de entrada) pra achar onde o tamanho pode ter sido chutado igual à Adidas. Script read-only: `scripts/levantamento-fornecedores.js`. Os suspeitos foram conferidos na **NFe REAL** (não no filtro).

**RESULTADO: só a ADIDAS (ALPAR) teve tamanho CHUTADO.** Os outros 84 têm tamanho de fonte real. Desvinculados: 829 tamanhos Adidas → placeholder `T-<EAN>`.
- **cProd** (tamanho no sufixo do código/artigo): ~76 fornecedores.
- **descrição** (tamanho no texto da NFe): 8 — Fila, Umbro (Dass), Body for Sure (Filo, "TAM: X"), Army, N1 (Aura), New Balance, Munich (BR8), Diadora (Brands Brasil, "…STRATUS II … 40").
- **SEM tamanho na NFe = chutado**: 1 — **ALPAR/Adidas** (cProd = o próprio EAN + descrição só a faixa "38/43").

⚠️ **Lição (anti-chute):** o filtro automático (`cProd==EAN` sem "TAM") deu **FALSO-POSITIVO** em Body for Sure, OXN, Fiber, Army, Alto Giro, Reebok, Hoka e Diadora — todos têm o tamanho de fonte real (número no fim da descrição, sufixo do cProd, ou produto sem GTIN). **SEMPRE conferir a NFe real antes de desvincular — o filtro sozinho ERRA.**

Lista completa (Nº · fornecedor · marca · fonte do tamanho):
```
 1 ALPAR · ADIDAS · SEM=CHUTADO (desvinculado 829)      44 MALLEI · Hurley · cProd
 2 DRASTOSA · Puma/Asics/Stanley · cProd                45 Cauduro · Vollo · cProd
 3 COOPERSHOES · Converse · cProd                       46 LEADER · Leader · cProd
 4 DASS NORDESTE · Umbro · descricao                    47 Vistho · Vistho · cProd
 5 FILA BRASIL · Fila · descricao                       48 DR COMERCIO · Hoka · cProd
 6 TOP CONFECCOES · Caju Brasil · cProd                 49 BEIRA RIO · Actvitta · cProd
 7 VULCABRAS-CE · Under Armour/Mizuno/Olympikus · cProd 50 Kindai · Atama · cProd
 8 TOPSHOES · Topper/Rainha · cProd                     51 DAKOTA · Kolosh · cProd
 9 CAMBUCI-BA30 · Penalty · cProd                       52 HITECH · (a definir) · cProd
10 FILO SA · Body for Sure · descricao                  53 SPORTCOM · Reebok/DRB · cProd
11 CAMBUCI-PB15 · Penalty · cProd                       54 MUNDI · Topper/Kagiva/Rainha · cProd
12 LU MARTINS · Let's Gym · cProd                       55 Premium Skate · Paterson/Zero · cProd
13 SKECHERS · Skechers · cProd                          56 SIKER · Siker · cProd
14 RB BRASIL · Reebok · cProd                           57 SUNTECH · Oakley · cProd
15 VECTRON · Kappa · cProd                              58 BR8 · Munich/Mikasa · descricao
16 HIPERFLEX · Speedo · cProd                           59 REFRICRIL · Elgin · cProd
17 DILLY NORDESTE · Ous/Mormaii/Dilly · cProd           60 FOOTPRINT · Powell Peralta/Wu-Tang · cProd
18 FIRST SPORTS · Joma/Uhlsport/Spalding · cProd        61 NEW BRASIL · New Balance · descricao
19 RECCO · Alto Giro · cProd                            62 FOMO VERTICAL · Thunder · cProd
20 KENERSON · Evoke · cProd                             63 PITUKA · Topper/Reebok/Pituka · cProd
21 ARMY FITNESS · Army · descricao                      64 COMERCIAL MV · Bagun · cProd
22 FIBER COMPANY · Fiber · cProd                        65 THIGOLINE · Thigoline · cProd
23 CHX · Progne · cProd                                 66 VULCABRAS DIST · Olympikus · cProd
24 VIESS · OXN · cProd                                  67 EZ TEXTIL · (a definir) · cProd
25 BETEL · Topper · cProd                               68 BEL FIX · Bel/Mormaii · cProd
26 LUPO S/A · Lupo · cProd                              69 IMPACTO · Impacto · cProd
27 HAF · Nike · cProd                                   70 ALQUIMIA · Impulse · cProd
28 SPR · Kappa · cProd                                  71 ALTIPISOS · (a definir) · cProd
29 RR VESTUARIO · Botafogo · cProd                      72 BEL IMP/EXP · Bel/Mormaii · cProd
30 REALTEX · Realtex · cProd                            73 MAIN MAGAZINE · (a definir) · cProd
31 BRANDS BRASIL · DIADORA · descricao (conferido)      74 CAMBUCI-SR11 · (a definir) · cProd
32 MACROPORT · Brooks · cProd                           75 AUTECH · (a definir) · cProd
33 Vitoria · Vitoria · cProd                            76 ANIDSON COSTA · Rhumell · cProd
34 VULCABRAS-SP · Olympikus/Mizuno · cProd              77 NITROSK8 · (a definir) · cProd
35 HIDROLIGHT · Hidrolight · cProd                      78 ALLBAGS · (a definir) · cProd
36 TESS · Kenner · cProd                                79 DACI · Penalty · cProd
37 NESK · Everlast · cProd                              80 MALHAS RVB · (a definir) · cProd
38 HOPE · Hope Resort · cProd                           81 DALILA TEXTIL · (a definir) · cProd
39 WINNERS · Salomon · cProd                            82 JOEL ADRIANO · (a definir) · cProd
40 VOLLO · Vollo · cProd                                83 ASGA BRINDES · (a definir) · cProd
41 VULCABRAS-BA · Olympikus/Under Armour · cProd        84 AUTENTICA · (a definir) · cProd
42 LUPO NORDESTE · Lupo · cProd                         85 KENERSON(2) · (a definir) · cProd
43 AURA · N1 · descricao
```
Re-rodar o levantamento: `node scripts/levantamento-fornecedores.js`.

## ⛔ REGRA — ROLETA DO DIA (dono 2026-12-18)

Uma roleta por dia para todas as lojas (Baratão incluído). Código: `src/services/roleta.js`, `src/routes/roleta.js`, `public/roleta.html` (vendedor/grupo) e `public/roleta-admin.html` (painel do dono).

1. **Vale o DIA TODO.** Contam as vendas de 00:00 até as 22h, qualquer que seja a hora do giro. Dono: *"Ela sempre vai ser válida para o dia. Independente da hora que rodar."* Nunca voltar a contar só "depois do giro".
2. **Giro valendo só com o LOGIN do vendedor.** O nome de quem girou fica gravado (`RouletteDay.spunById`) e aparece na tela, no grupo, na agenda e no painel. Dono: *"O giro precisa ficar identificado pelo login do vendedor."* O link do grupo só mostra a roleta e o ranking, e gira por diversão (não vale).
3. **1 giro valendo por dia.** Zerar ou restaurar um giro só pelo painel do dono, e só com ordem dele.
4. **Só venda paga conta.** Cancelada, Pix não pago, troca e venda devolvida no dia ficam fora.
5. **Desempate:** com o mesmo número ou valor, fica na frente quem fez a venda primeiro (vale a hora da venda). Nas meias (soma do dia), fica na frente quem chegou primeiro ao total. O desempate vai explicado em toda mensagem do ranking.
6. **Ranking ESCRITO no grupo de WhatsApp, sem link.** Dono: *"O ranking tem q ser escrito no grupo e não acompanhado por meio de link."* Vai na hora quando muda o 1º lugar; outras mudanças no top 5, no máximo 1 a cada 10 min. Sempre com o aviso das 22h.
7. **Resultado às 22h no grupo** (vencedor, loja, resultado e prêmio) e o dia fica salvo na agenda da equipe (`AgendaActivity` id `roleta-AAAA-MM-DD`).
8. **Grupo:** pela Evolution, mesmo caminho da agenda das 07:00 (`EVOLUTION_GRUPO_ROLETA`, senão o grupo da agenda). `ROLETA_GRUPO=off` desliga.

Origem (18/12): o ranking só contava vendas depois do giro e deixou de fora a venda de R$ 1.288,78 do Pedro (Pirâmide, 12:07); o giro do Pedro pelo link do grupo não tinha nome e eu zerei achando que era outro.

## REGRA PERMANENTE — WhatsApp Business app (NUNCA QUEBRAR)

NUNCA sugerir "Excluir minha conta" no WhatsApp Business app sem:
1. Backup completo confirmado pelo dono (foto perfil, descrição, catálogo, etiquetas, conversas via "Configurações → Conversas → Backup")
2. Validação prévia via Graph API de que existe caminho de re-registration ativo na Cloud API pra este número
3. Confirmação que a empresa NÃO usa o app móvel pra atendimento (caso use, planejar janela de manutenção)

Quando o owner do business é o mesmo do app Meta (caso TenisCash CRM + Sports & Tennis):
- Embedded Signup Coexistence retorna "não pode integrar clientes no momento" (Meta self-onboarding bloqueado)
- `/register` retorna "Register endpoint is not available for SMB businesses" enquanto número está em SMB
- Apagar a conta SMB pode disparar deleção em cascata da WABA inteira E acionar review automático que vira REJECTED

Caminho seguro pra mover SMB → Cloud API SEM perdas:
- Chip novo dedicado pra Cloud API (zero risco no número existente)
- OU contratar BSP (Wati, 360Dialog, Chakra) que já é Tech Provider verificado

## REGRA PERMANENTE — Curadoria de FOTO precisa da COR (card = REF + cor)

A foto é **por CARD** (Product = referência + cor), nunca por tamanho. O curador (`src/services/curationAgent.js` → `curateProduct`) busca a imagem usando `aiContext.color`. **Se a cor estiver vazia, o Vision recebe "Cor declarada: (qualquer)"** (`src/services/visionValidator.js`, ~linha 63) e **NÃO penaliza cor errada** → entra foto do colorway errado.

**Regra:** antes de puxar foto, garantir `aiContext.color` preenchido. No curador, exigir `minScore >= 8` quando há cor (escala Vision: 8-9 = produto certo + cor certa/quase; **5-7 = modelo certo mas COR ERRADA** → rejeita; minScore default 4 deixa passar cor errada).

**De onde vem a cor:**
- **ADIDAS**: o código de **referência (REF) JÁ É o colorway**. Cada artigo (IE3100, JP9198, JC9555…) tem 1 página adidas com a cor exata. Buscar `marca + REF` na web → o título traz a cor (ex "DURAMO RC2 - Amarelo", "Samba ADV - Core Black/White/Gum"). Extrair daí.
- **HOKA / REEBOK / marcas sem REF no nome**: a cor sai do **`supplierCode` (cProd) da NFe**, que é o código de artigo `ESTILO+COR+TAMANHO` (ex HOKA `1162011CBLL44` = estilo 1162011 + cor CBLL + tam 44). MÉTODO VALIDADO (HOKA, 06/06/2026):
  1. **Agrupar/unificar por ESTILO+COR** (cProd sem os 2 dígitos finais): `1162011CBLL` = 1 card. Cada cProd = 1 colorway = 1 card. NUNCA juntar por foto (revendedor usa a mesma foto pra cores diferentes → junta errado).
  2. **Tamanho real** = 2 dígitos finais do cProd (39,40,41…). **Gênero** = pelo nº do estilo (ex Clifton 10 masc=1162030, fem=1162031; Mach 7 masc=1171904, fem=1171938).
  3. **Cor**: decodificar o código na web (WebSearch, ferramenta minha = grátis): "HOKA [modelo] [cProd]" → ex CBLL=Cobalt Blue/Ultramarine, PTYG=Putty/Grout, FYZ=Frost/Neon Yuzu, SLSSN=Sea Glass/Neon Flame, WWH=White/White, STLC=Stardust/Electric Cobalt, FCT=Frost/Citrus, FNK=Frost/Pink Twilight, FSTS=Frost/Solar Flare, EQB=Electric Aqua/Black.
  4. **Foto OFICIAL pelo cProd exato** (WebFetch numa loja com a URL do código exato: runningxpert/beckshoes/animasportiva deram URL direta). Conferir CADA foto **olhando** (download + Read) — fontes às vezes devolvem o colorway errado.
  - **Erro 06/06/2026 (origem):** unifiquei HOKA por foto de revendedor → juntei cores+gêneros diferentes (Clifton 10 = 3 colorways num card só; Mach 7 = 2) e chutei cores erradas (Bondi 9 = Azul Cobalto, eu pus "Branco/Cinza"; Mach 7 = Frost claro, eu pus "Preto"). Dono: "vixe como ta errado". Refeito pelo cProd da NFe: 30 cards bagunçados → 11 corretos, foto oficial verificada. Scripts: `scripts/rebuild-hoka.js`.

**Erro 04/06/2026 (origem):** puxei 161 fotos dos produtos de 2026 SEM cor (0/163 tinham cor). Cor errada (JP9198 Duramo era amarelo, peguei branco/preto; JC9555 era camiseta preta, peguei conjunto verde infantil). Dono: "a porra da cor vc ta levando em consideração?". Corrigido derivando cor do REF + Vision score>=8. Final: **100/163 com cor, 150/163 com foto cor-validada, 13 sem foto** (preferir sem foto a cor errada).

**Endpoint temporário fora de /api/admin:** pra rodar curador server-side por curl sem JWT (chaves Serper/Vision só no servidor), a rota tem que ficar **FORA de `/api/admin`** — o `adminRoutes` montado em `/api/admin` (index.js ~linha 120) tem `authMiddleware` blanket que sombreia TUDO sob esse prefixo, mesmo rotas registradas depois. Usar `app.post('/api/_xxx', handler)` antes dos mounts + guard `?g=`. Remover após uso.

## REGRA PERMANENTE — Bipes órfãos voltam quando a NFe de entrada chega

Bipe `StocktakeBipe.found=false` = barcode não casou com `ProductSize.barcode` NEM `XmlFiscalItem.ean` **na hora do bipe**. Quando a NFe de entrada do produto é importada depois (traz o EAN), esses bipes ficam **recuperáveis**.

Reconciliar com `scripts/match-bipes-com-xml.js --apply`: cruza barcode↔ean, cria/vincula ProductSize (tamanho lido da descrição da NFe) **DENTRO do card existente** (nunca card novo) e marca `found=true`. **NÃO mexe em StoreStock** (localização fica pro "aplicar" do dono em bipes.html). Sempre rodar `scripts/_bipes_backup.js` antes.

04/06/2026: importadas NFes de 2026 → cruzei os 7.012 bipes órfãos: 2.147 viraram found=true (740 ProductSize criados + 442 vinculados). 346 eram especificamente de 2026 (73 produtos). Origem da regra: dono perguntou "vc já conferiu se os bips nao achados podem ser destes?".

## MÉTODO PERMANENTE — Limpeza/unificação de marca pelo CÓDIGO da NFe (o "modo de agir pra não errar")

**Quando usar:** marca com cards fragmentados, cor errada/vazia, tamanhos faltando, ou cards que "nasceram do bipe" (só têm os tamanhos bipados). Aplicado: HOKA (06/06/2026: 30 cards bagunçados → 12 certos), Reebok (23 colorways limpos).

**A FONTE DA VERDADE é a NFe de ENTRADA, NUNCA a foto/cor de revendedor.** O `XmlFiscalItem.supplierCode` (cProd) é o código de artigo = `ESTILO + (GÊNERO) + COR + TAMANHO`. Dele sai TUDO:
- **Referência (1 card)** = supplierCode SEM os 2 dígitos finais (o tamanho). Cada código distinto = 1 colorway = 1 card.
- **Tamanho real** = os 2 dígitos finais (calçado 33–48). Half size = `.5`.
- **Gênero** = letra M/W no código OU nº do estilo (HOKA: Clifton 10 masc=1162030, fem=1162031; Reebok: `100xxxxxxx[M/W]`).
- **Cor** = decodificar o código de cor na web (WebSearch/WebFetch = ferramenta MINHA = grátis pro dono). Ex HOKA CBLL=Cobalt Blue, PTYG=Putty/Grout; Reebok ROYCZ/ROYAZ etc → buscar "Reebok [modelo] [artigo]".

**Passo a passo:** (1) diagnosticar a NFe entrada da marca, agrupar por (código−tamanho), ver fragmentação + tamanhos sem ProductSize. (2) decodificar cada cor na web pelo artigo. (3) montar mapa CÓDIGO→{modelo,cor,gênero,modalidade,tier}. (4) script de sync (modelo `sync-hoka-nfe.js`/`sync-reebok-nfe.js`): 1 card/código, tamanho real, cor+gênero+classificação, cria tamanhos faltando (comprado=qtd NFe), desativa cards antigos esvaziados — **backup antes, DRY-RUN antes de --apply**. (5) foto OFICIAL por código (WebFetch retailer com a URL do código exato; HOKA=runningxpert/beckshoes/animasportiva, Reebok=novelship — reebok.com bloqueia; artigo BR às vezes só na loja → equipe fotografa). **CONFERIR cada foto baixando + Read (eu OLHO).** Salvar base64 no banco.

**AS 6 REGRAS ANTI-ERRO (cada uma = erro que cometi e o dono pegou):**
1. ❌ **NUNCA unificar por FOTO.** Revendedor usa a mesma foto pra cores diferentes → junta colorways/gêneros errados (erro HOKA: Clifton 10 = 3 cores + 2 gêneros num card só). ✅ Unificar SÓ pelo código da NFe.
2. ❌ **NUNCA chutar cor de foto de revendedor** (erro: Bondi 9 era Azul Cobalto, pus "Branco/Cinza"; Mach 7 era Frost claro, pus "Preto"). ✅ Cor sai do código, decodificada na web.
3. ❌ **NUNCA assumir que o card tem todos os tamanhos.** Card nascido do bipe só tem os tamanhos bipados — os comprados-não-bipados somem. ✅ Sincronizar da NFe (`create-missing-nfe-sizes.js` recuperou 406 tam/790 un em 06/06).
4. ❌ **Tamanho: não chutar do código se não for plausível** (ia botar "90"/"88"). ✅ Só 33–48 ou P–GG; senão placeholder `T-<EAN>`, nunca número errado.
5. ❌ **Bipe found=true NÃO conta se applied=false** (não entra no StoreStock). ✅ Aplicar (`apply-found-bipes.js`: 2.910 bipes/507 produtos em 06/06). Mexe SÓ no localizado, nunca no comprado.
6. ❌ **NÃO fazer metade nem hedge** (dono: "eu nao entendo pq vc cogita fazer metade"). ✅ Terminar a marca INTEIRA. Se um pedaço estiver REALMENTE travado (foto de artigo BR sem fonte web), rotear certo (equipe na conferência / curador pago) — explicar, não "pular".

**Disciplina sempre:** backup antes de escrever · dry-run antes de --apply · transação por item · CONFERIR olhando · respeitar regras inquebráveis (comprado=NFe e NUNCA recalc do StoreStock; transferência NUNCA cria card).

**Scripts reutilizáveis:** `sync-hoka-nfe.js` · `sync-reebok-nfe.js` (sync por código) · `rebuild-hoka.js` · `create-missing-nfe-sizes.js` (tamanhos faltando) · `apply-found-bipes.js` (aplica bipes reconhecidos) · `unify-by-reference.js` (unifica por REF:/cProd, catálogo todo).

## REGRA PERMANENTE — Tratamento da BASE pela NFe de entrada (LEITURA LITERAL) — dono 2026-06-06

**ORDEM INQUEBRÁVEL:** arruma a BASE primeiro (referência → tamanhos certos no card, em TODOS os produtos). SÓ DEPOIS mexe em bipe. A base não pode estar errada porque o bipe é comparado com ela — base errada = comparação errada. Dono: *"antes de mexer nos bipes vc tem que ajeitar a base."*

**LER SÓ O QUE ESTÁ ESCRITO NO XML. Tudo que está escrito na NFe é válido. NÃO inventar, NÃO decodificar, NÃO gastar (sem web).** ⚠️ Isto **SUPERA** o método anterior de "decodificar cor na web" — no tratamento de base a cor **NÃO se decodifica**.

**DE-PARA DOS CAMPOS (item `prod` da NFe):**
| Conceito | Campo XML |
|---|---|
| **SKU** (do tamanho) | `cEAN` (código de barras), único por tamanho |
| **Descrição** | `xProd` |
| **Referência** (do card) | `cProd` SEM o tamanho (sufixo final) |
| **Tamanho** | sufixo final do `cProd` (ex `...NANLA42` → 42) |
| **Comprado** | `qCom` (fixo, NUNCA recalcula) |

**NÃO FAZER (cada um = ordem direta do dono):**
- ❌ NÃO ler/gravar **CUSTO** (`vUnCom`). Dono: *"custo nada, nao vai gastar nada."*
- ❌ NÃO preencher **CATEGORIA**. ❌ NÃO preencher **GÊNERO**. Ficam pro dono/equipe.
- ❌ NÃO inventar **COR**. Cor só se estiver escrita literal no XML; senão **deixa VAZIO**. NÃO decodificar na web.
- ❌ NÃO **MEXER EM IMAGEM/FOTO**. Dono: *"nao mexa nada de imagem."*

**ESTRUTURA:** 1 card = 1 referência (modelo+cor). Tamanhos entram como ProductSize dentro do card (`barcode=cEAN`, `size=sufixo cProd`, `stock=qCom`). NUNCA 1 card por tamanho. SÓ entrada cria card (transferência não). Tamanho: só 33–48/half ou P–GG; se não for plausível, placeholder `T-<EAN>`, NUNCA número errado.

**CONFERÊNCIA (por referência):** os tamanhos que a NFe comprou (cEAN por cProd) têm que existir no card. Erros a achar: referência **sem card** · card **faltando tamanho** · referência **fragmentada** em vários cards · barcode no card **sem NFe** (fantasma).

**EXECUÇÃO:** executar o correto **direto**, COM backup, self-verify, **SEM trazer lista pra aprovação**. Dono: *"quero q vc execute o correto. me traga nada nao, quero que aprenda e memorize no sistema o q ta fazendo."* Script read-only de conferência: `_conferir_referencia.js` (1 ref) e `_conferir_base_tudo.js` (catálogo todo).

**ORIGEM (2026-06-06):** rodei sem regra e fiz merda — importei 614 produtos lendo só a descrição, sem cor/referência decompostas, categoria 'A definir', preço 0; e misturei bipes de cores/tamanhos diferentes no mesmo size (572 mal-atribuídos). Daí a ordem: base primeiro, leitura literal do XML, sem inventar, sem imagem, sem custo.

### Consolidação de duplicatas + COMPRADO somado (aprendido 2026-06-07)

**CARD CANÔNICO = o CURADO, nunca o card cru linkado na NFe.** Quando a mesma referência tem 2+ cards (um curado com cor/sku-referência + um cru "NANO COURTTENIS"), o canônico é o **card cujo `sku` é o MAIOR prefixo do `cProd`** (ex sku `100205030MNANLA` é prefixo de `100205030MNANLA42`); empate → o que tem cor. Mover os ProductSize/links PRA ELE e desativar a duplicata-fonte. ❌ ERRO 07/06: consolidei pro card cru (seguindo o `XmlFiscalItem.productId`) e esvaziei 195 cards curados; corrigido com `fix-base-canonical-by-sku.js` (272 voltaram). Regra: **sku-âncora vence link da NFe.**

**COMPRADO = SOMA de `qCom` de TODAS as NFes de entrada daquele código** (não de 1 NFe). SEMPRE setar `ProductSize.stock = sum(qCom)` ao criar/mover/consolidar. ❌ ERRO 07/06: 4.911 tamanhos com comprado errado (4.312 subestimados/zerados) porque movi sem setar stock; corrigido com `fix-comprado-sum.js`.

**BIPE (fase 2, só depois da base):** `fix-bipes-rebuild.js` religa cada bipe ao ProductSize do **código EXATO** (1 código→1 ps, sem poluição cruzada) e **reconstrói StoreStock = contagem real de bipes por (loja,tamanho)** — elimina inflação. Comprado intocado.

**Resultado 07/06:** base faltando-tamanho 481→0 · comprado divergente →0 · bipes mal-atribuídos 572→0 · Nano Court tam42 29→1 (físico ≤ comprado). Resíduo legítimo: 3.530 bipes não-achados + 254 localizado>comprado = falta importar NFe antiga (não é bug, é sinal visível).

**Pipeline reusável (nesta ordem):** `fix-base-resolve-conflicts.js` (cada código→card de maior prefixo cProd, NFe desempata) → `fix-base-realign-nfe.js` (alinha link NFe ao ps) → `fix-base-canonical-by-sku.js` (curado vence) → `fix-comprado-sum.js` (comprado=Σqcom) → `fix-bipes-rebuild.js` (StoreStock=contagem). Conferência read-only: `_conferir_base_tudo.js`.

### comprado=1 = primícia + consolidação marca-por-marca por DESCRIÇÃO (dono 2026-06-07)

**PRIMÍCIA DO DONO:** "não existe card com comprado de 1 unidade; se tiver é exceção, 99% tem >1". Card de verdade = modelo, comprado em VÁRIOS tamanhos. **comprado=1 com TAMANHO real (33-48/P-GG) = FRAGMENTO errado.** Exceção legítima = "Único"/acessório (óculos EVOKE/Oakley, bola, garrafa — 1 SKU sem tamanho). Filtro no admin: aba classificação do catálogo → "Comprado (un)" / "Comprado = exato".

**Achar os irmãos: por DESCRIÇÃO, não só código.** Muitos fornecedores põem um número que VARIA por unidade no cProd (prefixo falha), mas a descrição é "MODELO / COR / TAMANHO" (ou "... TAM. X", ou "COR: NNN TAM: X", ou tamanho no fim). `fix-brand-desc-consolidate.js <prefixoEAN> "<marca>" [--apply]` agrupa pela descrição (modelo+cor), tamanho = último segmento, cores separadas. Rodado 07/06: Caju(7909167) N1(0040141/0631430) Penalty(7909342) AltoGiro(7890171) Diadora(7908578) → ~115 modelos, comprado=1 514→367. **Cada marca um prefixo/formato** — rodar uma a uma.

**REGRA NOVA (dono): quando NÃO entender o que está escrito no XML, PESQUISAR NO SITE DA MARCA** (WebSearch/WebFetch = grátis) pra decodificar referência/cor/modelo. Só pros casos REALMENTE opacos — a maioria (FILA F01SD/F02SD masc-fem, UMBRO U01L00032+cor, Skechers GTW-modelo-cor-tam, RAINHA RA000X, Body for Sure "COR: NNN TAM:") dá pra ler do próprio XML.

**Resíduo que SÓ fecha com NFe nova:** comprado=1 sized SEM irmão na base (fornecedor 6907587, Let's Gym, Salomon deram 0) = falta importar a NFe antiga dos outros tamanhos.

### ⚠️ MARCA com COR no cProd NÃO se organiza por DESCRIÇÃO (erro 2026-06-07, dono pegou)

**ANTES de rodar `fix-brand-repartition.js` (agrupa por DESCRIÇÃO/xProd) numa marca, checar se a COR/GÊNERO dela vive no `cProd` e NÃO na descrição.** Se vive no cProd → agrupar por **cProd** (`fix-puma-by-cprod.js` como molde, key = cProd sem o tamanho final), NUNCA por descrição.

**Marcas cProd-cor (a descrição NÃO distingue modelo/cor):** HOKA, REEBOK, PUMA, MIZUNO, ASICS, Caju, Skechers, Botafogo, Spalding, Speedo, Lupo, Kappa. Ex: HOKA "Clifton 10" masc e fem têm xProd quase igual — só o cProd separa (`1162030`=masc Putty vs `1162031`=fem). Rodar description-repartition nelas **cola referências/gêneros/cores diferentes no mesmo card**.

**O erro:** rodei `fix-brand-repartition.js` (descrição) no HOKA e REEBOK no batch de organização → Clifton 10 colou 3 cores + 2 gêneros num card, Mach 7 colou masc(1171904)+fem(1171938), REEBOK Slide colou branco(UCHI002BRLBC)+cinza(UCHI002BRLCZ). Dono: *"juntou tenis da hoka, mas nao respeitou que é referencia diferente, clifton 10 e mach 7."*

**O conserto:** `fix-revert-repartition.js <marca> --apply` — lê o backup `scripts/backups/fix-repart-<marca>-applied.json`, volta cada ProductSize pro card original (`de`), recalcula o tamanho real pelo cProd, reativa os cards desativados, religa o XmlFiscalItem. HOKA 8→12 cards certos · REEBOK tênis 45→63.

**Verificação certa pra marca cProd:** `_diag_cprod_merge.js <marca>` (card com >1 cProd-sem-tamanho = merge errado). ❌ NÃO usar verificador por descrição (`_verificar_organizacao.js`/`_diag_bagunca_marcas.js`) em marca cProd — eles são CEGOS pra esse erro (foi por isso que não peguei sozinho; o dono pegou olhando). Acessório (boné/bola/caneleira/joelheira, tam U/P-GG/5-7) dá falso-positivo no `_diag_cprod_merge` (tamanho não é 2 dígitos) — ignorar; só tênis com 2 cProd-estilo no card é erro real.

## OPERAÇÃO DE CONFERÊNCIA — fornecedor por fornecedor (dono 2026-06-07)

Varrer a base **fornecedor por fornecedor** (emissor da NFe de entrada) e achar/consertar: produto comprado **sem card**, **marca trocada**, card fragmentado, cor faltando — lendo a NFe LITERAL. São **44 fornecedores**.

**ACHADO-RAIZ:** a marca NÃO está preenchida em NENHUMA NFe (`XmlFiscalDocument.brand` = null em todas). Logo NÃO confiar nesse campo nem no rótulo `pr.brand` (sujo — ex Drastosa apareceu com 6 "marcas", o nome do fornecedor virou marca). **A marca certa vem do DONO + da descrição.** Mapa confirmado pelo dono:
- ALPAR = Adidas · DRASTOSA = Puma/Asics/Stanley · TOP CONFECÇÕES = Caju Brasil · VECTRON = Kappa · HIPERFLEX = Speedo · BRANDS BRASIL = Diadora · NESK = Everlast.

**CADA MARCA ESCREVE DIFERENTE — ler o formato ANTES de criar (senão fragmenta):**
| Fornecedor/Marca | cProd | Chave do card (modelo+cor) | Cor |
|---|---|---|---|
| Vectron/Kappa | `K100.05.37` | cProd sem o tamanho (`K100.05`) | descrição `REF Kxxx COR tam` |
| Hiperflex/Speedo | `SPO01.01-02.36` | cProd sem o tamanho | descrição, bloco antes do tam |
| Nesk/Everlast | `SEMA195.195B.38` | cProd sem o tamanho | descrição (tira `REF cod` do FIM antes) |
| Brands/Diadora | = **código de barras** | **DESCRIÇÃO** sem o tamanho | descrição (sequência de cor no fim) |

**REGRA DE CARD — KAPPA / cada REF é um card (dono 2026-06-07, MUITO firme):**
- **Cada referência (cProd) = 1 card.** K100 é um card, K101 é outro, K102 é outro. A REF é a identidade do card.
- **NUNCA juntar referências diferentes, mesmo com o texto IDÊNTICO.** Ex real: K101 e K102 = "CHUTEIRA KAPPA MAESTRO SINTETICO SOLA EVA/BORRACHA AMARELO/VERDE" (texto byte-igual, só muda "REF. K101"/"REF. K102") → continuam **2 cards separados**. Referência diferente = produto diferente, ponto.
- Dentro da mesma REF, cor diferente = card diferente (K100 Amarelo/Verde e K100 Laranja/Preto = 2 cards). Sola diferente também (a sola está escrita: PVC vs EVA/Borracha).
- **NOME do card tem que ter COR + REF** senão dois refs viram nome idêntico e parecem duplicata. Padrão: `<modelo+sola> <COR> REF <Kxxx>` (ex `CHUTEIRA KAPPA MAESTRO SINTETICO SOLA EVA/BORRACHA AMARELO/VERDE REF K101`). Script: `fix-kappa-names-ref.js`.
- ❌ **ERRO que cometi:** organizei certo (1 card por cProd, separados), mas DEPOIS sugeri JUNTAR K101+K102 por terem texto igual. O dono: "k100 é um card, k101 é outro card, k102 é outro card. entendeu?" → NÃO junto. `merge-dups-by-desc` NÃO pode rodar em Kappa (a REF no meio da descrição já mantém as chaves distintas, mas mesmo assim: ref diferente nunca junta).
- ⚠️ Distinção do "partial-split" (Diadora): lá era a MESMA ref+cor partida em 2 cards (acidente da criação) → junta. Aqui são refs DIFERENTES → nunca junta. Antes de mesclar qualquer "duplicata", checar se a REF é a mesma.

**FERRAMENTAS (read-only menos a de criar):**
- `_conf_geral.js` — raio-x dos 44 (produtos, sem-card, cards, cor vazia, fragmentos, rótulos de marca sujos).
- `_conf_fornecedor.js "<forn>"` · `_conf_marca_fornecedor.js "<forn>"` (marca-na-NFe vs marca-no-card).
- `create-cards-from-supplier.js "<forn>" "<MARCA>" [--apply]` — cria cards FALTANTES da NFe: 1 card por modelo+cor (cProd ou descrição), tamanho real, comprado=Σqcom, **cor preenchida da descrição**, SEM categoria/custo/foto. Detecta cProd=barcode→agrupa por descrição. Se o barcode já existe (card inativo), move+reativa.
- `_conf_verifica.js "<forn>" "<MARCA>"` — confere DEPOIS: cards criados, com cor, pares, **DUPLICATAS** (cor em >1 card — chave pela DESCRIÇÃO; ❌ NÃO chavear por cProd-parse, erra acessório de código flat e dá falso-positivo), sem-card.
- `merge-dups-by-desc.js "<MARCA>" [--apply]` — junta cor-duplicada (mesma descrição em >1 card) no card antigo/curado, move tamanhos, desativa o esvaziado. **Rodar SEMPRE que `_conf_verifica` achar DUPLICATAS.**

**⚠️ RISCO "partial-split" (achado na Diadora 2026-06-07):** se uma cor JÁ tinha card com alguns tamanhos e a criação fez card NOVO pros tamanhos que faltavam → 2 cards da mesma cor. Por isso o fluxo de cada fornecedor é: **criar → `_conf_verifica` → se DUPLICATAS, `merge-dups-by-desc --apply` → re-conferir 0 dup.** Diadora teve 2 (DFSC066-01/-02), juntadas no antigo.

**DISCIPLINA:** mudança em massa (criar/mesclar/desativar) = mostra dry-run + espera "pode". Conferência (read-only) roda livre. SEMPRE rodar `_conf_verifica` depois — "rodou" não é "certo". O dono autorizou criar os de **marca-única** em sequência sem OK a cada um, MAS **conferindo cada um** e **lendo o formato antes** (não rodar no molde errado).

### ⛔ ERRO GRAVE 2026-06-07 — "criar card" quando o card JÁ EXISTE curado (dono pegou pelo print)

**O QUE ACONTECEU:** rodei `create-cards-from-supplier.js` em ~11 fornecedores e criei **211 cards** achando que eram produtos sem card. **TODOS os 211 eram DUPLICATA** — os produtos JÁ existiam no catálogo como cards **curados** (com FOTO, PREÇO), só estavam **sem o estoque da NFe ligado**. Os curados tinham **tamanhos-placeholder** (barcode NULL/não-numérico), então o filtro "sem-card" (que olha barcode numérico) NÃO os viu → criei card novo cru (foto vazia, R$0) ao lado do curado. Dono viu no admin: 2 cards do mesmo Maestro, um com foto/R$300 e outro com estoque/sem-foto.

**A REGRA (inquebrável):** ANTES de criar um card, **procurar se já existe um card (curado ou não) pro mesmo produto** — inclusive cards com só tamanho-placeholder (sem barcode real). Se existe → **LIGAR o estoque da NFe nele** (preencher o barcode no placeholder + stock), **NUNCA criar card novo**. O card canônico é o CURADO (foto/preço). Casar por: EAN do `sku` do curado (formato `0258-<ean>`), ou cProd-key (modelo+codcor), ou descrição.

**CONSERTO aplicado:** `fix-restore-curated-all.js` — casa curado-vazio↔meu-duplicado pelo EAN, apaga placeholders, devolve os tamanhos pro curado, limpa nome, religa NFe, desativa o duplicado. 175 curados restaurados · 211 duplicados desativados · sem-card seguiu 0. `fix-kappa-restore-curated.js` = versão Kappa por cProd-key.

**LIÇÃO:** "sem-card" (sem ProductSize de barcode numérico) ≠ "sem produto no catálogo". Muito produto JÁ tem card curado com placeholder. `create-cards-from-supplier.js` está com esse bug (cria duplicata) — **não usar pra criar até ter o passo "achar card existente e ligar"**. O certo é um `link-nfe-to-existing-card.js` (preenche barcode+stock no card que já existe).

**PROGRESSO real (sem-card → 0, mas via cards CURADOS, não novos):** Kappa/Speedo/Diadora/Everlast/Salomon/Progne/Olympikus/Caju/Asics/Puma/Botafogo — todos 0 sem-card, estoque ligado nos curados. Falta: **Adidas** (5, camiseta tam "P/GG" mal-formatado) + os **812 cards curados-vazios pré-existentes** (foto sem estoque — não são meus, são produto curado que nunca recebeu NFe).

## REGRA PERMANENTE — Sistema fiscal (agentes, TROCA, cancelamento) — 2026-06-11

**Runbook completo: `docs/fiscal-troca-runbook.md`** (arquitetura, mapa das 6 lojas, procedimentos, armadilhas). Resumo do que NUNCA esquecer:

- **Cada loja emite pela PRÓPRIA máquina** (agente v2.1-troca em `C:\TenisCashAgent`, stateless — issuer vai no body; cert do grupo assina qualquer filial). Matriz FORA da rota fiscal (ordem do dono: "cada máquina precisa estar tudo sobre cada loja"). Failover automático loja-cobre-loja no `fiscalAgentClient`.
- **TROCA nunca é "cupom da diferença"**: devolução NFe 55 (série 2, finNFe=4, CFOP 1202, NFref) + cupom novo VALOR CHEIO com pagamentos `05 Crédito Loja` + diferença. Estoque mexe SÓ no StoreStock (devolvido volta, novo sai); comprado intocado.
- **PB é SVRS no modelo 55 também** — `nfe.sefaz.pb.gov.br` NÃO EXISTE em DNS. Agente 2.0 quebra em mod-55; roteamento por versão manda payload de troca/55 só pra agente >=2.1.
- **NFe própria = SÉRIE 2 em todos os CNPJs** (série 1 não se usa). Número fiscal autorizado NÃO se reusa nem cancelado (539) — testes sempre com 9000xx novo, R$ baixo, e CANCELAR depois.
- **Ferramentas**: `scripts/fiscal-status.js` (raio-x read-only) · `scripts/fiscal-test-emit.js LOJA0X 9000NN` (teste real c/ cancelamento) · `scripts/fiscal-backup-config.js` (backup com SEGREDOS pra C:\Users\sport\TenisCashBackups — NUNCA commitar).
- Matar agente local: pela PORTA (`Get-NetTCPConnection -LocalPort 8765`) — CommandLine não carrega o path e você mata o processo errado/nenhum.

## Atualização do dono —15/09/2026: conversão de tamanhos pela tabela oficial
Quando a etiqueta mostrar apenas USA/US,UK ouEUR, consultar a tabela oficial da marca e do público/modelo. Equivalência BR inequívoca e documentada pode ser usada para resolver o bipe autorizado, sem exigir BR literal na foto. Guardar tamanho original,BR,URL e data. Esta atualização expressa supera a proibição anterior de conversão documentada; continua proibido chutar, generalizar entre marcas ou usar escala masculina para feminina. Constituição global: C:/Users/dougl/.codex/AGENTS.md, regra11.

## Regra permanente — 15/09/2026: aprendizado de códigos na bipagem
Aplicar a regra 12 da Constituição global (C:/Users/dougl/.codex/AGENTS.md) a todas as marcas/produtos: código não encontrado exige busca pelas referências legíveis e pelas importações NF-e. Identidade e variante comprovadas permitem resolver o bipe e salvar o código efetivamente lido na variante correta, preservando códigos válidos, evidências, empresa, loja e rodada. Nunca inferir vínculo por descrição genérica, gravar SEM GTIN como barcode, sobrescrever vínculo conflitante ou alterar comprado/XML original. Reutilizar os mecanismos existentes de aliases e catálogo canônico; verificar o reconhecimento depois da gravação. Regra documental não é prova de implementação em produção.

## Código escaneado obrigatório — ordem do Douglas em 15/09/2026
Aplicar a regra 13 da Constituição global: toda bipagem precisa de código efetivamente escaneado e vinculado à variante correta. Referência/tamanho sem código é identificação intermediária, com pendência de código explícita e contagem preservada. Recuperar código das fotos existentes; se irrecuperável, exigir nova leitura física, nunca fabricar EAN ou usar o de outra variante. Não declarar conclusão total sem verificar gravação e reconhecimento. Preservar empresa, loja, rodada, quantidade, XML e comprado.


## 14. Captura contínua até leitura completa — 15/09/2026

Ordem do Douglas: o scanner não pode encerrar automaticamente a leitura nem liberar Próxima apenas porque salvou uma foto, leu uma referência ou um código isolado. Manter a câmera disponível e repetir as tentativas da mesma peça até confirmar código de barras, produto e variante/tamanho correto. Mostrar claramente o que falta; pendência não é sucesso. Reutilizar a mesma captura e o mesmo bipe nas tentativas, sem aumentar a quantidade. Não misturar dados de peças diferentes. Permitir fechar/cancelar conscientemente, preservando a pendência, sem declarar conclusão. Aplicar sem API paga, nas orientações horizontal e vertical. Verificar código, testes e publicação; escrever esta regra não substitui cumpri-la.


## 15. Resolver tamanho imediatamente ou em paralelo — 15/09/2026
Ordem atual do Douglas: tamanho pendente não deve paralisar o trabalho. Ao ler o código, consultar imediatamente cadastro e NF-e de entrada em paralelo ao OCR local, sem API paga. EAN exato, vínculo fiscal com produto canônico, referência/cor compatíveis e tamanho literal inequívoco permitem completar ou cadastrar a variante faltante no produto existente, guardar o barcode e resolver o mesmo bipe. Variante criada não inventa comprado nem movimenta estoque. Nome legado com tamanho final diferente não substitui o tamanho fiscal confirmado. Sem evidência suficiente, preservar a pendência e continuar a resolução em segundo plano, deixando Próximo explicitamente identificado como leitura pendente; nunca anunciar sucesso. Código efetivamente lido continua obrigatório para avançar assim; preservar captura, loja, rodada e quantidade, sem duplicação. Esta ordem atualiza a regra14 apenas quanto ao avanço consciente com código lido e resolução pendente. Fechamento da rodada continua bloqueado até resolver todas as pendências.


## 16. Confirmar código repetido antes de contar — 15/09/2026
Ordem do Douglas: se o código já tiver bipe não excluído na mesma loja e rodada, mostrar alerta com produto/referência, tamanho e quantidade anterior. Exigir confirmação explícita de que é outro par físico antes de acrescentar nova contagem. Cancelar não conta novamente. Reenvio da mesma captura mantém idempotência e não pede confirmação para duplicar o mesmo registro. Código repetido não prova erro: não excluir registros antigos automaticamente.

## Conferência parcial por variante — 16/09/2026
Pedido Douglas: disponibilizar a contagem parcial nas categorias e na consulta de estoque do vendedor. Novo read model stockVerification calcula por rodada ativa + loja + ProductSize, preservando produto/cor e sem somar StoreStock ao contado. Verde + ✓ informa quantidade validada disponível; amarelo indica pendência/reconciliação; cinza não conferido não significa falta. Evidência expansível contém barcode, operador, data e rodada. Filtros nas duas telas; totalizador de categorias em Conferidos usa apenas saldo validado. Saídas registradas (venda/transferência) posteriores à contagem reduzem saldo derivado uma vez, sem escrever estoque; entradas/ajustes, saldo negativo e movimentos intercalados exigem reconferência. Adidas com confirmação de tamanho anterior ao bipe não recebe verde. Fotos danificadas sem variante não são promovidas a saldo validado. Sem mudança fiscal, comprado ou encerramento da rodada. Estado de publicação e evidências no BIPAGEM.md da tarefa.

## ⚖️ CONSTITUIÇÃO DO SISTEMA APEX / TORNEIOS — dono 2026-11-08

Fundada pelo dono: **"primeiro é testar antes de dizer que está pronto; segundo é gravar o caminho que faço para acessar ou alterar tudo; terceiro é colocar tudo que for necessário de programação."** As 3 leis valem pra TODA sessão.

### LEI 1 — TESTAR NO AMBIENTE REAL ANTES DE DIZER "PRONTO"
- NUNCA dizer "funciona/pronto/no ar" sem validar em **produção** (`teniscash.com.br`), não só no código ou no "deploy ok".
- Tenho acesso de rede ao site: `curl` no endpoint real → confirmar **200 + os DADOS certos**.
- ⚠️ **O SPA responde 200 pra rota inexistente** (fallback HTML). Então 200 não prova nada — conferir se o corpo é **JSON de verdade** (ou o conteúdo esperado), não só o código. Igual pra deploy: esperar a rota devolver JSON, não só 200.
- Testar em dado REAL **sem sujar**: usar dado de teste e **APAGAR** depois; NUNCA "finalizar"/mudar o estado de um jogo/torneio real já compartilhado.
- Endpoint com login de admin eu não consigo testar sem token → falar explícito: "testei o público X; o Y precisa você clicar / um token".
- Padrão de fala: "testado X, Y, Z (no ar, com limpeza)" só depois de testar mesmo; senão "falta testar W com você".

### LEI 2 — GRAVAR O CAMINHO DE ACESSO / ALTERAÇÃO (todo caminho fica aqui)
**URLs:** site `https://teniscash.com.br` · health `/api/health` · gestão/árbitro `/torneios.html` · página pública do torneio `/t/<slug>` · app do cliente `/` · card do atleta `/atleta/<handle>`.
**Rede (sessão cloud):** a sessão só alcança o site se `teniscash.com.br` estiver liberado no ambiente (já liberado no Default). Sessão nova sem acesso → liberar o host nas settings do ambiente (ferramentas de environment) antes de curlar.
**Deploy:** fluxo = branch → PR → **squash merge no `main`** → Railway deploya sozinho. CI roda no main/PR (npm ci + `prisma generate` + `node --check` + `check-requires`). Deploy leva ~2-4 min; o healthcheck mantém a versão antiga se o boot quebrar.
**⚠️⚠️ A ARMADILHA — MIGRAÇÃO NÃO RODA NO DEPLOY:** o `startCommand` do `railway.toml` é só `node src/index.js` — **SEM `prisma db push`** (removido no commit `96d9e0e`, "start app without destructive schema push", pra evitar push destrutivo). Logo **COLUNA/TABELA NOVA NÃO ENTRA SOZINHA NO BANCO**. Toda mudança de schema **ADITIVA** tem que ir como `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` / `CREATE TABLE IF NOT EXISTS` em **`src/services/ensureApexSchema.js`** (roda no boot, idempotente, nunca apaga). Depois do deploy, **CONFERIR no ar** (curl num endpoint que usa a coluna; `500 "column ... does not exist"` = não aplicou). Origem (2026-11-08): `Tournament.cashEnabled` + `AppNotification` quebraram `/api/tournaments` em prod por dias por causa disso.
**Admin/auth:** endpoints com `authMiddleware` exigem JWT. Sessão sem token → o dono clica na UI OU passa token no formulário seguro (`request_credential`), **NUNCA no chat**. (O import da tabela oficial já exige admin global — Liga F0, 2026-11-18. Súmula/elenco seguem pelo `can()` de `tournamentRoles.js`.)
**Liga Aberta F0 — segurança (2026-11-18):**
- **Boot exige `JWT_SECRET`:** `src/services/jwtSecret.js` — em produção (`NODE_ENV=production` ou variável `RAILWAY_ENVIRONMENT`) sem `JWT_SECRET` o servidor NÃO sobe (o healthcheck mantém a versão anterior). Fora de produção: segredo aleatório por processo (token morre ao reiniciar). Sem segredo padrão em `middleware.js`; `mf.js` importa o mesmo segredo. ⚠️ Folha (`PAYROLL_DATA_KEY`), medalhas (`MEDAL_KEY_SECRET`) e calendário (`TEAM_CALENDAR_SECRET`) CIFRAM dado com chave própria que cai pro `JWT_SECRET`/padrão — **não mudar o `JWT_SECRET` de prod sem antes fixar essas três chaves no valor que vale hoje**.
- **Cadastro de atleta com código:** `POST /api/tournaments/athletes/register/start {whatsapp}` manda código de 6 dígitos (10 min, máx 5 tentativas, só o HMAC no banco — tabela `AthleteSignupCode`, aditiva) pelo mesmo canal do cadastro do app (`src/whatsapp.js sendCodeMessage`: Meta Cloud/Evolution). `POST /api/tournaments/athletes/register {..., code}` só cria conta e emite token com código válido. Sem canal → 503 `whatsappDown`. Serviço: `src/services/athleteSignupCode.js`. Telefone no formato do envio (`src/services/phoneBR.js` `formatPhoneBR`: com e sem 55 = mesmo número na tabela e no limitador). `/register/start` responde **igual (200 genérico)** com ou sem conta (quem já tem conta não recebe código); só o passo final diz 409. Teto global de envios em 24 h: env `ATHLETE_SIGNUP_DAILY_MAX` (padrão 500) → 429 sem enviar. Código novo só invalida o anterior depois de enviado. Conta + perfil + consumo do código numa transação; @ ocupado → conta nasce sem @ (`usernameTaken`). (Nenhuma tela chama essa rota hoje; o app usa `/api/auth/send-code` + `/api/auth/register`, que já verificam o telefone.)
- **Limitadores** (`src/services/ligaRateLimit.js`, por usuário logado senão IP, 429 JSON em PT; IP real = `cf-connecting-ip` válido (prod está atrás de Cloudflare→Railway), senão `req.ip`; IPv6 agrupado por /64; o limitador de inscrição NÃO vale pra quem tem `MANAGE_TOURNAMENT`; PATCH de patrocinador só conta se trouxer `logoUrl`): criar torneio 20/h · inscrição 120/h (`/:id/entries`, `/:id/entries/request`) · inscrição pública paga 40/h · aviso 30/h · imagem 60/h · clube 20/h · código do cadastro 5/h por telefone e 20/h por IP · cadastro 30/h por IP.
- **imageGuard** (`src/services/imageGuard.js`): toda imagem enviada (logo do time, patrocinador, escudo do clube, foto do atleta, banner) passa por magic bytes (PNG/JPEG/WEBP; **SVG recusado**), `sharp` (máx 4096 px) e é reencodada no mesmo formato até caber no limite da rota. Link de imagem: só `https://` ou caminho do próprio site (`/img/...`). As rotas públicas `/api/public/{entries,sponsors}/:id/logo` só servem png/jpeg/webp/gif (SVG antigo → 404), com `X-Content-Type-Options: nosniff` e `Content-Security-Policy: default-src 'none'; sandbox`.
- **Permissão de inscrição** (`POST /:id/entries`): `MANAGE_TOURNAMENT` (fundador/coordenador/admin global) inscreve qualquer um (CONFIRMED). Usuário comum: só com inscrições abertas (status OPEN/ONGOING e antes de `registrationCloseAt`), só a si mesmo ou o próprio time (vira `TEAM_ADMIN` só dessa inscrição; nome de clube já existente no torneio = 409), nunca terceiros, entra **PENDING** (organizador aprova; cobrança TenisCash na aprovação). Dupla de usuário comum → `/entries/request`. Quem já é `TEAM_ADMIN` do clube (mesmo nome) inscreve o clube em outra categoria. O papel `TEAM_ADMIN` nasce na mesma transação da inscrição e sai junto quando a inscrição é removida/rejeitada. Aprovação de inscrição de TIME (sem membros) em torneio com TenisCash não cobra. `torneios.html`: "Inscrito!" só se CONFIRMED (PENDING mostra "aguardando aprovação"); botão Aprovar só pra fundador/admin global (**F1: coordenador também aprova** — `MANAGE_TOURNAMENT`); botão de importar o Futsal Master Cup só pra admin global.
- **Import Futsal Master Cup só admin global** (`roles.isGlobalAdmin`).
- **Rotas temporárias** `_px2026col`, `_catengine`, `_fiscaldiag`, `_agentpush`, `_loopbrain`, `_falgen`: segredos NOVOS e fortes (os antigos vazaram no histórico do git e deixaram de valer); o código só guarda o sha256 (`src/services/secretGuard.js`, tempo constante; env `ROUTE_GUARD_PX2026COL` / `ROUTE_GUARD_CATENGINE` / `ROUTE_GUARD_FISCALDIAG` / `ROUTE_GUARD_REINADO`, se existir, vale no lugar do hash). Os segredos das rotas /_ ficam em `C:/Users/dougl/.teniscash/route-guards.env` (fora do git); rotacionar gerando novo valor e trocando o hash ou definindo ROUTE_GUARD_* no Railway. O workflow `.github/workflows/fiscal-diag.yml` lê o secret `ROUTE_GUARD_FISCALDIAG` do GitHub. `/api/_loopview` agora exige login de ADMIN (`/loop.html` manda o `tc_admin_token`).
- Teste: `npm run test:liga-f0` (`scripts/test-liga-f0-seguranca.js`; a parte de rotas precisa de `DATABASE_URL` local descartável — no CI roda no job `club`).
- **Teste local que sobe `src/index.js` precisa de `JWT_SECRET` definido** (sem ele o segredo é aleatório por processo e nenhum token gerado fora do processo vale; com `NODE_ENV=production` o boot nem sobe). Também precisa de `RESEND_API_KEY` qualquer (o `src/email.js` quebra sem).
**Liga Aberta F1 — permissão única e privacidade (2026-11-19):**
- **Porta única de escrita = `roles.can()`** (`src/services/tournamentRoles.js`). Nenhuma rota de torneio checa `ownerId`/admin na mão (o teste falha se voltar). Em `tournaments.js`: `loadForAction(req,res,tid,ação)` / `allow(...)` → torneio inexistente/arquivado = **404**, sem permissão = **403**. Admin global (admin/superadmin/manager) passa em tudo. Torneio ARQUIVADO não aceita escrita (só `RESTORE` e `VIEW_AUDIT`).
- **Matriz** (ações do `can`): **FOUNDER** (dono/`ownerId` ou papel FOUNDER) = tudo, inclusive `DELETE_TOURNAMENT` (arquivar), `RESTORE`, `TRANSFER`, `MONEY` (pagar prêmio, cancelar torneio com TenisCash, baixa manual/estorno de inscrição paga), `ASSIGN_LEAD_ROLES` (dar/tirar FOUNDER/COORDINATOR) e `REGENERATE_FORCE` · **COORDINATOR** = tudo menos isso (`MANAGE_TOURNAMENT`, `ASSIGN_ROLES`, `POST`, `CORRECT_RESULT`, `VIEW_AUDIT`, aprovar inscrição) · **REFEREE** = `REFEREE`/`RESULT`/`LIVE` no jogo em que está escalado (`MatchOfficial`). **Escala de arbitragem = FLAG EXPLÍCITA `Tournament.requireRefereeAssignment`** (coluna aditiva, nasce `false` em todo torneio — inclusive no Futsal Master Cup): jogo COM árbitro escalado (REF1/REF2/REF3) → só os escalados (+ fundador/coordenador/admin); jogo SEM árbitro escalado → com a flag `false` (comportamento antigo do main) **qualquer REFEREE do torneio**; com `true` só fundador/coordenador/admin. Escalar só a mesa (SCORER/TIMEKEEPER) não muda nada. Liga/desliga: `PATCH /:id {requireRefereeAssignment}` (fundador/coordenador/admin; auditoria `tournament.refereeRule`). `my-matches` segue a flag (mostra os jogos sem escala quando `false`); `my-roles` devolve `refereeAssignment: 'open'|'required'`. Front: interruptor "Exigir árbitro escalado em cada jogo: quando ligado, só o árbitro escalado apita o jogo" no card "Contas & Papéis" (e o aviso no card "Arbitragem" da súmula). Sem jogo (mesa de check-in) basta ser árbitro do torneio · **TEAM_ADMIN** = elenco, logo e treino do PRÓPRIO time · **COACH** = elenco e treino do próprio time (logo não) · **PLAYER** = `SELF` (o próprio perfil). `GET /:id/my-roles` devolve `caps` (manageTournament, assignLeadRoles, post, correctResult, viewAudit, money, archive, restore, transfer, regenerateForce).
- **Jogo encerrado não é regravado:** `/matches/:id/result`, `/finalize`, `/events` (lançar/apagar) e `/live` num jogo FINISHED/WALKOVER → **409 `ALREADY_FINISHED`** pra quem não tem `CORRECT_RESULT`. Coordenação corrige e vai pra auditoria (`result.correct` / `sheet.correct`). `matchSheet.finalizeMatch` também recusa (409) sem `opts.allowCorrection`. `/live` só aceita status `LIVE|SCHEDULED` (não encerra jogo por fora). Árbitro escalado agora também pode usar `/matches/:id/result`.
- **Visibilidade** (`Tournament.visibility`): `public` (vitrine + link) · `unlisted` (não listado: só por link; fora da vitrine `GET /`, da série `/series/:slug/champions` e do ranking `rankings/:sport/scorers`; `/t/:slug` manda `X-Robots-Tag: noindex`) · `private` (só membros: dono, quem tem `TournamentRole`, `EntryMember`, `TeamMembership` ACTIVE, conta ligada no `RosterPlayer`, admin global). **Helper único** `src/services/tournamentAccess.js` → `loadVisibleTournament(req, idOrSlug)` / `canSeeTournamentId` / `sendNotFound` (lê o Bearer se houver; página sem login = anônimo). Quem não pode ver recebe o **MESMO 404** de "não existe" (mesmo corpo/status). Aplicado em: `GET /:idOrSlug`, categorias, inscritos, jogos e classificação (a categoria tem que ser do torneio da URL), súmula, suspensões, estatísticas, posts, elenco, patrocinadores, arte PNG, QR, SSE `/live`, API pública `/api/public/tournaments/:slug` + escudos/logos públicos, ICS, telão, embed, inscrição pública (`/api/tournament-registration/public/:slug*`), `GET /:id/teams`, pedir vaga/inscrever, vínculo de clube (`services/clubs.js`) e a página `/t/:slug` (`src/index.js`). Front (`torneios.html`): seletor "Quem pode ver" (Público / Não listado / Privado) ao criar e no card do torneio.
- **Auditoria** — tabela nova `TournamentAudit` (id, tournamentId, userId, action, entity, entityId, before json, after json, createdAt; índice tournamentId+createdAt; aditiva no `ensureApexSchema.js`). Serviço `src/services/tournamentAudit.js` (`record` nunca derruba a operação; `list` paginado por cursor). Ações: `result.set|result.correct|result.reopen|sheet.finalize|sheet.correct|sheet.event.add|sheet.event.remove|match.teams|match.teams.correct|bracket.generate|bracket.knockout|role.add|role.remove|official.add|official.remove|tournament.archive|tournament.restore|tournament.transfer|tournament.visibility|tournament.refereeRule`. `GET /api/tournaments/:id/audit?limit=&cursor=&action=` só fundador/coordenador/admin (outros 403; quem não vê o torneio 404). Front: card "Auditoria" (bottom-sheet). `TournamentRegistrationAudit` segue igual.
- **Regerar chave** (`/categories/:catId/generate` e `/knockout`): já tem jogo → exige `confirm:true` (senão 409 `CONFIRM_REQUIRED`); já tem jogo ENCERRADO → 409 `HAS_RESULTS`, a não ser com `confirm:'APAGAR RESULTADOS'` + fundador/admin (`REGENERATE_FORCE`; coordenador 403). Auditoria com nº de jogos apagados (`deletedMatches`, `deletedFinished`, `forced`). Front: bottom-sheet de confirmação e de confirmação reforçada (digitar a frase).
- **Excluir = arquivar** (colunas aditivas `Tournament.archivedAt/archivedBy`): `POST /:id/archive` ou `DELETE /:id` com `{confirm:true}` (fundador/admin). Arquivado some de TODAS as rotas públicas (404) e da vitrine; aparece em `GET /mine` com `archivedAt` (botão Restaurar na home). `POST /:id/restore` (fundador/admin) até **30 dias**; depois → 410 `RESTORE_EXPIRED` e continua arquivado. **Não existe apagar físico.**
- **Transferir dono:** `POST /:id/transfer {userId|username|phone}` (só o dono atual — `ownerId` — ou admin global) → `ownerId` novo, o antigo perde o FOUNDER explícito e vira **COORDINATOR**; auditoria + aviso in-app ao novo dono. Front: "Zona do fundador".
- **404 antes do 403 (M9):** `router.param` em `tournaments.js` para `:id`, `:entryId`, `:matchId`, `:eventId`, `:playerId`, `:postId` e `:sid` — se quem pede não pode VER o torneio (privado sem ser membro, ou arquivado), a rota responde o MESMO "não existe" dela (antes do login e de qualquer 403). Exceções: `/:id/restore` e `/:id/audit` de arquivado seguem pro handler. `loadForAction`, o painel de inscrição (`requireCan`) e os patrocinadores também dão 404 a quem não vê. `:id` inexistente agora é 404 (antes várias escritas davam 403).
- **Jogo encerrado (I4/M8):** `/events` (lançar/apagar), `/officials`, `/lineup` e `/teams` passam por `sheetOpenOrCorrector` (409 sem `CORRECT_RESULT`); correção auditada (`sheet.event.add`, `sheet.event.remove`, `match.teams.correct`); `/live` reabrindo jogo FINISHED exige `CORRECT_RESULT` e grava `result.reopen`.
- **Dinheiro na inscrição (I5):** com `t.cashEnabled`, aprovar inscrição (cobra), inscrever terceiro direto com cobrança e a ORGANIZAÇÃO remover inscrição (estorno) exigem `MONEY` (fundador/admin). O próprio atleta segue podendo sair da inscrição dele.
- **Transferir (M11):** só o `ownerId` atual ou admin global (fundador NOMEADO não transfere). `roles.resolveUser` só acha conta `active` (papel, escala e transferência).
- **Arquivado (M10):** bloqueados também `POST /api/tournament-registration/r/:token/pay`, `/trainings/:sid/confirm` e os crons `activityReminders` (treino/jogo) e `clubPush.runGameSoon`.
- **Vazamento em lista (I3):** circuito público (`clubRankings.circuitResults`) só conta torneio `public` e não arquivado; a página do clube (`clubs.publicView`) só lista vínculo de torneio público (privado/não listado só pra membro ou admin global, via `access.canSeeListed`; arquivado nunca).
- **Janela pós-deploy (B2):** os `ALTER` de `archivedAt`/`archivedBy`/`requireRefereeAssignment` e o `CREATE TABLE TournamentAudit` ficam no INÍCIO do `STATEMENTS` do `ensureApexSchema.js`.
- Front (M15): card "Quem pode ver" só pra quem gerencia; ajuda muda ao trocar a opção; admin global vê "Excluídos (admin)" na home com Restaurar (`GET /mine?archived=1`); auditoria mostra quem recebeu o papel/escala/torneio (`target`).
- Correções de brecha junto: `GET/DELETE /:id/matches/:matchId/referees` conferem que o jogo é do torneio da URL; `/categories/:catId/matches|standings` idem.
- Teste: `npm run test:liga-f1` (`scripts/test-liga-f1-permissao.js`): matriz 11 papéis × 33 ações + flag de escala (off: árbitro qualquer apita jogo sem escala mesmo com outro jogo escalado; on: negado; escalar SCORER não muda; ligar = auditoria e só fundador/coordenador/admin) + I3 (circuito e clube) + I4/M8 (jogo encerrado) + I5 (dinheiro na inscrição) + M9 (404 igual) + M10 (arquivado: pagamento, RSVP, lembrete, push) + M11 (transferir) + caminho feliz (árbitro escalado fecha súmula; qualquer um não) + jogo encerrado + regerar chave + auditoria paginada + arquivar/restaurar/transferir + visibilidade em 22 rotas GET (membro × não membro × anônimo, privado = 404 idêntico ao inexistente; não listado abre por link; arquivado 404) + `/t/:slug` no app real (sobe `src/index.js`). Banco local descartável; no CI roda no job `club` (banco `t_f1`). ⚠️ Worktree com `node_modules` compartilhado: outra sessão pode rodar `prisma generate` com outro schema e o client perde `TournamentAudit`/`archivedAt` (500 "Invalid prisma.tournament..."). Na worktree da F1 o `node_modules` virou pasta real com junções e cópia local de `@prisma`/`.prisma`/`prisma` (client isolado).
**Liga Aberta F2 — clube e atleta como identidade (2026-11-19):**
- **`TournamentEntry.clubId`** (FK opcional → `Club`, `ON DELETE SET NULL`; aditiva no INÍCIO do `ensureApexSchema.js`). Inscrição de TIME (sem `EntryMember`) aponta para um clube permanente; **nome, escudo e cores passam a vir do Club** (`name`/`crestUrl`/`primaryColor`/`secondaryColor`) com **fallback** nos campos da inscrição quando `clubId` é nulo (o Futsal Master Cup segue igual). A sobreposição é SÓ NA SAÍDA (`src/services/clubIdentity.js` → `brand`/`brandNested`/`clubsForEntryIds`): o `TournamentEntry.name` continua sendo a chave interna (TeamMembership.clubName, papéis "clube único", treinos) e a saída traz `entryName` (nome da inscrição), `clubId`, `clubSlug`, `primaryColor`, `secondaryColor`. Aplicado em: `GET /:id/entries`, `/categories/:catId/matches|standings`, `/stats/:kind` (nome do time), API pública `/api/public/tournaments/:slug` (embed/telão/página) + `/api/public/entries/:id/logo` (serve o escudo do CLUBE), artes (`tournamentArt.entryView` + classificação), página `/t/:slug` (selo sem escudo usa as cores do clube), `/clube/:slug` (`clubs.publicView` lista também as inscrições ligadas pelo `clubId`, `links[].viaClubId`), painel do atleta (`athleteDashboard`), `teamMembership.listTeams`, `roles.myTeam` e títulos da série (`tournamentDiscipline`).
- **Inscrição nova de time** (`POST /:id/entries {team:true}` e inscrição online paga, depois do pagamento): na MESMA transação escolhe o clube — mesmo nome normalizado já inscrito NESTE torneio → mesmo clube (**trava anti-sequestro**: quem não organiza só entra se já for TEAM_ADMIN de uma inscrição irmã ou dono/técnico do clube; senão 409 — a checagem de nome da rota também passou a usar o nome normalizado, então "Cabo Brànco"/"cabo  branco" não entram no clube do "Cabo Branco"); senão `body.clubId` (só clube que a pessoa administra: dono/técnico ou admin global; clube já inscrito com outro nome = 409); senão cria clube novo com o nome do time (usuário comum = dono + membership owner; organizador = dono sem membership; nasce com `Club.originTournamentId` = o torneio e `privacyLevel` private se o torneio é privado). Torneio da lista de exclusão não ganha clube.
- **Editar clube** (`PATCH /api/tournaments/entries/:entryId/club {name?, primaryColor?, secondaryColor?, crestUrl?}` e o escudo em `POST /entries/:entryId/logo`): dono/técnico do clube (ou admin global) **OU** `can(MANAGE_TEAM)` no torneio para aquele time — este último **só se o clube NASCEU neste torneio** (`Club.originTournamentId`, coluna aditiva) **e não joga outro campeonato**; clube permanente (criado em `/clubs`, `originTournamentId` nulo) = só o dono/técnico do clube. Escudo passa pelo `imageGuard` da F0 e grava em `Club.crestUrl`; remover o escudo limpa também o `logoUrl` antigo das inscrições do clube (senão o fallback "ressuscitava"). Auditoria `club.update`. Time sem clube (Master Cup): escudo continua no `logoUrl` de todas as inscrições do mesmo nome.
- **Migração dos dados atuais** — `scripts/migrate-liga-f2-clubs.js` (serviço `clubIdentity.planMigration/applyMigration/revertMigration`): por torneio (pula **arquivados**), agrupa inscrições de **time** (0 `EntryMember` **e** esporte de equipe — `clubRating.TEAM_SPORTS` — ou com elenco/TEAM_ADMIN; dupla/individual sem membro não vira clube) por **nome normalizado** (acento/caixa/espaço) **dentro do mesmo torneio** → 1 clube por grupo (dono = 1º TEAM_ADMIN do grupo, senão o organizador; escudo copiado da inscrição); reaproveita clube de **vínculo explícito** (`ClubTournamentLink`) ou de inscrição do grupo já ligada; **NUNCA junta torneios diferentes**; conflito (clubes diferentes no mesmo grupo) = não mexe e lista; idempotente (inscrição com `clubId` não é tocada). Backup JSON em `scripts/backups/liga-f2-clubs-<data>.json` antes de gravar e atualizado **a cada torneio** (falha no meio = o arquivo já tem o que foi aplicado). **NÃO roda no boot** — rodar manualmente com o `DATABASE_URL` de produção:
  - dry-run: `node scripts/migrate-liga-f2-clubs.js`
  - aplicar: `node scripts/migrate-liga-f2-clubs.js --apply`
  - reverter: `node scripts/migrate-liga-f2-clubs.js --revert=scripts/backups/liga-f2-clubs-<data>.json` (volta `clubId` nulo; clubes criados ficam — nunca apagar)
- **⛔ LISTA DE EXCLUSÃO (torneio real em andamento):** `clubIdentity.EXCLUDED_SLUGS = ['futsal-master-cup-2026']` (+ env `LIGA_F2_EXCLUDE_SLUGS=slug1,slug2`). O II Futsal Master Cup 2026 (20 a 22/11) fica FORA da migração e da criação automática de clube. **Depois do evento**, rodar só nele:
  - `node scripts/migrate-liga-f2-clubs.js --only=futsal-master-cup-2026 --include-excluded` (dry-run, conferir)
  - `node scripts/migrate-liga-f2-clubs.js --only=futsal-master-cup-2026 --include-excluded --apply`
  - depois disso, tirar o slug da lista (senão time NOVO inscrito lá continua nascendo sem clube).
- **Convite de elenco** (`src/services/rosterInvite.js`, tabela aditiva `RosterInvite`: token aleatório de 32 bytes, no banco só o **hash**, validade padrão 7 dias (máx. 30), **uso único**; gerar de novo **revoga** o anterior): `POST /api/tournaments/players/:playerId/invite {days?}` (coordenação, TEAM_ADMIN ou COACH do time — `can(SET_LINEUP)`) → `{url, whatsappText, whatsappUrl (wa.me/?text=), expiresAt}`. **O sistema NÃO envia nada**: o organizador abre o próprio WhatsApp com o texto (botão "Gerar convite por link" na tela de ligar à conta em `torneios.html`). Página **`/convite-elenco/:token`** (`public/convite-elenco.html`, mobile-first: 480px, botões 44–48px, safe-area): entra (login do app `/api/auth/login`) ou cria conta (cadastro com código da F0) e reivindica → `POST /roster-invites/:token/claim` (logado): `RosterPlayer.userId` = ele, `TeamMembership` ACTIVE e papel PLAYER, auditoria `roster.claim`. `GET /roster-invites/:token` = estado público (`valid|used|expired|revoked`; inválido = 404). Erros: usado/expirado/substituído = **410** com `status`; vaga já reivindicada = 409.
- **Desvincular** conta de uma vaga: **só o próprio atleta ou a coordenação** (fundador/coordenador/admin global) — `POST /players/:playerId/unlink` e também `/players/:playerId/link` quando a vaga já tem conta (admin/treinador do time NÃO desfaz mais). Auditado (`roster.unlink`/`roster.link`). Desvincular desfaz o que o convite criou (`TeamMembership` → REMOVED e papel PLAYER), se a pessoa não tem outra vaga ligada no mesmo clube; o que já existia antes do convite fica. `POST /entries/:entryId/players` com `userId` agora exige vínculo ATIVO (igual ao `/link`).
- **Histórico do atleta entre ligas** — `src/services/athleteHistory.js` (`history(userId, {viewer})`): junta `EntryMember` **e** `RosterPlayer.userId` (comissão técnica não conta jogo, conta cartão); só jogos encerrados (**FINISHED e WALKOVER** — W.O. conta, como no card antigo); jogos, V/E/D, placar a favor/contra, gols, assistências, amarelos, vermelhos (MatchEvent pelo `playerId`), **títulos** (campeão da categoria por `tournamentFormats.categoryChampion`: `winnerEntryId` da FINAL/reset ou 1º dos pontos corridos encerrados); por esporte e por temporada (**ano em America/Fortaleza**). Visibilidade: sem viewer = só **público e não arquivado**; o próprio atleta = todos menos arquivados; outro logado = `access.canSeeListed` (privado/não listado só se membro). `GET /api/tournaments/athletes/:handle/history` (login opcional). **`buildAthleteCard(userId, {viewer})` usa esse serviço** (acabou o "0 jogos" no futsal; `stats` ganhou `draws/goals/assists/yellow/red/titles` e `card.history`). `/athletes/:handle/card` passa o viewer. **`/atleta/:username`**: mostra Jogos/Vitórias/Gols/Assist./Títulos/Torneios + abas Por esporte / Por temporada / Campeonatos + Títulos (público no HTML; logado como o próprio atleta, o JS busca de novo com o token e mostra os privados com 🔒); mobile-first (480px, 44px, safe-area); og:image = arte `atleta` com os números novos (só torneios públicos — antes contava gol de torneio privado). Perfil juntado redireciona (302) para o perfil que ficou.
- **Juntar perfis duplicados** (`src/services/profileMerge.js`, tabela aditiva `ProfileMergeRequest`) — **só com confirmação do próprio atleta, nunca automático/por nome**: `POST /api/tournaments/athletes/merge/start {phone|username|inviteToken, method:'CODE'|'PASSWORD'}` (CODE = código de 6 dígitos no WhatsApp do OUTRO perfil pelo mesmo canal/HMAC/limite de 5 por hora por telefone do cadastro da F0; PASSWORD = senha do outro perfil, "login nos dois") → `POST /athletes/merge/confirm {requestId, code|password}` (pedido vale 10 min, uso único). Antes da prova a resposta é **genérica e igual** para inexistente/conta de equipe/com saldo/inativo e **não devolve nome/@ do outro perfil** (não vira consulta de telefone). Teto próprio de códigos de junção por dia (`PROFILE_MERGE_DAILY_MAX`, padrão 100). ⚠️ O código sai pelo template de autenticação do cadastro (Meta só manda o código, sem dizer "junção") — avisar o atleta na tela que o código chega no WhatsApp do outro perfil. Numa **transação**: `RosterPlayer`, `EntryMember`, `TournamentRole`, `Tournament.ownerId`, `MatchOfficial`, `TeamMembership`, `ClubMembership`/`Club.ownerId`, `PlayChallenge`, `AthleteRating` (soma ponderada por jogos — o Elo 0–7 é incremental) e `GlickoRating` (apaga a do antigo e **recalcula o esporte** do histórico depois). **Medalhas NÃO mudam de titular** (credencial assinada, modelo sem transferência) → `report.medalsNotMoved`. Perfil antigo **desativado** (`active=false`), nunca apagado. Bloqueios (conferidos de novo dentro da transação): perfil com saldo TenisCash/comissão (dinheiro não se mexe aqui), conta de equipe (role ≠ user), inativo, o próprio. Ficam no perfil antigo (relatar ao dono): `TournamentRegistration`, vendas/cashback e medalhas. Ainda não há tela de junção (só API). Auditoria: `ProfileMergeRequest.report` + `TournamentAudit profile.merge` em cada torneio afetado. Limitadores novos em `ligaRateLimit`: `rosterInvite`, `rosterClaim`, `mergeStart` (5/h), `mergeConfirm` (10/h).
- ⚠️ **Rating Glicko de TIME** continua pela chave "nome normalizado do time" entre torneios (não mudou na F2).
- Teste: `npm run test:liga-f2` (`scripts/test-liga-f2-identidade.js`, 66 checagens): migração (agrupa só no torneio, não junta torneios, vínculo explícito, dupla sem membro e arquivado ficam fora, idempotente, Master Cup intacto byte a byte, CLI dry-run sem gravar, reverter) + clube na API pública/jogos/tabela/escudo/arte/`/clube/:slug` com fallback + inscrição nova (trava anti-sequestro por acento/espaço) + permissão de editar clube (clube permanente só o dono) + convite (válido, expirado, reutilizado, substituído, sem permissão, desvincular) + **critério de pronto: gol numa liga + gol em outra no mesmo histórico** + card sem "0 jogos" (com W.O.) + títulos + tênis por EntryMember + privado/arquivado fora do público + fusão (código, senha, bloqueios com resposta genérica, sem vazar nome, relatório de medalha, perfil antigo desativado) + **prova de sabotagem** (6 travas estragadas de propósito e pegas) + `/atleta` e `/convite-elenco` no app real. No CI: job `club`, banco `t_f2id`.
**Liga Aberta F3 — criação em 2 minutos (2026-11-19):**
- **Assistente `/criar-liga`** (`public/criar-liga.html`, rota em `src/index.js`; link "Criar em 2 min" na home de `/torneios.html`): 4 passos no celular — esporte → modelo pronto ou formato → times (colar lista, um por linha, ou um de cada vez; até **64**; repetido por acento/caixa é ignorado) → publicar (nome sugerido "Copa de Futsal · Nov/2026", editável; "Quem pode ver"). **Sem conta:** monta tudo, e no passo 4 entra (login do app `/api/auth/login`) ou cria conta (código da F0: `/athletes/register/start` + `/athletes/register`) e publica na sequência; rascunho em `localStorage` `tc_liga_rascunho_v1` (try/catch, sobrevive a recarregar). Tela final: link + Compartilhar (`navigator.share`) + WhatsApp (`wa.me/?text=`, o próprio organizador manda) + Copiar + Painel. Mobile-first (480px, botões 44–48px, navegação inferior fixa, safe-area, frame de celular no desktop).
- **`POST /api/tournaments/quick`** (`src/services/quickTournament.js`) — qualquer logado, limitador `createTournament` da F0 (20/h). Body `{sport, preset? | format?, teams:[...] | "um por linha", name?, visibility?, groupCount?}`. Numa **TRANSAÇÃO** (timeout 60 s): torneio (`cashEnabled=false`, sempre) + categoria "Geral" com as regras do modelo + 1 inscrição por time **com clube** (`clubIdentity.clubForNewTeam`, organizador = dono do clube; dupla de raquete não vira clube) + tabela pelo motor **dentro da transação** (`engine.withDb(tx, fn)` — `AsyncLocalStorage` em `tournamentEngine.js`). Falha no meio = nada gravado (nem clube). Status ONGOING. Auditoria `tournament.create {quick:true}`. Devolve `url` (`/t/:slug`, ou `/racha/:slug`), `shareText`, `whatsappUrl`, `manageUrl`. Formatos aceitos: ROUND_ROBIN, GROUPS_KNOCKOUT, GROUPS, KNOCKOUT, DOUBLE_ELIM, SWISS, PICKUP (Americano não: precisa de atletas).
- **Modelos prontos** (`src/services/tournamentPresets.js`, `GET /api/tournaments/presets` público): `racha-semanal` (PICKUP, 1×10 min) · `liga-pontos-corridos` (ROUND_ROBIN, desempate pontos→vitórias→saldo→gols→confronto direto→fair play→sorteio) · `copa-grupos-mata-mata` (GROUPS_KNOCKOUT) · `torneio-um-dia` (KNOCKOUT, 1×15 min em esporte de equipe) · `ranking-duplas` (raquete, `isDoubles`, ROUND_ROBIN, empate 0). Cada um preenche formato, pontos V/E/D, desempate, ida/volta, duração e jogadores (o resto = padrão do esporte).
- **Regras do jogo por categoria** (`src/services/tournamentRules.js`, coluna aditiva `TournamentCategory.gameRules` JSONB): `{periods, minutesPerPeriod, playersOnField, maxRoster, foulLimit, foulText, foulWarnText, events[]}`. Tipos de evento: GOAL, ASSIST, YELLOW, RED, FOUL, TIMEOUT, POINT, SET, PT1/PT2/PT3. **Placar = soma do valor de cada evento que marca ponto** (GOAL=1; basquete PT1/2/3 = 1/2/3; vôlei/raquete SET=1 → placar em sets) — em `matchSheet.finalizeMatch`, `buildSheet.liveScore`, `tournamentLive` (ao vivo público, pela regra da categoria de cada jogo — mesma conta do fechamento), artilharia (`playerStats`) e histórico do atleta (`athleteHistory`): no basquete "gols" = pontos. ⚠️ Painel do atleta (`athleteDashboard`), medalhas e artes ainda contam só GOAL. `matchSheet.addEvent` recusa (400) tipo fora da regra da categoria. **⛔ Categoria SEM regra salva (gameRules nulo — todas as antigas, inclusive o Futsal Master Cup) = `LEGACY_RULES` = comportamento de antes** (eventos de futsal, alerta na 6ª falta "tiro livre direto sem barreira", 5 faltas "a próxima é tiro livre direto", períodos 1º/2º tempo/prorrogação). Categoria NOVA (`POST /:id/categories` e `/quick`) grava o padrão do esporte (`SPORT_DEFAULTS`: futsal 2×20, 5 em quadra, 6ª falta; basquete 4×10, 5ª falta coletiva; vôlei sets...). `PATCH /:id/categories/:catId {gameRules}` mescla com a regra ATUAL (categoria antiga parte do legado, não vira regra de outro esporte); `gameRules:null` volta ao legado; auditoria `category.rules`. `GET /:id/categories` devolve `rules` (regra efetiva) e a súmula `GET /matches/:id/sheet` também. Front (`torneios.html`): o "6" fixo saiu — alerta, bolinhas de falta, períodos (quartos no basquete) e botões de evento vêm de `sheet.rules`; folha "Regras" da categoria tem pontos V/E/D + "Regras do jogo" (períodos, minutos, jogadores, elenco máximo, limite de faltas, texto do limite e do aviso, eventos) (só manda `gameRules` se o organizador mudou algo — abrir e salvar não grava regra no Master Cup).
- **Modo racha** (`src/services/pickup.js`; tabelas aditivas `PickupPlayer`, `PickupSession` (1 por dia AAAA-MM-DD em America/Fortaleza, `seed`, `teams` JSON), `PickupAttendance`): torneio com formato **PICKUP** (o motor recusa gerar tabela). Página **`/racha/:slug`** (`public/racha.html`, mobile-first, navegação inferior: Presença · Times · Placar · Artilharia; `/t/:slug` de racha redireciona 302 pra ela). Rotas: `GET /:idOrSlug/pickup` (estado do dia, login opcional) · `POST /:id/pickup/players {names, level}` (organização) · `PATCH /pickup/players/:pickupPlayerId {name, level 0–7, active}` · `POST /:id/pickup/attendance {confirm, playerId?}` (sem playerId = a própria conta, que vira jogador do racha — `can SELF`; marcar outro = organização) · `POST /:id/pickup/draw {teamCount 2–8, seed?}` · `POST /:id/pickup/games {home, away}` · `POST /pickup/games/:matchId/score {side, delta ±1, playerId?}` e `/finish` (`can RESULT` do jogo) · `GET /:idOrSlug/pickup/scorers?season=`. **Sorteio equilibrado:** nível = Glicko-2 do esporte (conta ligada, mesma escala 0–7 do `clubRating`: 1500 = 3,0) > nível do organizador > 3 ("padrão"); 2 times e até 20 jogadores = busca EXATA da menor diferença de soma; mais times = serpentina + trocas; **determinístico pela semente** (registrada na sessão; mesma lista + mesma semente = mesmos times); mostra a soma de cada time. Refazer sorteio com jogo jogado = 409. Sorteio e novo jogo travam a sessão (`SELECT … FOR UPDATE` dentro da transação) — dois sorteios ao mesmo tempo não deixam inscrição órfã. **Leitura não grava:** `GET /pickup` sem sessão do dia devolve uma vazia (`session.id=null`); `?day=` precisa ser data real a até ~1 ano de hoje (senão 400). `PATCH /pickup/players/:pickupPlayerId` tem guarda de visibilidade (`router.param`: privado/arquivado = mesmo 404). `me.canScore` (organização ou arbitragem) mostra os botões de placar. Times do dia viram `TournamentEntry` ("Time A · 19/11") com `RosterPlayer` (userId do jogador) → gols do racha entram no histórico do atleta (`athleteHistory`). Jogo de racha (stage `PICKUP`) **não entra no rating** (`clubRating.collectEvents` pula) e não passa pelo motor de tabela. Artilharia da temporada = gols (MatchEvent GOAL com autor) de jogos encerrados no ano de Fortaleza. Auditoria `pickup.draw`, `result.set`. Jogador do racha com conta conta como membro do torneio privado (`tournamentAccess.isMember`).
- **Link do TIME** (`src/services/teamInvite.js`, tabela aditiva `TeamInvite`: hash do token, validade padrão 7 dias (máx. 30), `uses`, revogável) — diferente do convite por VAGA da F2 (que continua): `POST /entries/:entryId/team-invite {days?}` (coordenação ou admin do PRÓPRIO time — `can MANAGE_TEAM`; gerar de novo revoga o anterior) → `{url /convite-time/:token, whatsappText, whatsappUrl, expiresAt}` (o sistema não envia nada); `DELETE /entries/:entryId/team-invite` revoga; `GET /team-invites/:token` (público: `valid|expired|revoked|full`, inválido = 404); `POST /team-invites/:token/join` (logado, limitador `rosterClaim`): cria `RosterPlayer {userId, role PLAYER}` + `TeamMembership` ACTIVE + papel PLAYER; já no elenco = 409; **limite do elenco** = `gameRules.maxRoster` da categoria (trava a linha do time com `FOR UPDATE`; cheio = 409 `full`; o mesmo limite vale na inclusão manual `POST /entries/:entryId/players`, só papel PLAYER — comissão técnica não conta); vencido/revogado = 410. Auditoria `team.invite.create|revoke`, `roster.join`. Página `public/convite-time.html` (mobile-first; entra ou cria conta com código e entra no time). Botão "Link do time" (ícone de link) na lista de inscritos do organizador e no elenco do admin do time.
- **Duplicar para a próxima temporada** (`src/services/tournamentDuplicate.js`): `POST /:id/duplicate {name?}` (`can MANAGE_TOURNAMENT`; limitador de criação; privado sem acesso = 404). Numa transação copia categorias + regras (pontos, desempate, ida/volta, suspensão, formato, `gameRules`), inscrições CONFIRMED com os **mesmos `clubId`**, elencos (`RosterPlayer` com `userId`, sem titular), papéis (coordenação, arbitragem, admin/treinador de cada time), vínculos ATIVOS de time e, no racha, os jogadores. **Não copia** jogos, resultados, classificação, eventos, semente, datas nem dinheiro (`cashEnabled=false`). Nasce **DRAFT**, mesmo dono, série = `seriesSlug` da origem (ou derivado do nome), edição +1 (`nextEdition`: "2026"→"2027" e o ano do nome; "II"→"III"; sem edição: ano do nome +1 ou "2"). **A origem não muda** (nem a série dela). Quem duplicou sem ser dono vira COORDINATOR na nova. Auditoria `tournament.duplicate` (nova) e `tournament.duplicated` (origem). Botão "Duplicar para a próxima temporada" no painel do torneio.
- Schema: `gameRules`, `TeamInvite`, `PickupPlayer`, `PickupSession`, `PickupAttendance` no INÍCIO do `STATEMENTS` do `ensureApexSchema.js` (aditivo, nunca apaga) + `schema.prisma` coerente.
- Teste: `npm run test:liga-f3` (`scripts/test-liga-f3-criacao.js`, 61 checagens; no CI falha se a parte de banco for pulada; banco local descartável; CI job `club`, banco `t_f3c`): /quick com 8 times (torneio + categoria + 8 inscrições com clube + 12 jogos), transação (falha simulada depois dos clubes = zero lixo), 401, limitador 429, validações, modelos, 64 times, regras (pontos/desempate, 6ª falta da regra, tipo recusado, basquete 6×2 ao vivo/fechado/artilharia, vôlei em sets, categoria antiga = legado), racha (presença, sorteio = mínimo da força bruta, mesma semente = mesmos times, Glicko, placar ±1, artilharia da temporada, histórico, fora do rating), link do time (permissão, revogado, vencido, limite, 2ª vez), duplicar (clubes/elencos/papéis, sem jogos, origem intacta, racha, privado 404), racha privado 404 (pickup, artilharia, PATCH de jogador), link de torneio arquivado 404, **concorrência** (3 entradas com 1 vaga = só 1; 3 sorteios simultâneos = sem órfã), GET que não grava, basquete no histórico, **Master Cup intacto byte a byte** + **prova de sabotagem** (5 travas) + páginas no app real. Tela: `npm run test:liga-f3-ui` (`scripts/test-liga-f3-ui.js`, Playwright num celular 390 px; precisa de `PLAYWRIGHT_MODULE`/`CHROME_PATH` se o `playwright` não estiver instalado; screenshots em `SHOTS_DIR`): 8 times colados publicados em ~4 s sem conta logada (com recarga da página no meio) e ~1,5 s logado (tempo de máquina, sem o tempo de digitação humana), racha (presença → sorteio → +1 com autor) e súmula (legado 6ª falta / basquete 5ª e quartos). Não está no CI (precisa de navegador).
**Liga Aberta F4 — compartilhar e voltar (2026-11-19):**
- **Artes (5 casos, feed 1080×1350 e story 1080×1920, com o link da liga no rodapé):** `GET /api/tournaments/:id/arte/{resultado|classificacao|artilharia|campeao}.png?formato=feed|story&matchId=|categoryId=` e o card `GET /api/tournaments/club/arte/atleta.png?handle=` (link `/atleta/:u`). Visibilidade da F1: privado/arquivado = o MESMO 404 de "não existe"; membro vê com `Cache-Control: private, no-store`. Nome/escudo/cores do **Club** (F2): `entryView` leva `primaryColor/secondaryColor` e o selo sem escudo usa as cores; a tabela agora carrega o escudo de cada time. Placar pela regra da categoria (F3): resultado lista os lances que marcam ponto com o valor (basquete "+3"), vôlei (sets) sem lista de autor; artilharia de basquete = "CESTINHA / PONTOS".
- **Basquete por PONTOS também no painel, medalha e arte** (pendência da F3): `tournamentRules.PLAYER_POINT_VALUES` (GOAL 1, PT1 1, PT2 2, PT3 3 — mesma conta do `athleteHistory`) em `athleteDashboard.gameProduction/sportScorers` e `medals.topScorers` (texto da medalha "N pontos" pela regra: `scoreUnit`/`plural`). Futsal segue "N gols" (1 gol = "1 gol").
- **Compartilhar (bottom-sheet):** `ClubMidia.openShareSheet({title, link, text, images:[{key,label,src(fmt)}]})` em `public/club/torneio-midia.js` — link com Copiar + WhatsApp (`wa.me`, quem toca é a pessoa) + "Mais opções" (`navigator.share`), e as imagens prontas Feed/Story: `navigator.share` com o ARQUIVO quando o celular deixa, senão baixa e copia o link. `/t/:slug` (botão Compartilhar): resultado do último jogo encerrado da categoria, tabela, artilharia, campeão (se já saiu) e capa. `/atleta/:u`: card do atleta.
- **Voltar:** "**Criar minha liga**" (`/criar-liga`) no fim de `/t/:slug`, no card `/atleta/:u` e em `/clube/:slug`. "**Entrar num time**" em `/t/:slug` (não aparece no torneio da lista de exclusão — Master Cup): folha com os times da categoria — time que liberou o link → "Entrar neste time" (`/convite-time/:token`); sem link → "Peça o link ao responsável do time"; elenco cheio → "Elenco completo". O link só aparece se o time ESCOLHER: `TeamInvite.publicToken` (coluna aditiva; guarda o token SÓ do link que o time publicou) — `POST /entries/:entryId/team-invite {public:true}` ou `PATCH /entries/:entryId/team-invite {public:true, token}` / `{public:false}` (`can MANAGE_TEAM`, auditoria `team.invite.public`); link novo/revogado tira o anterior da página. Leitura: `GET /api/tournaments/:id/join-links` (visibilidade; privado = 404). `GET /entries/:entryId/team-invite` devolve o link público ATIVO (`can MANAGE_TEAM`) — a folha "Link do time" (`torneios.html`) abre com ele em vez de gerar outro (gerar outro, que derruba o botão, virou ação explícita "Gerar outro link"); interruptor "Mostrar o botão Entrar neste time na página pública". ⚠️ Decisão: o `publicToken` fica em claro no banco (o link é público por escolha do time e some ao revogar/gerar outro) — exceção consciente ao "só o hash" da F3.
- **Aviso de fim de jogo** (`src/services/matchNotices.js`): `POST /matches/:matchId/finalize` e `POST /matches/:matchId/result` chamam `matchNotices.schedule(matchId)` — **assíncrono** (setImmediate), best-effort, erro só no log, não atrasa a resposta. Para cada jogador COM conta dos dois times (`EntryMember` + `RosterPlayer.userId`) grava aviso no app (`type 'result'`; push pela preferência): título "Fim de jogo: Time A 3 × 1 Time B" (nome do clube) e corpo com o que mudou no histórico dele (gols/pontos, assistências e cartões naquele jogo + total da temporada em America/Fortaleza, via `athleteHistory`). **Idempotente:** chaves `ClubPushLog "mresv:<matchId>:<versão>"` (trava por versão contra corrida) + `"mres:<matchId>:<versão>:<assinatura>"` (placar, vencedor, pênaltis e lances por jogador); refechar igual à última versão não repete; **corrigir = "Resultado corrigido: …"** uma vez por versão (voltar a um placar anterior também é versão nova). No `/result` quem lançou o placar não recebe (como antes). Fora: arquivado, racha (PICKUP) e a **lista de exclusão da F2** — o **Futsal Master Cup segue exatamente como antes** (no `/result` continua o aviso antigo genérico só pro `EntryMember`; no finalize nada). Desligar: env `LIGA_MATCH_NOTICES=0` (`LIGA_MATCH_NOTICES_DELAY_MS` só para teste).
- **Jogadores sem conta — enviar convite** (súmula FECHADA em `torneios.html`): `GET /matches/:matchId/unclaimed` (só lê) e `POST /matches/:matchId/claim-invites` (gera os que faltam; 409 `NOT_FINISHED` se o jogo não fechou). Ver a lista: árbitro do jogo ou organização (`can REFEREE` no jogo). O LINK (que entrega a vaga a uma conta) só para quem pode mexer no elenco daquele time (`can SET_LINEUP`: coordenação, admin ou treinador do time — igual ao convite da F2); árbitro vê só os nomes e o POST dá 403. Master Cup (lista de exclusão): `excluded:true`, lista vazia, nenhum convite criado. Convite por VAGA da F2 em modo **recuperável** (`RosterInvite.recoverable`, coluna aditiva): o token é HMAC do id (`ROSTER_INVITE_KEY`, senão o `JWT_SECRET`), no banco segue só o hash, abrir a lista de novo devolve o MESMO link (não invalida o que já foi mandado), validade 14 dias, uso único, não revoga o convite manual. Mostra texto pronto + botão WhatsApp (`wa.me/?text=`) + copiar. **O sistema NÃO envia WhatsApp para quem não pediu** — quem toca é o organizador.
- **WhatsApp só no que o atleta escolheu** (`src/services/notify.js` + `src/services/clubPush.js`): `ClubNotifyPref.whatsapp` (JSONB aditivo, por tipo). `GET/PUT /api/club-push/preferences` devolve/aceita `whatsapp` e `whatsappLabels`. Tela no Club (Perfil → Notificações): grade **tipo × canal** (Celular / WhatsApp), mobile-first. **Tipos que agora RESPEITAM a preferência (padrão DESLIGADO)** — mapa explícito `notify.APEX_WA_TYPES`: `result` (resultado, fim de jogo, correção, prêmio), `game_soon`, `schedule`, `training`, `team`/`club`/`club_invite`/`invite` (categoria convites), `entry` (inscrição do atleta), `challenge`, `badge` (já ia sem WhatsApp), `info` (aviso do Club sem tipo), `role` e todo aviso ao dono do torneio com `{ waCategory: 'organizer' }` (pedido de inscrição, nova inscrição, PIX sem vaga, pedido de reembolso, torneio transferido) — `organizer` nasce LIGADO só para conta da equipe (`admin/superadmin/manager/gerente/seller/assistant/store`), cliente organizador liga se quiser. ⚠️ Vale para TODOS os torneios, inclusive os atletas do Master Cup (antes iam pro WhatsApp sempre que a Cloud API/ponte estava ligada; agora só com opt-in — alinhado à regra "nada de mensagem a cliente sem pedir"; o sininho e o push seguem iguais). O teste da F4 varre todo arquivo que importa `notify.js` e falha se surgir tipo novo fora do mapa. **Continuam sempre ligados (não passam por esta checagem):** qualquer tipo fora do mapa no `notify.js` (comportamento antigo; hoje nenhum chamador usa) e tudo que NÃO usa o `notify.js` — código de verificação (`src/whatsapp.js sendCodeMessage`), ponto do vendedor e avisos de tarefa (`equipeReports`, agentes dos vendedores), folha/contracheque (`services/payroll/notify`), agenda do grupo e mensagens da equipe (`systemMessenger`/ponte), CRM. `opts.whatsapp:false` continua valendo.
- **Ao vivo (SSE) com volta para a consulta:** `public/club/live-sse.js` (`ClubLiveSSE.connect(url,{onMessage,onState})`): queda simples = o EventSource reconecta (retry 4 s); conexão FECHADA (servidor recusou/lotado) = reconecta com espera crescente 2 s → 60 s com variação. Usado por `/t/:slug` (via `ClubMidia.connectLive`), telão, embed e `/racha/:slug` (que agora atualiza o placar sozinho: `pickup score/finish` emitem `live.emitMatch`). Em `/t/:slug` a consulta de 20 s só roda com `SSE_DOWN` (caiu ou navegador sem SSE) — antes podia agendar enquanto o SSE ainda conectava.
- Schema: `ClubNotifyPref.whatsapp`, `TeamInvite.publicToken`, `RosterInvite.recoverable` no INÍCIO do `STATEMENTS` (com `to_regclass`, só se a tabela existe) e repetidos no FIM (banco novo) + `schema.prisma`. `ensureApexSchema` passou a exportar `STATEMENTS` (teste).
- Teste: `npm run test:liga-f4` (`scripts/test-liga-f4-compartilhar.js`; banco local descartável; CI job `club`, banco `t_f4c`): 5 artes × feed/story (PNG do tamanho certo, link, Club, campeão), privado = 404 idêntico, basquete em pontos (arte, card, painel, artilharia do esporte, medalha "5 pontos", aviso), aviso de fim de jogo (não atrasa a resposta, EntryMember + RosterPlayer, idempotente, correção, `/result`, Master Cup intacto), sem conta (GET não grava, link recuperado, 403/401/409, claim), nenhum WhatsApp enviado, preferências (padrão desligado, operacional segue, `organizer` só equipe, só quem ligou recebe), Entrar neste time, live-sse num navegador falso, páginas no app real + **prova de sabotagem** (4 travas). Tela: `npm run test:liga-f4-ui` (`scripts/test-liga-f4-ui.js`, Playwright 390 px, `PLAYWRIGHT_MODULE`/`CHROME_PATH`/`SHOTS_DIR`; fora do CI): SSE registrado e consulta só depois do erro (EventSource falso), bottom-sheet Compartilhar feed/story, Entrar num time, Criar minha liga, card do atleta, grade de preferências e "Jogadores sem conta" na súmula.
**Liga Aberta F5 — arquivos e desempenho (2026-11-19):**
- **mediaStore** (`src/services/mediaStore.js`, tabela aditiva `MediaObject`: id, `sha256` ÚNICO, mime, `bytes` BYTEA, size, width, height, storage `db|s3`, url, source `upload|legacy|migration`, `ownerUserId`, createdAt): `put(buffer|dataUri, {ownerUserId}) → {url}`. Imagem enviada (escudo do time `/entries/:id/logo`, clube `PATCH /entries/:id/club` e `/api/clubs`, patrocinador, banner `POST /` e `PATCH /:id`, foto do atleta no cadastro — inclusive a do Instagram, que agora passa pelo imageGuard —, aviso com imagem `POST /:id/posts {image}`) passa pelo **imageGuard** e grava via `mediaStore.guardAndStore` → o campo guarda **`/media/<sha256>.<ext>`**, não o data URI. **Dedup por sha256**: o mesmo escudo copiado em N inscrições = 1 objeto. Valor `/media/...` já gravado é aceito de volta (tem que existir); endereço `/api/public/...` é recusado (viraria laço de redirect). **Torneio da lista de exclusão (Master Cup) continua gravando data URI** nos uploads (formato do dado não muda durante o evento).
- **Rota pública `GET|HEAD /media/:sha.:ext`** (`src/index.js`, fora de `/api` — sem o limitador geral): `Cache-Control: public, max-age=31536000, immutable`, `ETag` = sha (304), `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cross-Origin-Resource-Policy: cross-origin`. Só png/jpg/webp/gif e a extensão tem que bater com o tipo gravado (SVG/traversal/sha inexistente = 404); com query string → 301 pro endereço canônico (não fura o cache da borda); cache em memória LRU dos binários (`MEDIA_MEM_CACHE_MB`, padrão 48). Atrás da Cloudflare o cache imutável segura o tráfego. ⚠️ **Risco aceito:** `/media` não confere visibilidade — imagem de torneio PRIVADO abre para quem tiver a URL (sha256 não se adivinha; o risco é vazar o link). Se precisar fechar: marcar o objeto como privado e conferir o acesso.
- **Adaptador S3/R2** (fetch + SigV4 próprio, sem SDK; assinatura conferida com o vetor oficial da AWS no teste): só liga com TODAS as variáveis `MEDIA_S3_ENDPOINT` (https, sem caminho) + `MEDIA_S3_BUCKET` + `MEDIA_S3_ACCESS_KEY_ID` + `MEDIA_S3_SECRET_ACCESS_KEY` + `MEDIA_S3_PUBLIC_URL` (opcionais `MEDIA_S3_REGION` — R2 = `auto` —, `MEDIA_S3_PREFIX` padrão `liga/`, `MEDIA_S3_PATH_STYLE=0`). Endpoint vem só de env (sem SSRF). Ligado: bytes vão pro bucket, `MediaObject` guarda o registro (dedup e cota) e o campo recebe a URL pública https; `/media/<sha>` de objeto no bucket = 301 pra ela. **Hoje DESLIGADO (não há conta contratada).**
- **JSON sem base64:** `mediaStore.jsonMiddleware` montado em `/api/tournaments`, `/api/public`, `/api/tournament-registration`, `/api/club-ranking`, `/api/clubs`, `/api/medals`, `/api/club-push`: todo `data:image/...` que ainda está no banco sai como `/media/<sha>.<ext>` (registro idempotente `source='legacy'`, sempre no banco — nunca upload pro bucket dentro de um GET; o **dado de origem NÃO muda**). Campo de imagem (`logoUrl`, `crestUrl`, `bannerUrl`, `avatarUrl`, `imageUrl`, `photo`, `homeLogo`…) com SVG/ilegível sai `null` (SVG antigo de antes da F0 deixa de aparecer — o paliativo já não servia SVG); em outro campo, texto que só parece data URI fica igual. **Falha ao registrar (ex.: logo depois do deploy, antes do `CREATE TABLE`) = devolve o data URI original — a imagem nunca some.** `res.json` assíncrono é seguro (não responde duas vezes; erro de serialização = 500, sem derrubar o processo). Emergência: `LIGA_MEDIA_JSON=0` desliga. **Só começa em `LIGA_MEDIA_JSON_START` (padrão 23/11/2026 00:00 de Fortaleza, depois do Master Cup)** — antes disso o JSON sai exatamente como antes (upload novo já grava `/media`). Páginas: `/t/:slug` (banner, imagem do aviso) e `/atleta/:u` (foto) usam `mediaStore.publicUrlFor`. API pública (embed) devolve `/media` ABSOLUTO. Paliativos `/api/public/{entries,sponsors}/:id/logo` continuam (data URI → binário; `/media` → 302). Arte no servidor (`tournamentArt.loadImage`) lê `/media/...` direto do banco.
- **Migração dos antigos** — `scripts/migrate-liga-f5-media.js` (serviço `src/services/mediaMigration.js`), só `Tournament.bannerUrl`, `TournamentEntry.logoUrl`, `TournamentSponsor.logoUrl`, `TournamentPost.imageUrl`, `Club.crestUrl`, `AthleteProfile.avatarUrl` (nada de produto/Nuvemshop). Em lotes (cursor por id), compare-and-set (só troca se o campo ainda é o mesmo data URI), **backup JSON por linha ANTES de cada troca** em `scripts/backups/liga-f5-media-<data>.jsonl` (fora do git — traz as imagens), SVG/ilegível fica e é listado, nunca apaga. **Pula a lista de exclusão** (`clubIdentity.EXCLUDED_SLUGS`) e o que é dela: clube de origem/inscrição/vínculo do Master Cup e atleta que joga nele. NÃO roda no boot:
  - dry-run: `node scripts/migrate-liga-f5-media.js` (= `npm run migrate:liga-f5-media`)
  - aplicar: `node scripts/migrate-liga-f5-media.js --apply` (`--batch=25`, `--only=slug1,slug2` só campos do torneio)
  - reverter: `node scripts/migrate-liga-f5-media.js --revert=scripts/backups/liga-f5-media-<data>.jsonl`
  - Master Cup DEPOIS do evento: `--only=futsal-master-cup-2026 --include-excluded` (dry-run) e depois com `--apply` (`--include-excluded` sem `--only` é recusado).
- **Índices** (aditivos no INÍCIO do `STATEMENTS` com `to_regclass` + repetidos no FIM; `@@index` no schema): `Tournament(ownerId)`, `Tournament(visibility, archivedAt, status)`, `TournamentMatch(homeEntryId|awayEntryId|winnerEntryId|scheduledAt)` e `(categoryId, round, ordering)`, `Club(ownerId|originTournamentId)`, `ClubMembership(userId)`, `TournamentStanding(tournamentId)`, `TournamentPost(tournamentId, pinned, createdAt)`, `PickupAttendance(playerId)`, `MediaObject(ownerUserId, createdAt)`. Os das tabelas F1–F4 já existiam (conferidos no teste).
- **Paginação por cursor** (`src/services/pagination.js`: `parsePage`, `findPage` keyset com id de desempate e NULLS LAST, `pageArray` para listas em memória; cursor = base64url da CHAVE, nunca offset; cursor inválido = 400). `?limit=&cursor=` → `nextCursor`. Sem limit/cursor = **resposta antiga**: vitrine `GET /` (até 50, agora com `nextCursor`), mural `GET /:idOrSlug/posts` (50 + `nextCursor`), jogos `GET /:id/categories/:catId/matches` (lista inteira `{matches}` até o teto `LIGA_MATCHES_SAFE_CAP`=400; acima, 1ª página de 200 + `nextCursor`), artilharia `/:id/stats/:kind`, `/rankings/:sport` (rating, rank contínuo), `/rankings/:sport/scorers`, histórico `/athletes/:handle/history` (pagina só `tournaments` → `tournamentsNextCursor`), Club `/api/club-ranking/:sport/{rating,season,circuit}` (com `?limit` devolve `nextCursor`; `?cursor` percorre a lista inteira), racha `/:idOrSlug/pickup/scorers`. Ordenações em memória ganharam desempate estável (id do jogador/sujeito). Front com "Ver mais": `torneios.html` (vitrine e ranking), `/t/:slug` (mural; jogos seguem o cursor sozinhos — `fetchMatches`), `/atleta/:u` (campeonatos), `/racha/:slug` (artilharia), `club.html` (ranking do Club: 1ª página igual à de antes — 100, circuito 200 — para achar "Sua posição"; depois "Ver mais"). `?limit` estranho cai no padrão (como antes); cursor adulterado = 400. Telas que não seguem cursor (`club.html` → jogos do meu time) recebem só os 200 primeiros de uma categoria acima do teto.
- **Limites por plano** (`src/services/organizerPlan.js`; tabelas aditivas `OrganizerPlan` {key, name, `priceCents` NULO — **sem preço, decisão do dono**, limits JSON, active} e `OrganizerSubscription` {userId, planKey}; sem linha = `free`). Limites do grátis: padrão do código (torneios ativos 20, categorias/torneio 20, times/categoria 64, avisos/mês 300, imagens/mês 300) < env `LIGA_FREE_ACTIVE_TOURNAMENTS` / `LIGA_FREE_CATEGORIES_PER_TOURNAMENT` / `LIGA_FREE_TEAMS_PER_CATEGORY` / `LIGA_FREE_POSTS_PER_MONTH` / `LIGA_FREE_IMAGES_PER_MONTH` < linha `free` da tabela. Conta por organizador (`Tournament.ownerId`; torneios ativos = só os criados a partir de `LIGA_PLAN_START` e fora da lista de exclusão; imagens = `MediaObject` `source='upload'` do usuário no mês de Fortaleza). Aplicado em `POST /`, `/quick` (torneios + nº de times), `/:id/duplicate` (dono da cópia), `POST /:id/categories`, `POST /:id/entries`, `POST /:id/posts`, uploads (banner, escudo, clube, patrocinador, imagem do aviso; link https não conta). Bloqueio = **402** `{error:'Limite do plano grátis: até N ...', code:'PLAN_LIMIT', kind, limit, used, plan}`. **Sem limite:** admin/superadmin/manager (como quem age ou dono do torneio) e torneio da lista de exclusão. **Sem retroatividade:** só nova criação; limites por torneio (categorias, times) só para torneio criado a partir de `LIGA_PLAN_START` (padrão 2026-11-20 00:00 de Fortaleza). `GET /api/tournaments/me/plan` (logado) = uso × limite + torneios ativos; tela "Meu plano" em `torneios.html#plano` (atalho "Meu plano" no início, mobile-first).
- **Card do atleta por esporte** (`src/services/athleteCardStats.js`; `buildAthleteCard` devolve `mainSport`, `statFamily`, `statCells`): esporte principal = o mais jogado no histórico (senão o do rating). Raquete (tênis, beach, padel, mesa) e vôlei: Jogos · Vitórias · Aproveit. · Títulos · Torneios (sem "GOLS"); futsal/futebol/handebol: Jogos · Vitórias · Gols · Assist. · Títulos · Torneios; basquete: Pontos no lugar de Gols. Vale em `/atleta/:u` e na arte `atleta`.
- Teste: `npm run test:liga-f5` (`scripts/test-liga-f5-arquivos.js`, 52 checagens; banco local descartável; CI job `club`, banco `t_f5a`): SigV4, S3 só com env https, `clube.html` aceita `/media`, JSON robusto (texto fica, SVG null, falha = imagem continua), upload → MediaObject + `/media`, dedup, SVG recusado, cabeçalhos de `/media` (304, HEAD, svg/ext/traversal 404), varredura de 14 rotas JSON sem `data:image`, data URI antigo abre pela URL e pelo paliativo, migração dry-run/apply/2º apply/revert/revert + CLI com o **Master Cup intacto byte a byte**, `pg_indexes`, paginação (mural com inserção no meio, vitrine com data nula, 260 jogos acima do teto, artilharia com empate, ranking, Glicko) + resposta antiga, limites (402 em PT, coordenador também, admin/equipe livre, dado antigo não bloqueia, Master Cup livre, `/me/plan`), card de beach sem "Gols" + **prova de sabotagem** (6 travas) + app real. Tela: `npm run test:liga-f5-ui` (`scripts/test-liga-f5-ui.js`, Playwright 390 px, `PLAYWRIGHT_MODULE`/`CHROME_PATH`/`SHOTS_DIR`; fora do CI): Ver mais da vitrine, Meu plano, mural do `/t/:slug` com imagem por `/media`, campeonatos do `/atleta`.
- ⚠️ **Crescimento do banco:** com o adaptador `db`, cada imagem nova fica em BYTEA no Postgres do Railway (dedup ajuda; o teto de imagens/mês do plano limita). Migrar para R2/S3 quando o `MediaObject` passar de ~1–2 GB (`SELECT pg_size_pretty(sum(size)) FROM "MediaObject"`) ou o backup do banco ficar lento: contratar o bucket (decisão do dono), definir as `MEDIA_S3_*` — uploads novos já vão pro bucket; mover os antigos exige um script de cópia (não feito).
**Liga Aberta F6 — moderação e menores (2026-11-19):**
- **Permissão (tudo por `roles.can()`):** ações GLOBAIS novas, chamadas com torneio `null`: `MODERATE` (só admin global: admin/superadmin/manager), `REPORT` (qualquer conta logada), `CREATE_TOURNAMENT` (logado e organizador NÃO suspenso; admin sempre), `PRIVACY_SELF` (só para si mesmo). Torneio SUSPENSO: `can()` nega tudo menos `VIEW`/`VIEW_AUDIT` para quem não é admin global (o dono vê e lê a auditoria, não escreve). Organizador SUSPENSO: perde a gestão em qualquer torneio (dono/FOUNDER/COORDINATOR deixam de valer, inclusive `TRANSFER`); papel de árbitro, admin do time e treinador continuam; não cria torneio (`POST /`, `/quick`, e `/:id/duplicate` de torneio cujo dono está suspenso → 403 `ORGANIZER_SUSPENDED`).
- **Denúncia** (`src/services/ligaModeration.js`, rotas em `src/routes/ligaSafety.js` montado em **`/api/liga`**): `POST /api/liga/reports {targetType: TOURNAMENT|ENTRY|POST|IMAGE, targetId, reason: OFFENSIVE|IMPROPER|SCAM|PERSONAL_DATA|OTHER, text? (até 500), context? (IMAGE: {entity: tournament|entry|post|sponsor, entityId, field})}` — logado, limitador `report` 20/h. Alvo que a pessoa não vê = o MESMO 404 de "não existe". A mesma pessoa não tem 2 denúncias EM ABERTO do mesmo alvo (409 `ALREADY_REPORTED`; índice único PARCIAL `ContentReport_open_reporter_target_key` só no `ensureApexSchema` — o Prisma não descreve índice parcial; ⚠️ `prisma db push` num banco que já tem o índice pode apagá-lo — o boot recria). **Imagem: a URL é SEMPRE lida no servidor** (valor atual do campo; escudo do time = o do clube com fallback no logo); a que vem do denunciante é ignorada; campo sem imagem = 400. `GET /api/liga/report-reasons` (público).
- **Fila (só admin global)**: `GET /api/liga/moderation/queue?status=OPEN|DISMISSED|ACTIONED|ALL&cursor=` (alvo descrito, nº de denúncias em aberto do mesmo alvo, torneio/organizador e se estão suspensos, se é da lista de exclusão; imagem = o que está NO AR agora; contadores `openTotal`, `pendingPrivacy`; listas de suspensos) · `POST …/reports/:id/dismiss` · `POST …/reports/:id/hide-post` (e `POST …/posts/:postId/unhide`) · `POST …/reports/:id/hide-image` (campo vira NULO no alvo — no time: `Club.crestUrl` + `logoUrl` das inscrições do mesmo time no torneio — e o `MediaObject` é BLOQUEADO: `/media/<sha>` responde 404, reenvio do mesmo arquivo é recusado, JSON antigo com o mesmo data URI sai `null`, arte não usa) · `POST …/tournaments/:tid/suspend {reason, reportId?, confirm:true}` e `/unsuspend` (derruba as conexões SSE abertas — `tournamentLive.closeAll` — e recalcula o Glicko do esporte) · `POST …/organizers/suspend {userId | reportId (só denúncia de TORNEIO → dono dele), reason, confirm:true}` e `/organizers/:userId/unsuspend` (admin global não é suspenso por aqui) · `GET …/log` (registro global) · `GET …/privacy-requests` + `POST …/privacy-requests/:id/close {note}`. Cada ação fecha as denúncias EM ABERTO do mesmo alvo (ACTIONED/DISMISSED, `reviewedBy/reviewedAt`), grava `TournamentAudit` (`post.hide|post.unhide|image.hide|tournament.suspend|tournament.unsuspend|organizer.suspend|organizer.unsuspend`) e `ModerationLog` (global). Cursor inválido = 400. **Nada aqui envia mensagem a ninguém.**
- **Master Cup / lista de exclusão:** denúncia funciona normalmente; nada é automático. Ocultar aviso/imagem que toque o Master Cup — o torneio da denúncia, o CLUBE compartilhado com ele ou a MESMA imagem usada lá — responde 409 `CONFIRM_REQUIRED` e só segue com `confirm:true` (a tela pede a 2ª confirmação). Suspensão de qualquer torneio sempre exige `confirm:true`. O filtro de texto NÃO roda nas edições do Master Cup (nada da F6 interfere no evento).
- **Torneio suspenso some** com o mesmo 404 de privado em: `tournamentAccess` (`canSee`/`canSeeListed`: só o dono e o admin global; `LISTED_WHERE` ganhou `suspendedAt: null`; objeto sem a coluna é conferido no banco — nunca "não selecionado = não suspenso"), `router.param` (e nenhuma escrita, nem do dono), vitrine, `/t/:slug`, JSON público, SSE, artes (cache `private`), QR, ICS, telão, embed, `/api/public`, inscrição pública (sem cobrança nova), convites (vaga e time = inválido), série, artilharia por esporte, circuito, Glicko (fora do `collectEvents`), clube, histórico/card do atleta, painel e "meus jogos" do atleta (só o dono vê), "onde atuo", lembretes e push de jogo/treino, aviso de fim de jogo. Dono vê aviso em `torneios.html` (`my-roles.suspension`) e a gestão fica só leitura; organizador suspenso vê aviso (`my-roles.organizerSuspended`).
- **Filtro de texto ofensivo** (`src/services/contentFilter.js`): caixa, acento (NFD), leetspeak (0→o 1→i 3→e 4→a 5→s 7→t @→a $→s; "!" NÃO vira letra), letra repetida, letras soltas ("p u t a"), PALAVRA INTEIRA + poucas raízes fortes. Sem palavra ambígua (pinto, rola, veado, macaco, preto, pica, piranha, frango, sexo, aposta…). Bloqueio = **400** `{error:'O nome do time tem palavra ofensiva ou imprópria. Troque e tente de novo.', code:'CONTENT_BLOCKED', field}` (nunca repete a palavra). Aplicado em: torneio (criar/editar nome, descrição, regras, prêmio, cidade), `/quick` (nome e times), duplicar, categoria (criar/editar), time (inscrição, inclusive a pública `/api/tournament-registration`), nome de inscrição individual/dupla (`/:id/entries`, `/:id/entries/request`), pessoa (`/:id/people`), clube (`PATCH /entries/:id/club`, `POST/PATCH /api/clubs`), jogador do elenco (manual e inscrição pública), aviso (título e texto), jogadores do racha (`/pickup/players` e PATCH), cadastro de atleta (nome e @), `PATCH /users/me/username` (`messagesV2.js`). Teste de falso-positivo com todos os times do Master Cup (lidos da tabela oficial) + 120 bairros/cidades/times da PB.
- **Menores — flag `LIGA_MINORS` (DESLIGADA por padrão; LIGAR SÓ COM PARECER JURÍDICO + ORDEM DO DONO)** (`src/services/ligaMinors.js`). **Desligada:** nenhum dado de menor de 18 é coletado — cadastro de atleta com `birthDate` de menor → 403 `MINOR_SIGNUP_UNAVAILABLE` (nada gravado); **inscrição pública paga (`/api/tournament-registration`) de atleta menor → 403** (antes pedia responsável e gravava — ⚠️ mudança de comportamento de propósito, ver riscos); conta do app cujo `User.birthDate` declara menor não entra em elenco/time pela própria conta (link do time, convite da vaga, `/players/:id/link`, inscrição individual/dupla → 403); rotas do responsável `GET /api/liga/minors/consent`, `GET /minors/mine`, `POST /minors`, `POST /minors/:id/revoke`, `POST /minors/:id/roster` → **404 `indisponível`** para todo mundo (`GET /api/liga/minors/status` diz `{enabled}`). **Ligada:** o responsável (logado) cria `MinorProfile` (só o 1º nome + data declarada) aceitando o termo em destaque (versão `liga-menores-2026-11-v1` + data + hash do texto); `ageVerification` é SEMPRE `NONE` (autodeclaração não é prova; não existe rota que marque verificado); o menor NÃO é conta (sem login, @, busca, card, telefone); ligar a uma vaga exige ser o responsável E ter `SET_LINEUP` no time → a vaga vira "Atleta (menor)", fica FORA da artilharia/ranking (`playerStats`, `sportScorers`), não recebe conta nem convite, e os gols seguem no placar do time; aviso só para o responsável (`notifyGuardian`: in-app, nunca WhatsApp). Revogar = status REVOKED e a data de nascimento sai. Ligar: env `LIGA_MINORS=1` no Railway; desligar: remover. ⚠️ Pendente antes de ligar: tela do responsável (só API), convite/aceite da vaga pelo responsável, verificação de idade aceita pela lei, e o cadastro do app (`/api/auth/register`, usado pelo `club.html`) que recebe data de nascimento e não barra menor (é do varejo — fora da F6).
- **Privacidade** (`src/services/ligaPrivacy.js`, página **`/privacidade-club`** → `public/privacidade-club.html`, mobile-first; atalho "Privacidade" em `torneios.html`): `GET /api/liga/privacy/export` (logado, limitador 5/h) → arquivo `meus-dados-club.json`: conta (sem CPF: só `cpfCadastrado`), perfil de atleta, inscrições, inscrições online, elenco, lances da súmula, avisos escritos, preferências, push do Club, consentimentos, medalhas (só `identityHash`; nunca CPF nem o sal), vínculos, clubes, papéis, torneios que organiza, racha, ratings, avaliações do treinador, treinos, desafios, avisos do app, denúncias feitas, menores, pedidos. `GET /api/liga/privacy/summary` (o que segura a conta). `POST /api/liga/privacy/delete {confirm:'APAGAR MEUS DADOS'}` (limitador 5/h): perfil de atleta e @ apagados; vaga do elenco vira **"Atleta removido"** sem conta (gols seguem do time); inscrição só dele vira "Atleta removido" e na dupla só o 1º nome dele sai; racha idem; `TeamMembership` REMOVED; `ClubMembership`, papel PLAYER, preferências, push do Club (`app='club'`), consentimentos esportivos (`location_history`, `live_tracking`, `health_data`, `heatmap_optin`), seguidores, `AthleteRating`/Glicko do atleta (rankings públicos com nome e cidade), avaliações, presença de treino e avisos do app apagados; menores sob responsabilidade revogados. **NÃO mexe** em venda, NF-e, transação, saldo, inscrição paga, medalha (credencial assinada), papéis de organização nem nos dados do Master Cup (o que é de lá fica e vira pedido). Conta de login: desativada (mesmo padrão do "Excluir conta" do app, sem tocar no saldo) **só sem vínculo** — saldo/comissão > 0, compra no varejo, transação, torneio/clube dele, inscrição com dinheiro, conta de equipe ou jogos no Master Cup → login FICA e o pedido nasce `PENDING_ADMIN` (aba Privacidade da fila). Todo pedido grava `PrivacyRequest` (quem, quando, resumo). Quem apagou: `/atleta/:u`, card, histórico, níveis (`/api/club-ranking/athlete/:handle`) e arte do atleta → 404.
- **Telas:** `/moderacao` (`public/moderacao.html`, só admin; navegação inferior Denúncias · Suspensos · Privacidade · Registro; confirmações em folha de baixo; imagem externa NÃO é carregada — só `/media` e `/img`; atalho "Moderação (denúncias)" na home de `torneios.html` para admin global). `/t/:slug`: "Denunciar" discreto no rodapé e em cada aviso → folha de baixo (`public/club/denunciar.js`, `ClubReport.open/bind`, usa o `ClubMidia`; sem login pede para entrar). Aviso ocultado some do mural (página e `GET /:idOrSlug/posts`).
- **Schema** (aditivo; no INÍCIO do `STATEMENTS`, logo depois dos blocos F4/F5 — que os testes deles exigem nas primeiras posições — e antes de F3/F1/F0; repetido no FIM): colunas `Tournament.suspendedAt/suspendedReason/suspendedBy`, `TournamentPost.hiddenAt/hiddenBy`, `RosterPlayer.minorProfileId`, `MediaObject.blockedAt/blockedReason`; tabelas `ContentReport`, `ModerationLog`, `OrganizerSuspension`, `PrivacyRequest`, `MinorProfile` + `schema.prisma`. Limitadores novos em `ligaRateLimit`: `report`, `privacyExport`, `privacyDelete`.
- Teste: `npm run test:liga-f6` (`scripts/test-liga-f6-moderacao.js`, 58 checagens; banco local descartável; CI job `club`, banco `t_f6m`): filtro (positivos + falso-positivo Master Cup/PB), permissão papel × ação nova (anônimo, usuário, dono, coordenador, admin, organizador suspenso), denúncia (4 alvos, URL forjada ignorada, dedup, corrida com 3 iguais = 1, privado 404, 429), fila (descartar, ocultar/mostrar aviso, ocultar imagem com /media 404 e reenvio recusado), **suspenso invisível em 21 rotas públicas + 3 de entidade com o 404 idêntico ao inexistente** (`/api/tournaments/:id` e `:slug`, categorias, inscritos, jogos, classificação, avisos por id e slug, estatísticas, suspensões, patrocinadores, arte, QR, SSE, join-links, racha, `/api/public/tournaments/:slug`, ICS, telão, embed, inscrição pública; súmula, elenco, escudo público) + listas (vitrine, série, artilharia por esporte, histórico, onde atuo), dono/admin veem e só o admin escreve, organizador suspenso, filtro em cada rota, menores (flag off fechado e nada gravado; on: termo, sem verificação, vaga anônima fora do ranking, vaga sem conta/convite, aviso só ao responsável; conta de menor não entra em time), privacidade (export sem CPF/sal; apagar com e sem saldo; Master Cup intocado com pedido), Master Cup byte a byte, **prova de sabotagem** (7 travas) e app real. Tela: `npm run test:liga-f6-ui` (`scripts/test-liga-f6-ui.js`, Playwright 390 px, `PLAYWRIGHT_MODULE`/`CHROME_PATH`/`SHOTS_DIR`; fora do CI): Denunciar sem login e logado (rodapé e aviso), fila do admin (ocultar aviso, suspender com motivo, reativar), privacidade (baixar arquivo e apagar com a frase; conta com saldo mantém o login).
- **Não testado / limites:** produção (nada foi publicado); `/media` bloqueada continua no cache "immutable" da Cloudflare até purgar a URL (a resposta da ação avisa); conexão SSE aberta cai na suspensão, mas o cliente fica tentando (recebe 404); `prisma db push` local pode apagar o índice parcial (o boot recria); fluxo do responsável sem tela; o cadastro do app (`/api/auth/register`) segue aceitando data de menor (fora do domínio Club).
**Liga Aberta F7 — dinheiro (2026-11-19):** (tudo desligado por padrão — só funciona com ordem do dono)
- **a. Planos do organizador por TAMANHO, SEM PREÇO** (`src/services/organizerPlan.js`): catálogo = `free` + `PAID_TIERS` `pequeno`/`medio`/`grande` (limites PROVISÓRIOS no código: torneios ativos 40/80/200, categorias 30/50/100, times por categoria 96/128/256, avisos e imagens/mês 600/1500/5000) < env `LIGA_PLANS_JSON` (`{"medio":{"name":"Médio","limits":{...},"active":true}}`) < linha da tabela `OrganizerPlan` (vence; `active=false` desliga). `priceCents` continua NULO — preço, cartão, Pix e checkout NÃO existem. Plano pago só vale quando o **admin global** atribui: `POST /api/liga/admin/organizer-plan {userId|username|phone, planKey, note}` (ação global `PLAN_ADMIN` no `can()`, só admin/superadmin/manager; limitador `planAdmin` 60/h; de/para lido na transação com trava por organizador; `free` apaga a assinatura) → registro na tabela nova `OrganizerPlanLog` (quem, quando, de/para, motivo). `GET /api/liga/admin/organizer-plan?userId=|username=` (sem telefone na URL) e `GET /api/liga/admin/plan-log`. Público: `GET /api/liga/plans` (nome + limites). `GET /api/tournaments/me/plan` ganhou `catalog` (planos ativos, o atual marcado) e `contactUrl` (env `LIGA_PLAN_CONTACT_URL`, só https; sem ela o botão abre folha com "fale com a equipe do Club em qualquer loja ou no Instagram"). Rotas em `src/routes/ligaPlans.js` (montado em `/api/liga`). Tela `torneios.html#plano`: "Planos por tamanho" + "Fale com a gente para ampliar" + bloco "Trocar plano de organizador (admin)" só para admin global.
- **b. Orçamento de uniforme (Meta Fardamentos)** (`src/services/uniformQuote.js`): `GET|POST /api/tournaments/entries/:entryId/uniform-quote` — só quem gerencia o time (`can MANAGE_TEAM`: fundador/coordenador/admin global ou o admin do PRÓPRIO time; treinador/árbitro/jogador = 403; privado sem ser membro = o MESMO 404). Body `{consent:true, colors?, athleteCount?, note?}` — **sem `consent:true` = 400 `CONSENT_REQUIRED`** ("autorizo a Meta Fardamentos a me contatar"). Grava um `MfLead` (`source:'liga'`, `status:'novo'`, `segment:'liga'`) com nome/telefone SÓ da conta logada que pediu, `consentAt`, `crestUrl` (`/media/<sha>` ou https; data URI antigo vira `/media` — nunca base64), `colors` (padrão = cores do clube), `athleteCount` (padrão = jogadores do elenco), `tournamentId/entryId/clubId/requestedByUserId` e um `resumo` legível (sem telefone). **Sem duplicar:** mesma pessoa + mesmo clube (sem clube: mesmo nome de time no torneio) em 24 h devolve o pedido existente (200 `duplicate:true`), com trava `pg_advisory_xact_lock` (3 toques ao mesmo tempo = 1 lead). Conta que declara menor de 18 = 403 `MINOR`. Filtro de texto da F6 nas cores/observação. Limitador `uniformQuote` 10/h. Auditoria `uniform.quote`. **NÃO envia mensagem:** não chama `metaFardamentosAttendant`, `src/whatsapp.js` nem Cloud API — a equipe da Meta Fardamentos vê o lead em `/metafardamentos.html` (CRM → Leads: resumo + escudo quando `source==='liga'`) e decide o contato. Telas: ícone da camisa em cada time nos inscritos do organizador, "Pedir orçamento de uniforme" no card "Meu time" do admin do time (folha de baixo com escudo, cores, nº de atletas, observação e a caixa de autorização) e aviso no fim do `/criar-liga`. Privacidade: o export traz `pedidosDeUniforme` (com o resumo); apagar os dados tira nome, telefone, consentimento e a observação livre do lead (o pedido fica). ⚠️ O "→ Cliente" do painel MF copia nome/telefone para `MfCustomer` — isso não é apagado pela tela de privacidade do Club.
- **c. TenisCash por conquista** (`src/services/ligaCashRules.js`, tabelas novas `TournamentCashConfig` {tournamentId, rules JSON} e `TournamentCashAward` {tournamentId, categoryId, rule, userId, entryId, amount, transactionId, paidBy} com **chave única (tournamentId, categoryId, rule, userId)**). Conquistas: `TITLE` (campeão), `RUNNER_UP` (vice) — por `tournamentFormats.categoryChampion` — e `TOP_SCORER` (artilharia oficial, `medals.topScorers`; basquete = pontos). Melhor goleiro/MVP ficaram de fora (não há dado oficial). Valor = TenisCash **por atleta com conta**; padrão 0 em tudo. Rotas: `GET /api/tournaments/:id/cash-rules` (fundador/coordenador/admin: regras, travas, prévia por categoria, já pago) · `PUT /:id/cash-rules {rules}` (`MONEY` = fundador/admin; **com `cashEnabled` ligado TRAVA: só o admin global muda**; Master Cup = 409 `EXCLUDED`; auditoria `cash.rules`) · `POST /:id/cash-rules/pay {confirm:true, categoryId?}` (`MONEY`; limitador `cashPay` 20/h). **Só paga com `cashEnabled`** (que continua só o admin liga no `PATCH /:id`), torneio não arquivado, não suspenso, fora da lista de exclusão (Master Cup), categoria ENCERRADA de vez (campeão definido E nenhum jogo pendente — 3º lugar, reset). **Tetos:** por conquista por atleta `LIGA_CASH_RULE_MAX` (**padrão 0 = nada paga até o dono definir**) e total do torneio `LIGA_CASH_TOURNAMENT_MAX` (padrão = `PRIZE_CASH_MAX` 2000), somando conquistas já pagas + prêmio já pago; o `payPrize` legado agora usa a MESMA trava (`liga-cash:<id>`) e o mesmo teto total. Não recebe: time sem conta, vaga sem conta, vaga de menor (`minorProfileId`), conta que declara menor (nome nem aparece na prévia), conta desativada, técnico/auxiliar e **a organização do torneio** (dono, FOUNDER, COORDINATOR — conflito de interesse). **Idempotente:** transação com `pg_advisory_xact_lock` por torneio + chave única; pagar de novo não paga; mudar o valor depois não paga a diferença; **resultado corrigido depois do pagamento NÃO paga a conquista a outro time/atleta** (fica "o administrador decide"). Cada crédito = `User.balance` + `Transaction` (`type 'tournament_award'`, `balanceAfter`, metadata) + `TournamentCashAward` + auditoria `cash.award` na MESMA transação; aviso no app (sininho + push que o atleta escolheu), **nunca WhatsApp/e-mail** (`whatsapp:false`). Tela: card "TenisCash por conquista" no painel do torneio (folha: aviso desligado/travado, valores, prévia, "Pagar o que falta" só com TenisCash ligado e confirmação). ⚠️ Prêmio legado (`prizeCash`) e a regra `TITLE` são independentes — se os dois estiverem configurados o campeão recebe os dois (decisão do dono).
- **d. Medalha verificada** (já existia em `src/services/medals.js`): título = `PLACEMENT GOLD` (1º) e participação = `FINISHER` (todos os confirmados fora do pódio), emitidas em lote pelo organizador (`POST /api/medals/tournaments/:id/issue`, `can MANAGE_TOURNAMENT`), assinadas com a chave do emissor (Ed25519, Open Badges 3.0), CPF só como `identityHash` com sal. F7 completou: **conta que declara menor de 18 não recebe medalha** (bloqueio na prévia, no MVP e na emissão manual) e `topScorers` aceita o client da transação. Emissão automática ao encerrar o torneio NÃO foi feita (a medalha é ato do organizador).
- **Schema** (aditivo): `OrganizerPlanLog`, `TournamentCashConfig`, `TournamentCashAward` logo depois do bloco F6 no `STATEMENTS` (antes da F3); colunas do `MfLead` (`crestUrl, colors, athleteCount, tournamentId, entryId, clubId, requestedByUserId, consentAt` + índice `requestedByUserId, createdAt`) com `to_regclass`, logo depois do bloco do `clubId` da F2 (o teste da F3 exige o primeiro clubId lá). **Nada novo no `Tournament`** (coluna nova ali derrubaria toda leitura de torneio na janela pós-deploy). Limitadores novos: `uniformQuote`, `cashPay`, `planAdmin`.
- **Como ligar (só com ordem do dono):** planos pagos = admin atribui pela tela/rota (limites por `LIGA_PLANS_JSON` ou tabela `OrganizerPlan`; link de contato `LIGA_PLAN_CONTACT_URL`). TenisCash por conquista = (1) dono define `LIGA_CASH_RULE_MAX` (e, se quiser, `LIGA_CASH_TOURNAMENT_MAX`) no Railway; (2) admin liga `cashEnabled` no torneio; (3) fundador ou admin paga pela folha. Uniforme = já ativo (só cria lead, não envia nada).
- **Fica desligado:** `LIGA_CASH_RULE_MAX`=0 (nenhum crédito sai), `cashEnabled` falso em todo torneio novo, nenhum plano pago atribuído, `priceCents` nulo, nenhum envio de mensagem.
- Teste: `npm run test:liga-f7` (`scripts/test-liga-f7-dinheiro.js`, 51 checagens; banco local descartável; CI job `club`, banco `t_f7d`): boot recria colunas/tabelas num banco antigo, planos (catálogo sem preço, papel × ação da troca, registro, limite muda de verdade, env/tabela, sem telefone na URL), uniforme (papel × ação, consentimento, lead certo sem base64, sem duplicar + corrida, data URI → /media, menor, filtro, privado 404, 429, nada enviado: `WhatsAppOutbox`/whatsapp.js/Cloud API/atendente), TenisCash (ver/editar/pagar por papel, organizador não liga `cashEnabled`, desligado não paga, teto por conquista e total, trava das regras, paga só a adulto com conta, sem WhatsApp, idempotente + corrida, resultado mudou não repaga, jogo pendente não paga, organização não recebe, nome do menor oculto, prêmio legado no mesmo teto, suspenso/arquivado/Master Cup), medalha (ouro + concluinte assinadas, OB 3.0, sem CPF, menor sem medalha, reemissão não duplica), privacidade e **Master Cup intacto** + **prova de sabotagem** (6 travas + chave única no `pg_indexes`). Tela: `npm run test:liga-f7-ui` (`scripts/test-liga-f7-ui.js`, Playwright 390 px, `PLAYWRIGHT_MODULE`/`CHROME_PATH`/`SHOTS_DIR`; fora do CI).
- **Não testado:** produção (nada publicado); envio real nenhum (por definição); painel `/metafardamentos.html` só na leitura do código (sem teste de tela).
**Checklist antes de PUSH que mexe em `src/`:** 1) `node --check` nos arquivos · 2) `node scripts/check-requires.js` · 3) se mexeu em schema → garantir o `ALTER` aditivo no `ensureApexSchema.js` · 4) após merge/deploy → `curl` health 200 + endpoint real devolvendo **JSON** + dados certos.

### LEI 3 — TUDO DE PROGRAMAÇÃO FICA AQUI
**Stack:** Node + Express + Prisma + PostgreSQL (Railway), CommonJS; front vanilla HTML/JS em `public/`.
**Módulo APEX — arquivos:**
- Rotas: `src/routes/tournaments.js`
- Serviços: `src/services/{tournamentEngine, tournamentCash, notify, ensureApexSchema, matchSheet, futsalMasterCupSeed}.js`
- Front: `public/torneios.html` (gestão + tela do árbitro/súmula) · página pública `/t/:slug` e card `/atleta/:username` renderizados em `src/index.js`
  - **Página pública — menu de visões (2026-11-08):** dentro de cada categoria há um seletor de **4 abas** `.vtab` (JS: `VIEWS`/`VIEW`/`renderView`/`renderViews`) no padrão dos apps de competição (Sofascore/FotMob/LiveScore: sub-abas Standings/Playoffs/Top players, confirmado por pesquisa): **Jogos** (SÓ fase regular: GROUP/LEAGUE, default) · **Classificação** (tabela J/V/E/D/SG/PTS) · **Mata-mata** (chaveamento) · **Estatísticas**. Barra de abas rolável no mobile (overflow-x). **Dono 2026-11-09: o mata-mata NÃO aparece em Jogos — fica SÓ na aba Mata-mata** (`renderMatches` filtra só GROUP/LEAGUE). `load()` cacheia `DATA` (matches/stand/scorers/assists/cards) e só re-renderiza ao trocar de aba (não refetcha); guarda `CURID` evita corrida ao trocar de categoria; poll AO VIVO preservado. Tudo com estado vazio amigável.
    - **Aba Mata-mata (`renderBracket`) — dono 2026-11-09:** NÃO reinventar um chaveamento próprio. O dono pegou (print): o mata-mata CERTO é o que aparece em **Jogos** (cada jogo com **data/horário/ginásio**); a 1ª versão (colunas `.bracket`/`koMatchCard`) tirava essas infos e ficou pior → *"tá errado isso, o mata mata correto está em jogos"*. **`renderBracket` reusa `renderRoundBlocks`** (os MESMOS cards do Jogos via `matchHtml`), isolando só as fases não-GROUP/LEAGUE, ordenadas por `SO` (…→SEMI→THIRD→FINAL). Mostra data/ginásio, placar, **vaga do cruzamento** (`homeSourceLabel/awaySourceLabel`, ex "1º Chave A × 2º Chave B"), **AO VIVO**, W.O. e **🥅 Pênaltis** (linha adicionada no `matchHtml`, aparece nos dois). Card **🏆 Campeão** (`.bchamp`) no topo quando a FINAL encerra com `winnerEntryId`. Empty state se não há jogo de mata-mata. **Lição:** quando já existe uma renderização correta (Jogos), REUSAR, não fazer uma paralela que diverge.
    - **Aba Estatísticas completa (dono 2026-11-08: "estatística não é só artilheiro e assistente… gol marcado, gol sofrido"):** ⚽ Artilheiros · 🅰 Assistências · 🟨 Cartões (via `/stats/{scorers,assists,cards}`) **+** 🎯 **Melhor ataque (gols marcados)** e 🛡 **Melhor defesa (gols sofridos)** por time via `teamStatTable(DATA.stand,'attack'|'defense')` — **derivado da classificação** (`scoreFor`/`scoreAgainst`), **sem endpoint novo** (gols marcados/sofridos já vivem no standing; SG na aba Classificação).
- Teste: `scripts/test-tournament-engine.js` (`npm run test:tournament`)
- Segurança da Liga (F0): `src/services/{jwtSecret,imageGuard,ligaRateLimit,athleteSignupCode,secretGuard}.js` + `src/routes/loopView.js`; teste `scripts/test-liga-f0-seguranca.js` (`npm run test:liga-f0`)
- Permissão e privacidade da Liga (F1): `src/services/tournamentRoles.js` (`can()` = porta única), `src/services/tournamentAccess.js` (visibilidade), `src/services/tournamentAudit.js` (auditoria); teste `scripts/test-liga-f1-permissao.js` (`npm run test:liga-f1`)
- Identidade da Liga (F2): `src/services/clubIdentity.js` (clube do time, exclusão do Master Cup, migração), `src/services/rosterInvite.js` (convite de elenco), `src/services/athleteHistory.js` (histórico entre ligas), `src/services/profileMerge.js` (juntar perfis); `scripts/migrate-liga-f2-clubs.js`; `public/convite-elenco.html`; teste `scripts/test-liga-f2-identidade.js` (`npm run test:liga-f2`)
- Compartilhar e voltar (F4): `src/services/matchNotices.js` (aviso de fim de jogo + sem conta), `public/club/live-sse.js` (SSE com reconexão), `ClubMidia.openShareSheet` em `public/club/torneio-midia.js`; preferência de WhatsApp em `src/services/{notify,clubPush}.js`; teste `scripts/test-liga-f4-compartilhar.js` (`npm run test:liga-f4`) e tela `scripts/test-liga-f4-ui.js`
- Moderação e menores (F6): `src/services/{ligaModeration,ligaPrivacy,ligaMinors,contentFilter}.js`, `src/routes/ligaSafety.js` (`/api/liga`), `public/{moderacao,privacidade-club}.html`, `public/club/denunciar.js`; teste `scripts/test-liga-f6-moderacao.js` (`npm run test:liga-f6`) e tela `scripts/test-liga-f6-ui.js`
- Dinheiro (F7): `src/services/{ligaCashRules,uniformQuote}.js`, `src/services/organizerPlan.js` (planos por tamanho), `src/routes/ligaPlans.js` (`/api/liga`); teste `scripts/test-liga-f7-dinheiro.js` (`npm run test:liga-f7`) e tela `scripts/test-liga-f7-ui.js`
- Arquivos e desempenho (F5): `src/services/mediaStore.js` (mídia + `/media` + JSON sem base64), `src/services/mediaMigration.js` + `scripts/migrate-liga-f5-media.js`, `src/services/pagination.js` (cursor), `src/services/organizerPlan.js` (limites sem preço), `src/services/athleteCardStats.js` (card por esporte); teste `scripts/test-liga-f5-arquivos.js` (`npm run test:liga-f5`) e tela `scripts/test-liga-f5-ui.js`
**Schema (models APEX):** Tournament, TournamentCategory, TournamentEntry, EntryMember, TournamentMatch, MatchGame, TournamentStanding, AthleteRating, PlayChallenge, TournamentPost, AppNotification, RosterPlayer, MatchEvent, TournamentRole, MatchOfficial, TournamentAudit (F1), RosterInvite e ProfileMergeRequest (F2), MediaObject, OrganizerPlan e OrganizerSubscription (F5), ContentReport, ModerationLog, OrganizerSuspension, PrivacyRequest e MinorProfile (F6), OrganizerPlanLog, TournamentCashConfig e TournamentCashAward (F7; colunas novas no MfLead). Campos extra: `TournamentEntry.clubId` e `Club.originTournamentId` (F2), `Tournament.cashEnabled/prizePaidAt`, `Tournament.visibility` (`public|unlisted|private`), `Tournament.archivedAt/archivedBy` e `Tournament.requireRefereeAssignment` (F1), `Tournament.suspendedAt/suspendedReason/suspendedBy`, `TournamentPost.hiddenAt`, `RosterPlayer.minorProfileId`, `MediaObject.blockedAt` (F6), `TournamentEntry.entryTxId`.
**Convenções:**
- Entry = atleta/dupla (com conta, via EntryMember) **OU** time/clube (`team:true`, só nome, sem conta).
- Grupos pré-definidos são **respeitados** se todas as entries já têm `groupName` (não re-sorteia).
- `cashEnabled` trava o movimento REAL de TenisCash (só admin liga); inscrição cobra/estorna, prêmio paga com teto (`PRIZE_CASH_MAX`).
- **Súmula digital:** `RosterPlayer` (elenco: nome/número/goleiro/capitão) + `MatchEvent` (GOAL/ASSIST/YELLOW/RED por jogador; FOUL/TIMEOUT por time). `finalize` conta os GOAL → placar via `engine.applyMatchResult` → classificação/chave. Ranking: `GET /:id/stats/{scorers|assists|cards}?categoryId=`.
- Regra de futsal na súmula: falta acumulada por tempo, **6ª falta = tiro livre direto sem barreira** (alerta na tela).
- **SÚMULA OFICIAL (2026-11-08, comparada com CBFS/Copa SESC/Súmula da Partida — modelos que o dono mandou):** campos que TODO modelo oficial tem, implementados:
  - **Arbitragem:** `TournamentMatch.referee1/referee2/scorer` (árbitro 1, árbitro 2, mesa/anotador). `POST /matches/:id/officials {referee1,referee2,scorer}` grava sem finalizar; o `finalize` também aceita esses campos no body. Card "Arbitragem" na tela do árbitro (editável até fechar, read-only depois).
  - **Pênaltis (desempate mata-mata):** `TournamentMatch.homePenalties/awayPenalties/decidedByPenalties`. `finalize` body `{homePenalties,awayPenalties}`. ⚠️ Regra: pênaltis **SÓ decidem no mata-mata** (`stage` ≠ LEAGUE/GROUP) **E só quando o tempo normal empatou** (hs===as) **E** hp≠ap → `winnerEntryId` vai pelo nº de pênaltis (via override do `engine.applyMatchResult`, **sem** contar como gol; placar segue igual). Em liga/grupo o empate continua valendo 1 ponto (pênalti ignorado). Mata-mata decidido no tempo normal → pênalti ignorado.
  - **Comissão técnica + titular:** `RosterPlayer.role` (`PLAYER|COACH|ASSISTANT` — técnico/auxiliar levam cartão como atleta) + `RosterPlayer.started` (titular/banco). Badges TÉC/AUX/titular + função+titular no add do elenco.
  - **Gol EXIGE jogador** (`playerId` obrigatório no evento GOAL) — é o que faz a artilharia sair automática; não existe gol anônimo.
  - ⚠️ Schema: todas essas colunas são **aditivas** em `src/services/ensureApexSchema.js` (deploy não roda db push). Cliente Prisma regenera no `postinstall` do build.
- **COMO TESTAR a súmula/pênaltis (sem token, sem sujar prod):** (1) **autoteste em prod** — módulo `src/services/sumulaSelfTest.js` + rota guardada `POST /api/tournaments/_selftest?g=…` montam torneio-teste descartável SEMI→FINAL, fecham nos pênaltis, conferem placar/vencedor/avanço na chave e **apagam tudo** (RosterPlayer/MatchEvent não têm FK cascade → apaga na mão). **Rota é TEMPORÁRIA: criar, validar, REMOVER** (padrão da constituição). Já foi rodada e removida em 2026-11-08 (**9/9 em prod, 0 lixo**) — restaurar do histórico git (commit do PR #85) se precisar de novo. (2) **local:** Postgres descartável (`/usr/lib/postgresql/16/bin` roda como user `postgres`, não root) + `npm i --no-save prisma@5` + `prisma db push` + script que usa `matchSheet.finalizeMatch` (**10/10** em 2026-11-08).
- ⚠️ **Credencial no celular:** o formulário seguro `request_credential` **NÃO abre no app do celular** (volta "Denied"/401), então o dono logado no celular **não consegue me passar o token** por ali. Para operações que exigem auth em prod a partir do celular: ou o dono faz o clique na UI (ele está logado), ou uso rota temporária sem-token guardada por `?g=` (padrão da constituição). As escritas de súmula/elenco já estão abertas ("sem token por enquanto").
- **Foto automática do Instagram (cadastro de atleta):** `src/services/instagramPhoto.js` usa Business Discovery (API oficial Meta, só conta comercial). Cai pros envs que o projeto já tem (`META_PAGE_TOKEN`/`META_USER_TOKEN` + `META_INSTAGRAM_ID`/`META_IG_USER_ID`). **Status prod 2026-11-08: `configured:true` mas `found:false`** — Graph erro 100/33 "Object `1166660836520829` does not exist / missing permissions": o IG id configurado **não serve pra Business Discovery** (ou falta permissão `instagram_basic`). É **config da Meta** (não é bug) — não chutar o id. Pra ligar: confirmar o IG **User** ID real do @sportsetennis (17841…) + token com permissão, em `META_IG_BUSINESS_ID` no Railway. **Upload manual de foto funciona** e vence o automático — cadastro não depende disso.
**Torneio real em produção:** II Futsal Master Cup 2026 (`/t/futsal-master-cup-2026`), carregado da tabela oficial via `importFutsalMasterCup` (botão em /torneios.html; idempotente). 5 categorias, 65 jogos. PDF da tabela nos uploads (`TABELA_OFICIAL_II_MASTER_CUP*.pdf`).
- **⛔ REGRA (dono 2026-11-09, firme): SEGUIR A TABELA OFICIAL LITERAL — NÃO DEDUZIR, NÃO "CONSERTAR".** A tabela que o dono manda é a FONTE DA VERDADE. Transcreve exatamente o que está escrito, mesmo que pareça erro de digitação da organização (time de outro grupo, etc.). Se tiver erro, quem corrige é o **dono/organização**, não eu. ❌ **ERRO 2026-11-09 (origem):** o jogo 44 (60+) estava "Cabo Branco × Amigos CG" e o 51 (40+ B) "EBN × Brasil Sertão"; achei que eram erros (Cabo Branco/Brasil Sertão de outro grupo) e **DEDUZI** outros times pelo round-robin ("Causos × Amigos", "EBN × Santa Cruz"). O dono: *"vc precisa seguir a tabela que enviei, pq vc não está fazendo isso? qual é o seu problema?"*. Corrigido pra transcrição literal: **#44 = Cabo Branco × Amigos CG** (Cabo Branco entrou no elenco do 60+), **#51 = EBN × Brasil Sertão**, **#55 = grupo B**, **#56 = grupo A × "Vencedor do Jogo 01"**, **#30 = "Perdedor do Jogo 01"** (eram "Jogo 8" errado). Isto vale a regra global #1 (NUNCA CHUTAR/ADIVINHAR) estendida: **deduzir também é proibido quando existe uma fonte literal (a tabela).**
- **Import reconcilia:** `importFutsalMasterCup` corrige jogo de GRUPO `SCHEDULED` pra bater com a tabela (time/grupo trocado), nunca mexe em jogo jogado nem mata-mata. Rótulo por-resultado (`awaySourceLabel`, ex "Perdedor do Jogo 01") pros jogos que dependem de outro (30/56).
- **⛔ TIME = CLUBE ÚNICO em várias categorias (dono 2026-11-09): "Cabo Branco é um time só, com várias categorias. Isso é lógica e serve para todos."** O `TournamentEntry` é por-categoria (1 inscrição por categoria que o clube joga), mas a **identidade do clube (escudo/logo) é compartilhada**. Logo: `POST /entries/:id/logo` faz `updateMany` em TODAS as inscrições do mesmo nome+torneio (subiu/limpou uma vez → vale pra todas as categorias, qualquer time). O import também propaga a logo pras categorias sem escudo (`logosCopied`). Origem: Cabo Branco entrou novo no 60+ sem logo (aparecia "CB"). **Vale pra todo atributo de identidade do clube, não só logo.**
- **Página pública não cacheia (dono 2026-11-09):** `/t/:slug` + endpoints matches/standings/stats respondem `Cache-Control: no-store`; o cliente ainda põe cache-buster (`_=Date.now()` + `{cache:'no-store'}`) e recarrega no `pageshow` do bfcache. Origem: o dono via dado velho no iPhone ("pra mim não mudou / nada ainda") mesmo com o backend certo.
**A construir (roadmap):** credencial de árbitro/treinador (tirar o "sem token") · cadastro de atleta (@Instagram/WhatsApp + senha + foto — foto do IG só via Business Discovery p/ conta comercial; WhatsApp NÃO tem API de foto por número; senão upload) · súmula de **treino** (treinador) · dashboards de temporada/mês e mais filtros de ranking.
