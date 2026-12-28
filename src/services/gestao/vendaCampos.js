// Gestão (seção 16) — campos novos da venda no PDV:
//  origem (mecanismo 2, "Por quem você veio"), canal (mecanismo 5) e motivo do desconto (mecanismo 9).
// Origem e canal são opcionais. Venda com desconto sem motivo não salva.
'use strict';

const ORIGENS = [
  ['indicacao', 'Indicação de amigo ou família'],
  ['rede_social', 'Rede social'],
  ['avaliacao_internet', 'Avaliação na internet'],
  ['passou_na_frente', 'Passou na frente'],
  ['parceiro', 'Parceiro ou assessoria'],
  ['ja_era_cliente', 'Já era cliente'],
  ['outro', 'Outro'],
];
const CANAIS = [
  ['loja', 'Loja'],
  ['whatsapp', 'WhatsApp'],
  ['rede_social', 'Rede social'],
  ['site', 'Site'],
  ['outro', 'Outro'],
];
const MOTIVOS_DESCONTO = [
  ['regra_remarcacao', 'Regra de remarcação'],
  ['campanha', 'Campanha'],
  ['negociacao', 'Negociação'],
  ['defeito', 'Defeito'],
  ['outro', 'Outro'],
];

const rotulo = (lista, v) => { const o = lista.find((x) => x[0] === v); return o ? o[1] : null; };

class CampoVendaInvalido extends Error { constructor(m) { super(m); this.status = 400; } }

// lê e confere os três campos; desconto > 0 exige motivo
function lerCamposVenda(body, descontoAplicado) {
  const b = body || {};
  const pega = (v, lista, nome) => {
    const s = v == null ? '' : String(v).trim();
    if (!s) return null;
    if (!lista.some((o) => o[0] === s)) throw new CampoVendaInvalido(nome + ' inválido.');
    return s;
  };
  const origem = pega(b.origem, ORIGENS, 'Por quem você veio');
  const canal = pega(b.canal, CANAIS, 'Canal da venda');
  let motivoDesconto = pega(b.motivoDesconto, MOTIVOS_DESCONTO, 'Motivo do desconto');
  const desc = Number(descontoAplicado) || 0;
  // Caixa com a página antiga aberta (sem o campo de motivo) não fica travado: a venda passa sem motivo.
  // A página atual sempre manda o campo, e para ela o motivo continua obrigatório.
  const paginaSemCampo = !Object.prototype.hasOwnProperty.call(b, 'motivoDesconto');
  if (desc > 0 && !motivoDesconto && !paginaSemCampo) throw new CampoVendaInvalido('Venda com desconto: escolha o motivo do desconto.');
  if (desc <= 0) motivoDesconto = null;
  return { origem, canal, motivoDesconto };
}

module.exports = { ORIGENS, CANAIS, MOTIVOS_DESCONTO, rotulo, lerCamposVenda, CampoVendaInvalido };
