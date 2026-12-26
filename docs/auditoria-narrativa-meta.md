# Auditoria da narrativa — Meta Fardamentos (26/12/2026)

Textos da Meta Fardamentos que já existem e que o empresário, a empresária ou a equipe dele lê, comparados com `docs/narrativa-meta-fardamentos.md`. **Nada foi mudado.** O Douglas decide cada linha.

- Fora da auditoria: nomes de produto, dados de cliente, preços e regras de cálculo.
- Também fora: comentários de código e telas internas, onde "o dono" é o Douglas ou o dono de um torneio. A trava `conferirMeta` acusa essas palavras, mas elas não são texto da narrativa.
- A trava (item 3.6) rodou em todo texto da Meta Fardamentos do repositório e nas peças de comunicação da pasta local `docs/marketing/mf-*`. No repositório, nenhum texto da narrativa usa palavra proibida. As sugestões abaixo são de texto que ainda não conta a história (vilão → plano → convite).

## 1. Atendente do WhatsApp (o que a empresa lê na conversa)

| Arquivo:linha | Texto atual | Sugestão |
|---|---|---|
| `src/services/metaFardamentosKB.js:22` | tagline: "Transpire o seu proposito." | Manter (é a assinatura da logo e já usa "transpirar"). Como fecho de conversa, usar o convite: "Faz tua equipe transpirar o teu propósito." |
| `src/services/metaFardamentosKB.js:23` | posicionamento: "Centro Tecnologico de Criacao e Producao de Uniformes" | "A Meta Fardamentos leva o propósito da tua empresa pra camiseta, para a tua equipe ser vista com ele." |
| `src/services/metaFardamentosKB.js:87` | FAQ: "Sim, somos um centro de criacao e producao — ajudamos do desenho a producao." | "Sim. A arte parte do propósito que a tua empresa já tem e vai até a camiseta pronta." (menos "nós", regra 4) |
| `src/services/metaFardamentosKB.js:79` | FAQ: "Sim. A Meta Fardamentos produz uniforme corporativo, profissional/EPI, escolar e esportivo." | "Sim. Corporativo, profissional/EPI, escolar e esportivo: em todos, o propósito da tua empresa vai pra camiseta." |
| `src/services/metaFardamentosAttendant.js:157-174` (prompt) | Persona "centro de criacao e producao de uniformes"; eixo "qualidade, confianca e prova social"; sem a narrativa. | Acrescentar ao prompt as sete peças do item 2.2 e as regras do item 3 (empresário ou empresária, transpirar, a empresa já tem propósito, fechar no convite). Manter as regras de não citar preço nem prazo. |

## 2. Liga Aberta — orçamento de uniforme (quem gerencia o time lê)

| Arquivo:linha | Texto atual | Sugestão |
|---|---|---|
| `public/torneios.html:2477` | "Vai um pedido para a Meta Fardamentos com o escudo, as cores e o número de atletas. Nada é enviado automaticamente: a equipe deles vê o pedido e fala com você." | "O escudo do teu time vai pra camiseta. Vai um pedido para a Meta Fardamentos com o escudo, as cores e o número de atletas. Nada é enviado sozinho: a equipe vê o pedido e fala com você." |
| `public/criar-liga.html:235` | "Uniforme para os times? No Painel, em cada time, toque em Pedir orçamento de uniforme…" | Começar por "O escudo de cada time na camiseta?" e manter o resto. |

Observação: aqui o herói é quem organiza o time, não uma empresa. Decidir se a narrativa vale também para time esportivo.

## 3. Agente de copy (gera texto da marca)

| Arquivo:linha | Texto atual | Sugestão |
|---|---|---|
| `.claude/agents/brand-narrative-agent.md:40` | Meta Fardamentos = `b2b_premium`, "Institucional confiável, autoridade técnica, relacionamento longo" | Trocar por: "segue `docs/narrativa-meta-fardamentos.md` (propósito transpirado na camiseta; herói = o empresário ou a empresária)". |
| `src/services/brandProfiles.js:134-135` (arquétipo `b2b_premium`) | Pilares "case real, tecido/material, bastidor produção, cliente há X anos"; chamadas "Solicite orçamento", "Conheça nosso portfólio", "Atendimento consultivo" | Para a Meta Fardamentos: chamada única "Faz tua equipe transpirar o teu propósito."; pilares = vilão, plano, sucesso e portfólio com a equipe vestida (com autorização, regra 9). O arquétipo é usado por outras marcas: separar o da Meta Fardamentos antes de mudar. |

## 4. Peças de comunicação já feitas (pasta local `docs/marketing`, não versionada)

| Arquivo:linha | Texto atual | Sugestão |
|---|---|---|
| `docs/marketing/mf-time-campeao-2026-12-17/LEGENDA.txt:1` | "…o freguês de vinte anos entra, chama o dono pelo nome…" | "…chama quem lidera a mercearia pelo nome…" (regra 3.1). |
| `docs/marketing/mf-metas-2027-2026-12-26/LEGENDA.txt` (publicada hoje) | Termina em "Chama no WhatsApp (83) 2182-3948." | Conteúdo de série fecha no convite (item 2.4): acrescentar "Faz tua equipe transpirar o teu propósito." antes do WhatsApp. |

Daqui para frente toda peça da Meta Fardamentos registrada em `/criacao.html` passa pela trava, e a troca aparece no registro.
