# Treino da IA de atendimento pelo WhatsApp

Decisão do Douglas, 29/12/2026: a IA de atendimento só responde ao cliente com a autorização dele, pelo WhatsApp, e aprende com cada aprovação e correção. É o braço de atendimento da Super Inteligência Sports & Tennis.

## Como funciona

1. Cliente escreve no WhatsApp da Sports & Tennis (privado). **Nada vai para o cliente.**
2. A IA escreve a proposta (consulta o estoque, mas não chama vendedor nem envia nada) e manda para o WhatsApp do Douglas:
   - `🎓 Treino #12 · nome · telefone`
   - o que o cliente escreveu, o que ele quer e o que ela responderia.
3. O Douglas responde no WhatsApp:
   - **`OK 12`** → a proposta vai para o cliente e vira **resposta aprovada**. Só `ok`, sem número, vale apenas quando há um único treino esperando; com mais de um, ela pede o número.
   - **`NÃO 12 como tem que ser`** → vira **regra**, a IA refaz e manda a versão nova (v2) para aprovar.
   - **`NÃO 12`** sem texto → ela pergunta como tem que ser; a próxima mensagem dele é a correção.
   - **`RESPONDE 12 texto`** → envia exatamente o texto dele para o cliente e guarda como resposta aprovada.
   - **`TREINO OFF` / `TREINO ON` / `TREINO STATUS`** → desliga, liga ou mostra quantas propostas esperam e quanto ela já aprendeu.
4. Se o cliente escreve de novo antes da aprovação, a mensagem entra no mesmo número e a proposta é refeita.

## Quem escreve as propostas: o Claude do plano do dono, de 15 em 15 minutos

Decisão do Douglas, 29/12/2026: sem saldo de API nem outra IA. Uma tarefa agendada no notebook dele acorda o Claude (Claude Code, plano que ele já paga) a cada 15 minutos:
1. `node scripts/treino-agente.js fila` — se der `FILA VAZIA`, para na hora.
2. Para cada mensagem: lê a política, as regras e as respostas aprovadas que vêm junto; se for produto, consulta `node scripts/treino-agente.js produtos "<modelo>"` (estoque real); se o item veio com `refazer`, segue o "como tem que ser" do dono.
3. Grava com `node scripts/treino-agente.js proposta <id> <arquivo.json>` (`{"intencao","proposta"}`) — o TenisCash manda o cartão ao dono.

No servidor: `TREINO_MOTOR` = `agente` (padrão) ou `ia` (usa a API). Rotas do agente: `/api/whatsapp/treino/agente/{fila,produtos,:id/proposta}`, protegidas pelo cabeçalho `x-guard` (segredo `ROUTE_GUARD_TREINO` em `C:/Users/dougl/.teniscash/route-guards.env`; no código só o sha256). O cartão chega com até 15 min de atraso; o notebook precisa estar ligado.

## Sem a IA (API sem crédito)

Se o modelo não responde, o sistema não inventa proposta: reaproveita uma resposta já aprovada para mensagem parecida (60% das palavras em comum) ou avisa no cartão e pede `RESPONDE 12` + o texto exato. As regras continuam sendo gravadas e entram quando o modelo voltar.

## Como ela aprende

Toda proposta nova leva no prompt:
- as últimas 40 **regras** que o Douglas ensinou nas reprovações (a mais nova vence);
- as últimas 15 **respostas aprovadas** (cliente → resposta), para seguir o jeito;
- a política do WhatsApp: não vender por aqui; quem quer comprar recebe a lista das lojas com o WhatsApp de cada uma; troca, garantia, 2ª via, endereço, site e Founder & CEO pelo *menu*.

## Dados e código

- Tabelas `TreinoAtendimento` (cada proposta, versões, correções, envio) e `TreinoLicao` (regras e exemplos). Gatilho no Postgres: **o histórico não se apaga**.
- Código: `src/services/treinoAtendimento.js`; ganchos em `src/routes/whatsapp.js`; proposta em modo rascunho em `src/services/aiAttendant.js` (`draft: true`).
- Admin: `GET /api/whatsapp/treino` (histórico + lições).
- Com o treino ligado, nenhuma resposta automática sai (nem menu, nem pergunta do nome). Vendedores, grupo e os comandos do dono seguem como antes.
- Desligar sem deploy: `TREINO OFF` no WhatsApp do dono (ou `WA_TREINO=0` no Railway).
