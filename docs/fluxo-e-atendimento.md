# Fluxo e atendimento pelas câmeras (Seção 21)

Decisão do Douglas em 28/12/2026: usar as câmeras que as lojas já têm (Tapo TC60) para medir, sem o vendedor marcar nada:

- quantas pessoas entraram;
- quantas foram atendidas e quantas não foram;
- quantos atendimentos viraram venda;
- quando uma zona de produto mudou e não voltou.

Nenhuma câmera nova é comprada.

**Onde ver:** `teniscash.com.br/gestao/fluxo`. O card "Fluxo e atendimento" fica no fim da Gestão.

## Regras

1. **Duas partes.**
   - **Contador da loja** (`scripts/contador-loja/`): programa em Python no computador da loja. Ele lê as câmeras por RTSP (`stream2`, a menor resolução), conta com YOLO nano e ByteTrack, e manda só números e eventos para o TenisCash.
   - **TenisCash** (`src/services/fluxo`, `src/routes/fluxo.js`, `public/gestao-fluxo.html`): guarda os eventos, cruza com as vendas e mostra o resultado.

   O vídeo não sai da loja.
2. **Nenhuma imagem de pessoa sai da loja.** A única imagem enviada ao TenisCash é o recorte de uma zona de produto, tirado quando não há ninguém dentro dela.
   - A API (`POST /api/contador/eventos`) recusa o lote inteiro se algum evento trouxer imagem fora de evento de zona, campo que não está na lista ou texto longo.
   - A calibração também não envia imagem: a linha da porta, o metro, o fardamento e as zonas são desenhados no computador da loja (`contador.py calibrar`), e só as coordenadas e a faixa de cor vão para o TenisCash.
3. **Sem reconhecimento de rosto.** Rosto é dado biométrico, e a LGPD trata dado biométrico como dado pessoal sensível.
   - O vendedor é reconhecido pela cor do fardamento no tronco.
   - O nome do vendedor vem da venda registrada no TenisCash.
   - A pessoa é sempre um `trackId`, um número que não a identifica.
4. **O vendedor não marca nada.**
5. **Uma loja primeiro.** O Douglas escolhe a loja. As outras só entram depois que a conferência passar por 2 semanas seguidas.
6. **A senha da câmera nunca vai no código nem no chat.** Ela fica no `.env` do computador da loja (`C:\TenisCash\Contador\.env`). O TenisCash guarda só o hash do código do contador. O teste 16 confere que nenhum arquivo do repositório tem usuário ou senha de câmera.
7. **Sem dado aparece "falta dado", nunca zero.** Os percentuais têm 1 casa decimal, arredondada meio para cima.
8. **Transparência com a equipe.** Antes de ligar, os vendedores recebem por escrito o aviso de que as câmeras medem fluxo e atendimento da loja, sem reconhecimento de rosto. O texto passa pelo advogado trabalhista do Douglas.

## O que o contador conta

| Evento | Regra |
|---|---|
| Entrada | Pessoa que não é vendedor cruza a linha da porta de fora para dentro. |
| Saída | Pessoa cruza de dentro para fora. |
| Grupo | Entradas a menos de `grupoSeg` (3 s) uma da outra e lado a lado formam 1 grupo. O sistema guarda as duas contagens, pessoas e grupos. |
| Atendimento | Pessoa que não é vendedor fica a até `distanciaAtendimentoM` (1,5 m) de um vendedor por `tempoAtendimentoSeg` (20 s) seguidos. Conta uma vez por pessoa rastreada. |
| Zona | A cada minuto, quando não há ninguém dentro da zona, ela é comparada com a foto de referência. Acima do limite gera MUDOU; ao voltar ao normal, VOLTOU; depois de `zonaForaMin` (30 min) ainda diferente, FORA_DA_REGUA. |
| Sinal | O contador avisa que está ligado a cada 5 minutos. Sem sinal por `sinalMaxMin` (15 min), aparece "parado desde {hora}". |
| Processador | Nas primeiras 3 horas o contador mede o uso do processador e os quadros por segundo que consegue. Se não der conta, a tela mostra "computador não aguenta". |

O fardamento é aprendido pela cor: o admin clica 10 vezes no peito de vendedores. Se a conferência mostrar mais de 10% de erro, o próximo passo é um classificador treinado com recortes da própria loja, que ainda não foi feito.

## Os números do card

- **Entradas:** em pessoas e em grupos.
- **Atendidas e não atendidas:** não atendidas = entradas − atendidas.
- **Taxa de atendimento:** atendidas ÷ entradas × 100.
- **Conversão:** vendas ÷ entradas × 100. A conversão por grupo é vendas ÷ grupos × 100.
- **Conversão do atendimento:** vendas ligadas a atendimento ÷ atendidas × 100.
- **Venda:** venda concluída no TenisCash (`Sale`, status `completed`), na loja, pelo `createdAt`. A venda feita no PDV do TenisCash é gravada na hora do balcão. Venda importada (com `erpReference`) usa o mesmo campo, e o card avisa quantas vieram assim.
- **Ligar a venda ao atendimento:**
  - Para cada venda, o sistema procura o atendimento da loja que terminou entre 15 minutos antes e 2 minutos depois e que ainda não está ligado a outra venda. Se houver mais de um, fica o mais longo.
  - O atendimento ligado recebe o vendedor da venda.
- **Atendimento sem venda:** se só um vendedor estava no turno, o atendimento vai para ele. O turno vem do ponto (`ClockIn`) ou, sem ponto naquele dia, da escala do mês. Se não, o atendimento fica "da loja".
- **Mapa de horas:** entradas e conversão por dia da semana e hora, nas últimas 4 semanas.

## Conferência

1. Na aba Conferência, o sistema sorteia 1 hora.
2. O admin assiste à gravação da câmera da porta, conta as entradas na mão e digita o número.
3. Erro = |sistema − manual| ÷ manual × 100.
4. Se o erro passar de `erroMaximoPct` (10%), aparece o aviso "contagem com erro alto". Enquanto a próxima conferência não passar, os números ficam fora do Mecanismo da intenção: `GET /api/fluxo/indicadores` devolve conversão, taxa de atendimento e entradas, ou o aviso.

A Seção 20 (Mecanismo da intenção) ainda não existe no código. Quando ela for feita, deve ler `GET /api/fluxo/indicadores`.

## Limites que são proposta do Claude

Ficam na aba Regras e podem ser mudados sem deploy:

- 5 quadros por segundo na porta e 3 no salão;
- atendimento a até 1,5 m por 20 s;
- ligação com a venda de 15 min antes até 2 min depois;
- grupo de 3 s;
- zona fora da régua depois de 30 min;
- erro máximo de 10% na conferência.

O limite de diferença de cada zona começa em 0,15, a fração dos pixels da zona que mudaram. Ele é calibrado na primeira semana, com exemplos para o Douglas aprovar.

## Aviso sobre produto

**A câmera diz qual zona mudou e quando, não qual produto.** Para saber o produto, o caminho é RFID, que ficou fora desta seção. Para achar o momento, abra a gravação da câmera (cartão de memória da Tapo) no minuto marcado.

## Ordem de implantação

1. **Porta, em uma loja:** contador, entradas, sinal de vida e conferência, por 2 semanas com erro de até 10%.
2. **Atendimento e venda:** fardamento, atendimento, ligação com a venda e o card completo.
3. **Zonas:** foto de referência, eventos e alertas.
4. **Outras lojas:** uma por vez, cada uma passando pela conferência.

## Testes

- `node scripts/test-fluxo.js`: itens 6, 7, 8, 9, 12, 13, 14, 15 e 16.
- `python scripts/contador-loja/test_logica.py`: itens 1 a 5, 10 e 11.
