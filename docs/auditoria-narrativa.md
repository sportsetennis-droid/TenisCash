# Auditoria da narrativa — 26/12/2026

Auditoria dos textos que o consumidor, o cliente ou o vendedor lê no código, nos templates e nos seeds, comparados com `docs/narrativa-da-marca.md`.
Ficaram fora, como manda a regra: nomes de produto, dados de cliente e regras de cálculo e comissão.

## 1. Corrigido automaticamente (palavra proibida → troca do item 3.5)

| Arquivo | Linha | Antes | Depois |
|---|---|---|---|
| `src/routes/labels.js` | 96 | CONFORTO NO MOVIMENTO. ESTILO EM AÇÃO. | CONFORTO NO ESPORTE. ESTILO EM AÇÃO. |
| `src/routes/labels.js` | 106 | MOVIMENTO, CONFIANÇA E ATITUDE. | ESPORTE, CONFIANÇA E ATITUDE. |

São as frases de benefício das etiquetas de produto, que vão para a loja. Nenhuma outra palavra da lista apareceu em texto para consumidor ou cliente da Sports & Tennis.

## 2. Para o Douglas decidir (nada foi mudado)

### 2.1 "Movimento" com outro sentido

Aqui a palavra não fala do esporte do cliente. Trocar por "esporte" estragaria o sentido, então não mexi.

| Arquivo | Linha | Texto atual | Quem lê | Sugestão |
|---|---|---|---|---|
| `public/atividade.html` | 614 | em movimento (tempo da atividade no app) | atleta do app | tempo ativo |
| `public/atividade.html` | 747, 765 | Tempo em movimento | atleta do app | Tempo ativo |
| `public/club.html` | 1802 | Tempo em movimento | atleta do Club | Tempo ativo |
| `src/services/rh/seedJobs.js` | 38, 67 | Quando a loja está sem movimento, o que você faz? | candidato a vendedor | Quando a loja está vazia, o que você faz? |
| `src/services/rh/screening.js` | 225 | fins de semana de movimento forte | candidato a vendedor | fins de semana de loja cheia |
| `src/services/rh/screening.js` | 228 | Espera o movimento melhorar | candidato a vendedor | Espera a loja encher |
| `src/services/rh/screening.js` | 232 | Sábado de movimento e faltam 2 vendedores | candidato a vendedor | Sábado de loja cheia e faltam 2 vendedores |

### 2.2 Textos da Sports & Tennis fora da narrativa

| Arquivo | Linha | Texto atual | Sugestão |
|---|---|---|---|
| `src/services/storeRadio.js` | 4 | A Sports & Tennis agradece sua compra! Aproveite seu novo produto e volte sempre. | A Sports & Tennis agradece! Agora é começar. A gente te acompanha pelo WhatsApp da loja. |
| `src/services/cupomDelivery.js` | 21 | Obrigado pela compra! 🧡 (fim da mensagem do cupom no WhatsApp) | Obrigado! Agora é começar, e a gente te acompanha por aqui. 🧡 |
| `public/cupom-vendedor.html` | 45 | OBRIGADO E VOLTE SEMPRE | OBRIGADO! NÃO DEIXA O ESPORTE PRA DEPOIS. |
| `src/services/aiAttendant.js` | 363–392 | Instrução do atendente virtual da Sports & Tennis no WhatsApp: "simpático, direto e prestativo". Não tem a narrativa. | Acrescentar a ordem do guia (empatia → ouvir o que a pessoa quer começar → produto certo → convite "Bora começar hoje?" → acompanhar), o "a gente" e a lista de palavras proibidas. |
| `src/services/copyGenerator.js` | 26–31 | Instrução padrão do redator de legendas da Sports & Tennis: tom, gírias e "levar à loja". Não tem a narrativa. | Acrescentar as sete peças, a regra de abrir com a pergunta e fechar em "Não deixa pra depois", e a lista de palavras proibidas. |
| `src/routes/labels.js` | 91, 95 | MOVA-SE COM CONFIANÇA E ATITUDE. / VISTA SUA ATITUDE. MOVA-SE COM CONFIANÇA. | "Mova-se" é a mesma ideia de "movimento". Sugestão: JOGUE COM CONFIANÇA E ATITUDE. / VISTA SUA ATITUDE. JOGUE COM CONFIANÇA. |
| `src/ai/vocabulario-do-dono.js` | — | Base do prompt de todos os agentes. Não cita a narrativa. | Acrescentar uma linha: "Texto para consumidor, cliente ou vendedor segue docs/narrativa-da-marca.md". |

### 2.3 Fora da narrativa, mas de outra marca (não mexer sem ordem)

| Arquivo | Linha | Texto atual | Observação |
|---|---|---|---|
| `src/services/aiAttendant.js` | 395 | conhecida pelo PREÇO BAIXO e bom custo-benefício | Atendente do Baratão: outra empresa, com o preço como proposta. A narrativa é da Sports & Tennis. |
| `src/services/metaFardamentosAttendant.js` | 96, 159 | "o básico do pedido" | Instrução interna da atendente da Meta Fardamentos: o cliente não lê. |

## 3. O que esta auditoria não cobriu

- **Textos que moram no banco**: aulas e questionário da Escola, mensagens salvas, peças antigas em `/criacao`. A trava passa a valer para o que for salvo daqui pra frente nas frases da marca e nas peças da Sports & Tennis. O que já está gravado precisa de uma varredura no banco.
- **Seção 17** (mensagens de acompanhamento, Parte B; roteiro do Drama do dia, Parte C; regra 11 da palavra "movimento"): não existe no sistema nem em nenhum arquivo do computador. Sem o texto da Seção 17 não dá para implementar essas partes sem inventar.
