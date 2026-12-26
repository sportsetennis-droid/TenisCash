# Auditoria da narrativa — 26/12/2026

Textos da Sports & Tennis que o cliente ou o vendedor lê e que ainda não seguem `docs/narrativa-da-marca.md`.
**Nada foi mudado**: é sugestão para o Douglas decidir. Não há lista de palavras proibidas (dono 26/12: "tira essas palavras, não tem nada a ver").
Fora da auditoria: nomes de produto, dados de cliente e regras de cálculo e comissão.

| Arquivo | Linha | Texto atual | Sugestão |
|---|---|---|---|
| `src/services/storeRadio.js` | 4 | A Sports & Tennis agradece sua compra! Aproveite seu novo produto e volte sempre. | A Sports & Tennis agradece! Agora é começar. A gente te acompanha pelo WhatsApp da loja. |
| `src/services/cupomDelivery.js` | 21 | Obrigado pela compra! 🧡 (fim da mensagem do cupom no WhatsApp) | Obrigado! Agora é começar, e a gente te acompanha por aqui. 🧡 |
| `public/cupom-vendedor.html` | 45 | OBRIGADO E VOLTE SEMPRE | OBRIGADO! NÃO DEIXA O ESPORTE PRA DEPOIS. |
| `src/services/aiAttendant.js` | 363–392 | Instrução do atendente virtual da Sports & Tennis no WhatsApp: "simpático, direto e prestativo". Não tem a narrativa. | Acrescentar a ordem do guia: acolher → ouvir o que a pessoa quer começar → produto certo → convite "Bora começar hoje?" → acompanhar, falando "a gente". |
| `src/services/copyGenerator.js` | 26–31 | Instrução padrão do redator de legendas da Sports & Tennis. Não tem a narrativa. | Acrescentar as sete peças: abrir com a pergunta e fechar em "Não deixa pra depois". |
| `src/ai/vocabulario-do-dono.js` | — | Base do prompt de todos os agentes. Não cita a narrativa. | Acrescentar: "Texto para cliente ou vendedor segue docs/narrativa-da-marca.md". |

Não cobertos: textos gravados no banco (aulas e questionário da Escola, mensagens salvas) e a **Seção 17** (mensagens de acompanhamento e roteiro do Drama do dia), que não existe no sistema nem no computador.
