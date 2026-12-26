# Narrativa da Meta Fardamentos — regra permanente

Texto do Douglas (26/12/2026). Todo texto da **Meta Fardamentos** que o empresário, a empresária ou a equipe dele lê segue esta narrativa: site, catálogo, propostas, mensagens, posts, legendas e telas.
A narrativa da Meta Fardamentos e a da Sports & Tennis (`docs/narrativa-da-marca.md`) não se misturam: cada marca usa só a sua.
O nome da outra marca está escrito como nos cadastros e nas lojas, **Sports & Tennis**. No texto do dono saiu "Esportes e Tênis", que é como se fala; a chave interna dela continua `esportes-e-tenis`.
As frases prontas ficam na tabela `MarcaFrase` com `marca = meta-fardamentos` (`GET /api/narrativa/frases?marca=meta-fardamentos`). As trocas do item 3.6 são conferidas em `src/services/narrativa.js` (`conferirMeta`) ao salvar frase, mensagem, roteiro ou legenda da Meta Fardamentos (`POST /api/narrativa/conferir`).

---

## 2. A narrativa

A Meta Fardamentos conta uma história só, no método StoryBrand (Donald Miller).

### 2.1 A tese (Decisão do Douglas)

- Toda empresa tem um propósito. A Meta Fardamentos não descobre nem cria esse propósito: a empresa já tem.
- O propósito pode ser **transpirado** através de uma camiseta.
- A farda não é roupa: é compromisso. O funcionário que veste o propósito é visto com ele e, por ser visto, assume a responsabilidade de representá-lo.

### 2.2 As sete peças

| Peça | Frase |
|---|---|
| **Herói** | O empresário ou a empresária que quer a empresa preparada para atender o cliente. |
| **Vilão** | O propósito que não chega no cliente. |
| **Guia** | A Meta Fardamentos. |
| **Plano** | 1. O propósito da empresa vai pra camiseta. 2. O funcionário veste e é visto com ele. 3. Sendo visto, assume a responsabilidade de representar. |
| **Convite** | "Faz tua equipe transpirar o teu propósito." |
| **Fracasso** | "O propósito fica só na cabeça de quem lidera a empresa." |
| **Sucesso** | "O propósito sai da cabeça de quem lidera e chega no cliente, pelo funcionário." |

### 2.3 Frases da marca (`marca = meta-fardamentos`)

| Chave | Texto | Aprovada |
|---|---|---|
| `heroi` | O empresário ou a empresária que quer a empresa preparada para atender o cliente. | sim |
| `vilao` | O propósito que não chega no cliente. | sim |
| `plano` | O propósito da tua empresa vai pra camiseta. Tua equipe veste e é vista com ele. Sendo vista, assume a responsabilidade de representar. | sim |
| `convite` | Faz tua equipe transpirar o teu propósito. | sim |
| `fracasso` | O propósito fica só na cabeça de quem lidera a empresa. | sim |
| `sucesso` | O propósito sai da cabeça de quem lidera e chega no cliente, pelo funcionário. | sim |
| `texto_completo` | O propósito da tua empresa chega no teu cliente? Quando ele fica só na cabeça de quem lidera a empresa, o cliente nunca sente. Na Meta Fardamentos, o teu propósito vai pra camiseta. Tua equipe veste, é vista com ele e assume a responsabilidade de representar. Aí o propósito sai da cabeça de quem lidera e chega no cliente, pelo funcionário. Faz tua equipe transpirar o teu propósito. | **não** (proposta: aparece com o selo "proposta" até o Douglas aprovar) |

### 2.4 Onde cada peça aparece

- **Anúncio, vídeo de marca, apresentação e proposta comercial:** as sete peças, abrindo pelo vilão (a pergunta) e fechando no convite.
- **Conteúdo de série** (posts do dia a dia): pode focar numa peça por vez, mas sempre fecha no convite: "Faz tua equipe transpirar o teu propósito."
- **Portfólio** (fardas já entregues): mostrar a equipe vestida, sendo vista pelo cliente dela.

---

## 3. Regras de escrita

1. **Os dois gêneros.** O herói é sempre "o empresário ou a empresária". Nunca "o empresário" sozinho, nunca "o dono" ou "a dona". Para quem comanda, usar "quem lidera a empresa".
2. **"Transpirar", não "vestir o propósito".** A palavra da marca é transpirar. "Veste o teu propósito" foi descartado pelo Douglas.
3. **A empresa já tem propósito.** Nunca escrever que a Meta Fardamentos descobre, cria ou define o propósito da empresa.
4. **O centro é o herói.** A Meta Fardamentos é o guia: pouco "nós", nada de "somos os melhores". A história é a da empresa do herói.
5. **Quem é "o cliente".** Nos textos da narrativa, "o cliente" é o cliente da empresa do herói, aquele que é atendido pelo funcionário. Nos textos internos sobre as empresas que compram da Meta Fardamentos, vale a regra do Douglas: "consumidor" é a empresa que ainda não comprou, e "cliente" é a que já comprou.
6. **Palavras e frases proibidas** em texto da narrativa, com a troca:

   | Proibido | Usar |
   |---|---|
   | o dono / a dona (da empresa) | quem lidera a empresa |
   | o empresário (sem "ou a empresária") | o empresário ou a empresária |
   | veste / vista o teu propósito | transpirar o teu propósito |
   | descobrir / criar / definir o teu propósito | (tirar: a empresa já tem propósito) |

7. **Fracasso como sal:** no máximo uma vez por peça. Nunca culpa.
8. **Não misturar marcas.** Nada da narrativa da Sports & Tennis ("deixar o esporte pra depois") em texto da Meta Fardamentos, e vice-versa.
9. **Só caso real.** Foto ou vídeo de equipe de cliente só com autorização de uso de imagem das pessoas e autorização da empresa para mostrar a marca dela no portfólio.
