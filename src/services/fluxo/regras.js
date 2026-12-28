// Seção 21 — Fluxo e atendimento pelas câmeras: regras puras (sem banco), usadas pela API e pelos testes.
// Sem reconhecimento de rosto. O contador da loja manda só números e eventos; o vídeo não sai da loja.
'use strict';

const CONFIG_PADRAO = {
  fpsPorta: 5, fpsSalao: 3, // proposta do Claude
  distanciaAtendimentoM: 1.5, tempoAtendimentoSeg: 20, // proposta do Claude
  janelaVendaAntesMin: 15, janelaVendaDepoisMin: 2, // proposta do Claude
  grupoSeg: 3, zonaForaMin: 30, erroMaximoPct: 10, sinalMaxMin: 15,
};

// percentual com 1 casa, meio para cima; sem base → null ("falta dado"), nunca zero
function pct(parte, todo) {
  if (todo == null || parte == null || !(Number(todo) > 0)) return null;
  return Math.floor((Number(parte) * 1000) / Number(todo) + 0.5 + 1e-9) / 10;
}
const FALTA = 'falta dado';
const mostra = (v, suf = '') => (v == null ? FALTA : String(v).replace('.', ',') + suf);

// item 3.1. entradas null = sem contador ligado (falta dado)
function taxas({ entradas, grupos = null, atendidas, vendas, vendasLigadas }) {
  if (entradas == null) {
    return { entradas: null, grupos: null, atendidas: null, naoAtendidas: null, taxaAtendimento: null, vendas: vendas == null ? null : vendas, conversao: null, conversaoGrupo: null, conversaoAtendimento: null };
  }
  const at = atendidas == null ? null : atendidas;
  return {
    entradas, grupos, atendidas: at,
    naoAtendidas: at == null ? null : Math.max(0, entradas - at),
    taxaAtendimento: pct(at, entradas),
    vendas: vendas == null ? null : vendas,
    conversao: pct(vendas, entradas),
    conversaoGrupo: pct(vendas, grupos),
    conversaoAtendimento: pct(vendasLigadas, at),
  };
}

// item 2.2. vendas: [{id, ts, vendedorId}], atendimentos: [{id, fim, duracaoSeg, vendaId?}] da mesma loja.
// Para cada venda (em ordem de horário), o atendimento que terminou entre antes e depois da venda,
// ainda sem venda; mais de um → o mais longo. Devolve [{vendaId, atendimentoId, vendedorId}].
function ligarVendas(vendas, atendimentos, cfg = CONFIG_PADRAO) {
  const antes = cfg.janelaVendaAntesMin * 60000; const depois = cfg.janelaVendaDepoisMin * 60000;
  const usados = new Set(atendimentos.filter((a) => a.vendaId).map((a) => a.id));
  const ligadasJa = new Set(atendimentos.filter((a) => a.vendaId).map((a) => a.vendaId));
  const out = [];
  for (const v of [...vendas].sort((a, b) => new Date(a.ts) - new Date(b.ts))) {
    if (ligadasJa.has(v.id)) continue;
    const tv = new Date(v.ts).getTime();
    const cand = atendimentos.filter((a) => !usados.has(a.id)).filter((a) => {
      const tf = new Date(a.fim).getTime();
      return tf >= tv - antes && tf <= tv + depois;
    }).sort((a, b) => (b.duracaoSeg - a.duracaoSeg) || (new Date(b.fim) - new Date(a.fim)));
    if (!cand.length) continue;
    usados.add(cand[0].id);
    out.push({ vendaId: v.id, atendimentoId: cand[0].id, vendedorId: v.vendedorId || null });
  }
  return out;
}

// item 2.3. sem venda: um vendedor só no turno → ele; senão "da loja"
function atribuirEscala(vendedoresNoTurno) {
  const u = [...new Set((vendedoresNoTurno || []).filter(Boolean))];
  return u.length === 1 ? { vendedorId: u[0], origemVendedor: 'ESCALA' } : { vendedorId: null, origemVendedor: 'NENHUMA' };
}

// item 3.4. sem sinal por mais de sinalMaxMin → parado
function statusContador(ultimoSinal, agora = new Date(), cfg = CONFIG_PADRAO) {
  if (!ultimoSinal) return { ligado: false, texto: 'nunca ligado' };
  const t = new Date(ultimoSinal);
  if (agora - t > cfg.sinalMaxMin * 60000) return { ligado: false, desde: t.toISOString(), texto: `parado desde ${horaFortaleza(t)}` };
  return { ligado: true, texto: 'ligado' };
}
function horaFortaleza(d) {
  const x = new Date(new Date(d).getTime() - 3 * 3600000);
  return `${String(x.getUTCHours()).padStart(2, '0')}h${String(x.getUTCMinutes()).padStart(2, '0')}`;
}

// item 5
function conferencia(manual, sistema, cfg = CONFIG_PADRAO) {
  if (!(Number(manual) > 0) || sistema == null) return { erroPct: null, passou: false, aviso: FALTA };
  const erro = Math.floor((Math.abs(Number(sistema) - Number(manual)) * 1000) / Number(manual) + 0.5 + 1e-9) / 10;
  const passou = erro <= cfg.erroMaximoPct;
  return { erroPct: erro, passou, aviso: passou ? null : 'contagem com erro alto' };
}

// item 0.2 / 6. Payload do contador: só tipo, horário, câmera, duração, trackId. Imagem só em evento de zona.
const TIPOS = ['ENTRADA', 'SAIDA', 'ATENDIMENTO', 'MUDOU', 'VOLTOU', 'FORA_DA_REGUA', 'SINAL', 'REFERENCIA', 'CPU'];
const CAMPOS = {
  ENTRADA: ['tipo', 'ts', 'cameraId', 'trackId', 'grupoId'],
  SAIDA: ['tipo', 'ts', 'cameraId', 'trackId'],
  ATENDIMENTO: ['tipo', 'ts', 'cameraId', 'trackId', 'inicio', 'fim', 'duracaoSeg'],
  MUDOU: ['tipo', 'ts', 'cameraId', 'zonaId', 'diferenca', 'foto'],
  VOLTOU: ['tipo', 'ts', 'cameraId', 'zonaId', 'diferenca', 'foto'],
  FORA_DA_REGUA: ['tipo', 'ts', 'cameraId', 'zonaId', 'diferenca', 'foto'],
  REFERENCIA: ['tipo', 'ts', 'cameraId', 'zonaId', 'foto', 'pessoasNaZona'],
  SINAL: ['tipo', 'ts', 'versao', 'cameras', 'cpuPct', 'fps'],
  CPU: ['tipo', 'ts', 'cpuPct', 'fpsPorta', 'fpsSalao', 'aguenta'],
};
const PARECE_IMAGEM = /^data:|base64|\.(jpe?g|png|webp|gif|bmp)(\?|$)/i;
function validarEvento(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'evento inválido';
  if (!TIPOS.includes(e.tipo)) return `tipo desconhecido: ${e.tipo}`;
  const permitidos = CAMPOS[e.tipo];
  for (const k of Object.keys(e)) if (!permitidos.includes(k)) return `campo não aceito em ${e.tipo}: ${k}`;
  if (!e.ts || isNaN(new Date(e.ts))) return 'horário inválido';
  const temZona = ['MUDOU', 'VOLTOU', 'FORA_DA_REGUA', 'REFERENCIA'].includes(e.tipo);
  for (const [k, v] of Object.entries(e)) {
    if (k === 'foto') continue;
    if (typeof v === 'string' && (v.length > 200 || PARECE_IMAGEM.test(v))) return `imagem ou texto longo fora da foto de zona (${k})`;
    if (v && typeof v === 'object' && k !== 'cameras') return `campo ${k} não pode ser objeto`;
  }
  if (e.foto != null) {
    if (!temZona) return 'imagem só é aceita em evento de zona';
    if (!e.zonaId) return 'foto de zona sem zona';
    if (e.pessoasNaZona) return 'foto de zona com pessoa dentro não é aceita';
    if (typeof e.foto !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/i.test(e.foto)) return 'foto de zona inválida';
  }
  if (e.tipo === 'ATENDIMENTO' && !(Number(e.duracaoSeg) >= 0)) return 'atendimento sem duração';
  return null;
}

// item 5.1: sorteia 1 hora do expediente (10h–21h) de um dia da semana passada
function sortearHora(semente = Math.random()) {
  const dia = Math.floor(semente * 7); const hora = 10 + Math.floor(((semente * 7) % 1) * 11);
  return { diasAtras: 1 + dia, hora };
}

module.exports = { CONFIG_PADRAO, FALTA, pct, mostra, taxas, ligarVendas, atribuirEscala, statusContador, horaFortaleza, conferencia, validarEvento, TIPOS, sortearHora };
