# Contador da loja (Seção 21)

Programa que roda no computador da loja. Ele lê as câmeras Tapo pela rede da loja, conta e manda **só números e eventos** para o TenisCash. O vídeo não sai da loja, e o programa não reconhece rosto: o vendedor é reconhecido pela cor do fardamento.

## Instalar (uma vez)

1. No app Tapo, crie a conta da câmera em: câmera → Configurações → Configurações avançadas → Conta da câmera.
2. No roteador, reserve um IP fixo para cada câmera.
3. Em `teniscash.com.br/gestao/fluxo` → Câmeras, clique em **Gerar código do contador**. O código aparece uma vez só.
4. No PowerShell como administrador, dentro desta pasta, rode `.\instalar.ps1`.
5. Abra `C:\TenisCash\Contador\.env` no Bloco de Notas e preencha:
   - o código do contador;
   - o usuário e a senha da câmera;
   - os IPs das câmeras.

   A senha fica só nesse arquivo, e ninguém precisa mandá-la por mensagem.
6. Em `C:\TenisCash\Contador`, rode `venv\Scripts\python contador.py testar`. Ele confere o código, as câmeras e a ligação com o TenisCash.
7. Rode `venv\Scripts\python contador.py calibrar` para cada câmera:
   - **porta:** a linha de entrada e o lado de dentro;
   - **1 metro:** dois pontos no chão a 1 metro um do outro;
   - **fardamento:** 10 cliques no peito de vendedores de fardamento;
   - **zonas de produto:** só nas câmeras do salão.
8. Reinicie a tarefa `TenisCashContador` (ou o computador).

## O que vai para o TenisCash

- entradas, saídas e grupos;
- atendimentos (início, fim e duração);
- eventos de zona (mudou, voltou, fora da régua) e o sinal de vida a cada 5 minutos;
- o uso do processador nas primeiras horas.

A pessoa é sempre um número de rastreamento, que não a identifica. A única imagem enviada é o recorte de uma zona de produto, tirado quando não há ninguém dentro dela. O TenisCash recusa qualquer outra imagem.

## Testes

Rode `python test_logica.py`. São as regras de entrada, vendedor, grupo, atendimento e zona.
