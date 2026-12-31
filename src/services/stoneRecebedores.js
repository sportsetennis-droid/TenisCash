'use strict';

// =====================================================================
// Recebedores da Stone/Pagar.me (divisão de pagamento)
// =====================================================================
// Recebedor = quem recebe uma parte da venda (personal, clube parceiro, organizador).
// O cadastro vai direto para a Pagar.me: os dados pessoais NÃO ficam guardados no
// nosso banco. A Pagar.me abre a conta do recebedor e faz a conferência de
// identidade (prova de vida) por um link que vale poucos minutos.
// Documentação: docs.pagar.me/reference/criar-recebedor-1
// =====================================================================

const stone = require('./stoneConnect');

const digitos = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const texto = (v, max = 120) => String(v == null ? '' : v).trim().slice(0, max);

function cpfValido(cpf) {
  const c = digitos(cpf);
  if (c.length !== 11 || /^(\d)\1{10}$/.test(c)) return false;
  for (let t = 9; t < 11; t++) {
    let soma = 0;
    for (let i = 0; i < t; i++) soma += Number(c[i]) * (t + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}

// Monta o corpo do cadastro de recebedor PESSOA FÍSICA. Lança erro em português
// dizendo o campo que falta: nada é completado por conta própria.
function buildRecebedorPF(d) {
  const falta = [];
  const exige = (campo, valor) => { if (!valor) falta.push(campo); return valor; };
  const cpf = digitos(d.cpf);
  if (!cpfValido(cpf)) throw new Error('CPF inválido.');
  const nome = exige('nome completo', texto(d.nome));
  const email = exige('e-mail', texto(d.email).toLowerCase());
  const mae = exige('nome da mãe', texto(d.nomeMae));
  const nasc = exige('data de nascimento', /^\d{4}-\d{2}-\d{2}$/.test(String(d.nascimento || '')) ? d.nascimento : '');
  const renda = Math.round(Number(String(d.rendaMensal || '').replace(/\./g, '').replace(',', '.')) * 100);
  if (!Number.isFinite(renda) || renda <= 0) falta.push('renda mensal');
  const ocupacao = exige('ocupação', texto(d.ocupacao, 60));
  const ddd = digitos(d.ddd); const fone = digitos(d.telefone);
  if (ddd.length !== 2) falta.push('DDD');
  if (fone.length < 8 || fone.length > 9) falta.push('telefone');
  const cep = digitos(d.cep);
  if (cep.length !== 8) falta.push('CEP');
  const rua = exige('rua', texto(d.rua));
  const numero = exige('número', texto(d.numero, 20));
  const bairro = exige('bairro', texto(d.bairro, 60));
  const cidade = exige('cidade', texto(d.cidade, 60));
  const uf = texto(d.uf, 2).toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf)) falta.push('estado (UF)');
  const banco = digitos(d.banco);
  if (banco.length !== 3) falta.push('código do banco (3 números)');
  const agencia = digitos(d.agencia);
  if (!agencia || agencia.length > 4) falta.push('agência');
  const conta = digitos(d.conta);
  if (!conta || conta.length > 13) falta.push('conta');
  const contaDv = texto(d.contaDigito, 2);
  if (!contaDv) falta.push('dígito da conta');
  const tipoConta = d.tipoConta === 'savings' ? 'savings' : 'checking';
  if (falta.length) throw new Error('Falta preencher: ' + falta.join(', ') + '.');

  const [ano, mes, dia] = nasc.split('-');
  const corpo = {
    code: 'club-' + cpf,
    register_information: {
      type: 'individual',
      document: cpf,
      name: nome,
      email,
      mother_name: mae,
      birthdate: `${dia}/${mes}/${ano}`,
      monthly_income: renda,
      professional_occupation: ocupacao,
      phone_numbers: [{ ddd, number: fone, type: 'mobile' }],
      address: {
        street: rua,
        street_number: numero,
        complementary: texto(d.complemento, 60) || 'Sem complemento',
        neighborhood: bairro,
        city: cidade,
        state: uf,
        zip_code: cep,
        reference_point: texto(d.referencia, 60) || 'Sem referência',
      },
    },
    default_bank_account: {
      holder_name: nome.slice(0, 30),
      holder_type: 'individual',
      holder_document: cpf,
      bank: banco,
      branch_number: agencia,
      account_number: conta,
      account_check_digit: contaDv,
      type: tipoConta,
    },
    // A Stone exige o intervalo mesmo com o repasse automático desligado.
    transfer_settings: { transfer_enabled: false, transfer_interval: 'Daily', transfer_day: 0 },
  };
  const agDv = texto(d.agenciaDigito, 1);
  if (agDv) corpo.default_bank_account.branch_check_digit = agDv;
  return corpo;
}

// O que a tela mostra de um recebedor: nada de conta inteira nem CPF inteiro.
function resumo(r) {
  if (!r) return null;
  const doc = digitos(r.document);
  const ba = r.default_bank_account || {};
  const kyc = r.kyc_details || {};
  return {
    id: r.id,
    nome: r.name || (r.register_information && r.register_information.name) || null,
    tipo: r.type,
    cpfFinal: doc ? doc.slice(-4) : null,
    status: r.status || null,
    statusIdentidade: kyc.status || null,
    motivoIdentidade: kyc.status_reason || null,
    banco: ba.bank || null,
    contaFinal: ba.account_number ? String(ba.account_number).slice(-3) : null,
    criadoEm: r.created_at || null,
  };
}

async function listar(cfg) {
  const r = await stone.stoneFetch(cfg, '/core/v5/recipients?size=50');
  return (r && Array.isArray(r.data) ? r.data : []).map(resumo);
}

async function criarPF(cfg, dados) {
  let r;
  try {
    r = await stone.stoneFetch(cfg, '/core/v5/recipients', { method: 'POST', body: buildRecebedorPF(dados) });
  } catch (e) {
    // A Stone devolve o pedido inteiro no erro (CPF, conta). Mostra só o motivo.
    const b = e && e.body;
    if (b && (b.message || b.errors)) {
      const motivo = [b.message, b.errors ? JSON.stringify(b.errors) : ''].filter(Boolean).join(' ').slice(0, 400);
      const err = new Error('Stone ' + (e.status || '') + ': ' + motivo);
      err.status = e.status;
      throw err;
    }
    throw e;
  }
  return resumo(r);
}

async function obter(cfg, id) {
  return resumo(await stone.stoneFetch(cfg, '/core/v5/recipients/' + encodeURIComponent(id)));
}

// Link da conferência de identidade (prova de vida). Vale poucos minutos.
async function linkIdentidade(cfg, id) {
  const r = await stone.stoneFetch(cfg, '/core/v5/recipients/' + encodeURIComponent(id) + '/kyc_link', { method: 'POST', body: {} });
  return { url: r && r.url ? (/^https?:/i.test(r.url) ? r.url : 'https://' + r.url) : null, qrcode: (r && r.base64_qrcode) || null, expiraEm: (r && r.expires_at) || null };
}

module.exports = { buildRecebedorPF, cpfValido, resumo, listar, criarPF, obter, linkIdentidade };
