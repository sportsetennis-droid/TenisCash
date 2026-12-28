"""Testes do contador da loja (seção 21, itens 9.1 a 9.5, 9.10 e 9.11). Rode: python test_logica.py"""
from logica import Porta, Atendimentos, Zona, aprender_fardamento, eh_vendedor, pct

LINHA = ((0, 100), (200, 100))  # linha horizontal; olhando a imagem de (0,100) para (200,100), y > 100 (abaixo) fica à direita
n = 0


def t(nome, fn):
    global n
    fn()
    n += 1
    print('ok  ', nome)


def porta():
    # dentro = abaixo da linha (y > 100) = à direita de quem olha do 1º para o 2º ponto
    return Porta(LINHA, 'direita', 'cam1', grupo_seg=3, grupo_dist_px=150)


def t1():
    p = porta()
    ev = p.atualizar(1, (100, 50), False, 0) + p.atualizar(1, (100, 150), False, 1)
    assert [e['tipo'] for e in ev] == ['ENTRADA'], ev
    ev = p.atualizar(1, (100, 50), False, 5)
    assert [e['tipo'] for e in ev] == ['SAIDA'], ev


def t2():
    p = porta()
    ev = p.atualizar(7, (100, 50), True, 0) + p.atualizar(7, (100, 150), True, 1)
    assert ev == []


def t3():
    p = porta()
    ev = []
    for i, x in enumerate((60, 100, 140)):
        ev += p.atualizar(i, (x, 50), False, 0)
    for i, x in enumerate((60, 100, 140)):
        ev += p.atualizar(i, (x, 150), False, 0.7 * (i + 1))
    ent = [e for e in ev if e['tipo'] == 'ENTRADA']
    assert len(ent) == 3 and len({e['grupoId'] for e in ent}) == 1, ent


def contato(seg, dist_px, px_por_metro=100):
    a = Atendimentos('cam2', px_por_metro, dist_m=1.5, tempo_seg=20)
    ev = []
    for s in range(seg + 1):
        ev += a.atualizar([(1, (0, 0), False), (9, (dist_px, 0), True)], s)
    ev += a.atualizar([(1, (0, 0), False), (9, (900, 0), True)], seg + 5)
    return a, ev


def t4():
    _, ev = contato(15, 100)
    assert ev == [], ev


def t5():
    a, ev = contato(25, 100)  # 1 metro
    assert len(ev) == 1 and ev[0]['duracaoSeg'] == 25, ev
    ev2 = []
    for s in range(40, 70):
        ev2 += a.atualizar([(1, (0, 0), False), (9, (100, 0), True)], s)
    ev2 += a.atualizar([(1, (0, 0), False), (9, (900, 0), True)], 80)
    assert ev2 == [], ev2


def t10():
    z = Zona('z1', 'cam2', limite=0.2, fora_min=30)
    ev = []
    for m in range(0, 11):
        ev += z.checar(m * 60, 0.5, False)
    ev += z.checar(11 * 60, 0.05, False)
    assert [e['tipo'] for e in ev] == ['MUDOU', 'VOLTOU'], ev
    z = Zona('z1', 'cam2', limite=0.2, fora_min=30)
    ev = []
    for m in range(0, 36):
        ev += z.checar(m * 60, 0.5, False)
    assert [e['tipo'] for e in ev] == ['MUDOU', 'FORA_DA_REGUA'], ev


def t11():
    z = Zona('z1', 'cam2', limite=0.2)
    assert z.checar(0, 0.9, True) == []
    assert z.mudou_em is None


def tf():
    faixa = aprender_fardamento([(10, 200, 180), (12, 210, 170), (11, 190, 190)])
    assert eh_vendedor((11, 200, 180), faixa)
    assert not eh_vendedor((100, 40, 60), faixa)


def tp():
    assert pct(25, 40) == 62.5 and pct(8, 40) == 20.0 and pct(7, 25) == 28.0 and pct(1, 0) is None


t('9.1 entrada e saída', t1)
t('9.2 vendedor de fardamento não conta', t2)
t('9.3 3 pessoas lado a lado em 2 s = 3 entradas e 1 grupo', t3)
t('9.4 contato de 15 s não conta', t4)
t('9.5 contato de 25 s a 1 m = 1 atendimento; 2º contato da mesma pessoa continua 1', t5)
t('9.10 zona: 10 min e volta = MUDOU+VOLTOU; 35 min = FORA_DA_REGUA', t10)
t('9.11 pessoa dentro da zona: não compara', t11)
t('fardamento: faixa de cor aprendida', tf)
t('percentual 1 casa, meio para cima', tp)
print(f'\n{n} testes ok')
