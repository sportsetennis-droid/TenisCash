"""Seção 21 — regras do contador da loja, sem câmera e sem rede (testáveis com `python test_logica.py`).

Sem reconhecimento de rosto: a pessoa é um número de rastreamento (trackId) que não a identifica.
O vendedor é reconhecido pela cor do fardamento no tronco, nunca pela cara.
"""
import math
import uuid


# ------------------------------------------------------------------ porta
def lado(ponto, linha):
    """>0 de um lado da linha, <0 do outro (produto vetorial)."""
    (x1, y1), (x2, y2) = linha
    x, y = ponto
    return (x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)


class Porta:
    """Conta ENTRADA (fora → dentro) e SAIDA (dentro → fora) de quem não é vendedor.
    dentro: 'esquerda' ou 'direita' da linha, olhando a imagem do 1º para o 2º ponto.
    Na imagem o eixo y cresce para baixo: andando da esquerda para a direita, o que fica abaixo da linha está à direita."""

    def __init__(self, linha, dentro, camera_id, grupo_seg=3.0, grupo_dist_px=150.0):
        self.linha = linha
        self.sinal_dentro = 1 if dentro == 'direita' else -1
        self.camera_id = camera_id
        self.grupo_seg = grupo_seg
        self.grupo_dist_px = grupo_dist_px
        self.ultimo = {}          # trackId -> lado (+1 dentro, -1 fora)
        self.vendedor = {}        # trackId -> já visto como vendedor
        self.recentes = []        # (ts, ponto, grupoId) das últimas entradas

    def _lado(self, p):
        v = lado(p, self.linha)
        if v == 0:
            return 0
        return 1 if (v > 0) == (self.sinal_dentro > 0) else -1

    def atualizar(self, track_id, ponto, eh_vendedor, ts):
        """ts em segundos. Devolve lista de eventos."""
        if eh_vendedor:
            self.vendedor[track_id] = True
        l = self._lado(ponto)
        if l == 0:
            return []
        antes = self.ultimo.get(track_id)
        self.ultimo[track_id] = l
        if antes is None or antes == l or self.vendedor.get(track_id):
            return []
        if l == 1:
            return [self._entrada(track_id, ponto, ts)]
        return [{'tipo': 'SAIDA', 'ts': ts, 'cameraId': self.camera_id, 'trackId': str(track_id)}]

    def _entrada(self, track_id, ponto, ts):
        self.recentes = [r for r in self.recentes if ts - r[0] <= self.grupo_seg]
        grupo = None
        for (t, p, g) in self.recentes:
            if math.dist(p, ponto) <= self.grupo_dist_px:
                grupo = g
                break
        if grupo is None:
            grupo = uuid.uuid4().hex[:12]
        self.recentes.append((ts, ponto, grupo))
        return {'tipo': 'ENTRADA', 'ts': ts, 'cameraId': self.camera_id, 'trackId': str(track_id), 'grupoId': grupo}


# ------------------------------------------------------------------ atendimento
class Atendimentos:
    """Pessoa que não é vendedor a até `dist_m` de um vendedor por `tempo_seg` seguidos = 1 atendimento.
    Conta uma vez por pessoa rastreada. O evento sai quando o contato termina (com início, fim e duração)."""

    def __init__(self, camera_id, px_por_metro, dist_m=1.5, tempo_seg=20.0, folga_seg=2.0):
        self.camera_id = camera_id
        self.lim_px = dist_m * px_por_metro
        self.tempo = tempo_seg
        self.folga = folga_seg     # perde o vendedor por até 2 s (oclusão) sem quebrar o contato
        self.contato = {}          # trackId -> [inicio, ultimo_visto_perto]
        self.contados = set()

    def atualizar(self, pessoas, ts):
        """pessoas: lista de (trackId, (x, y) dos pés, eh_vendedor). Devolve eventos."""
        vend = [p for (_, p, v) in pessoas if v]
        eventos = []
        for (tid, p, v) in pessoas:
            if v or tid in self.contados:
                continue
            perto = any(math.dist(p, q) <= self.lim_px for q in vend)
            c = self.contato.get(tid)
            if perto:
                if c is None or ts - c[1] > self.folga:
                    self.contato[tid] = [ts, ts]
                else:
                    c[1] = ts
            elif c is not None and ts - c[1] > self.folga:
                eventos += self._fechar(tid)
        return eventos

    def _fechar(self, tid):
        c = self.contato.pop(tid, None)
        if c is None or tid in self.contados:
            return []
        dur = c[1] - c[0]
        if dur < self.tempo:
            return []
        self.contados.add(tid)
        return [{'tipo': 'ATENDIMENTO', 'ts': c[1], 'cameraId': self.camera_id, 'trackId': str(tid),
                 'inicio': c[0], 'fim': c[1], 'duracaoSeg': round(dur)}]

    def sumiu(self, tid):
        """rastreamento perdido: fecha o contato que estava aberto."""
        return self._fechar(tid)


# ------------------------------------------------------------------ zonas
class Zona:
    """Compara a zona com a foto de referência a cada minuto, só quando não há pessoa dentro."""

    def __init__(self, zona_id, camera_id, limite, fora_min=30):
        self.zona_id = zona_id
        self.camera_id = camera_id
        self.limite = limite
        self.fora_seg = fora_min * 60
        self.mudou_em = None
        self.alertou = False

    def checar(self, ts, diferenca, tem_pessoa):
        """diferenca: 0..1. Devolve lista de eventos (MUDOU, VOLTOU, FORA_DA_REGUA)."""
        if tem_pessoa or diferenca is None:
            return []
        ev = lambda tipo: {'tipo': tipo, 'ts': ts, 'cameraId': self.camera_id, 'zonaId': self.zona_id, 'diferenca': round(float(diferenca), 4)}
        if diferenca > self.limite:
            if self.mudou_em is None:
                self.mudou_em = ts
                return [ev('MUDOU')]
            if not self.alertou and ts - self.mudou_em >= self.fora_seg:
                self.alertou = True
                return [ev('FORA_DA_REGUA')]
            return []
        if self.mudou_em is not None:
            self.mudou_em = None
            self.alertou = False
            return [ev('VOLTOU')]
        return []


# ------------------------------------------------------------------ fardamento
def aprender_fardamento(amostras_hsv, folga=(8, 40, 40)):
    """amostras: [(h, s, v)] do tronco de vendedores marcados (10 imagens). Devolve a faixa de cor."""
    if not amostras_hsv:
        return None
    hs = [a[0] for a in amostras_hsv]
    ss = [a[1] for a in amostras_hsv]
    vs = [a[2] for a in amostras_hsv]
    return {'h': [max(0, min(hs) - folga[0]), min(179, max(hs) + folga[0])],
            's': [max(0, min(ss) - folga[1]), min(255, max(ss) + folga[1])],
            'v': [max(0, min(vs) - folga[2]), min(255, max(vs) + folga[2])]}


def eh_vendedor(hsv_medio, faixa, fracao=None, fracao_min=0.45):
    """hsv_medio: cor mediana do tronco. fracao: parte dos pixels do tronco dentro da faixa (se medida)."""
    if not faixa or hsv_medio is None:
        return False
    if fracao is not None:
        return fracao >= fracao_min
    h, s, v = hsv_medio
    return faixa['h'][0] <= h <= faixa['h'][1] and faixa['s'][0] <= s <= faixa['s'][1] and faixa['v'][0] <= v <= faixa['v'][1]


def pct(parte, todo):
    """1 casa decimal, meio para cima; sem base → None (falta dado)."""
    if not todo:
        return None
    return math.floor(parte * 1000 / todo + 0.5 + 1e-9) / 10
