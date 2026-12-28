"""Seção 21 — Contador da loja: lê as câmeras Tapo pela rede da loja (RTSP, stream2), conta e manda SÓ números
e eventos para o TenisCash. O vídeo não sai da loja. Nenhuma imagem de pessoa sai da loja: a única imagem enviada
é a foto de uma zona de produto, tirada quando não há ninguém dentro dela.

Uso:
  python contador.py              → roda (o instalar.ps1 deixa como serviço que liga com o computador)
  python contador.py calibrar     → desenha linha da porta, metro, fardamento e zonas (abre janela na loja)
  python contador.py testar       → confere .env, acesso às câmeras e ao TenisCash, e mede o computador

Configuração no arquivo .env ao lado deste arquivo (veja .env.example). A senha da câmera fica só nele.
"""
import json
import os
import sys
import threading
import time
import urllib.request
from pathlib import Path

from logica import Porta, Atendimentos, Zona, aprender_fardamento, eh_vendedor

VERSAO = '1.0.0'
AQUI = Path(__file__).resolve().parent
REF_DIR = AQUI / 'referencias'


# ------------------------------------------------------------------ .env e API
def ler_env():
    env = {}
    f = AQUI / '.env'
    if f.exists():
        for linha in f.read_text(encoding='utf-8').splitlines():
            linha = linha.strip()
            if linha and not linha.startswith('#') and '=' in linha:
                k, v = linha.split('=', 1)
                env[k.strip()] = v.strip()
    for k in ('TENISCASH_URL', 'CONTADOR_TOKEN', 'CAMERA_USUARIO', 'CAMERA_SENHA', 'CAMERAS'):
        if os.environ.get(k):
            env[k] = os.environ[k]
    env.setdefault('TENISCASH_URL', 'https://teniscash.com.br')
    return env


ENV = ler_env()


def api(metodo, caminho, corpo=None, tentativas=3):
    url = ENV['TENISCASH_URL'].rstrip('/') + '/api/contador' + caminho
    dados = json.dumps(corpo).encode() if corpo is not None else None
    for i in range(tentativas):
        try:
            req = urllib.request.Request(url, data=dados, method=metodo, headers={
                'Authorization': 'Bearer ' + ENV.get('CONTADOR_TOKEN', ''), 'Content-Type': 'application/json', 'User-Agent': 'contador-loja/' + VERSAO})
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read().decode() or '{}')
        except urllib.error.HTTPError as e:
            msg = e.read().decode(errors='ignore')[:300]
            if e.code < 500:
                raise RuntimeError(f'TenisCash {e.code}: {msg}')
        except Exception as e:  # rede caiu: tenta de novo
            msg = str(e)
        time.sleep(2 * (i + 1))
    raise RuntimeError('TenisCash fora do alcance: ' + msg)


def cameras_do_env():
    """CAMERAS=cameraId@ip;cameraId@ip  (IP fixo de cada câmera, reservado no roteador)."""
    out = {}
    for par in (ENV.get('CAMERAS') or '').split(';'):
        if '@' in par:
            cid, ip = par.split('@', 1)
            out[cid.strip()] = ip.strip()
    return out


def rtsp(ip):
    from urllib.parse import quote
    return f"rtsp://{quote(ENV.get('CAMERA_USUARIO', ''))}:{quote(ENV.get('CAMERA_SENHA', ''))}@{ip}:554/stream2"


# ------------------------------------------------------------------ fila de envio
class Fila:
    def __init__(self):
        self.ev = []
        self.lock = threading.Lock()

    def por(self, eventos):
        if not eventos:
            return
        with self.lock:
            for e in eventos:
                e = dict(e)
                e['ts'] = iso(e['ts'])
                for k in ('inicio', 'fim'):
                    if k in e:
                        e[k] = iso(e[k])
                self.ev.append(e)

    def enviar(self):
        with self.lock:
            lote, self.ev = self.ev[:500], self.ev[500:]
        if not lote:
            return
        try:
            api('POST', '/eventos', {'eventos': lote})
        except Exception as e:
            print('[envio] falhou, guarda para depois:', e, flush=True)
            with self.lock:
                self.ev = lote + self.ev
                if len(self.ev) > 50000:  # sem internet por muito tempo: guarda os mais novos
                    self.ev = self.ev[-50000:]


def iso(ts):
    return time.strftime('%Y-%m-%dT%H:%M:%S', time.gmtime(ts)) + f'.{int((ts % 1) * 1000):03d}Z'


FILA = Fila()


# ------------------------------------------------------------------ visão
def carregar_modelo():
    from ultralytics import YOLO
    return YOLO(str(AQUI / 'yolov8n.pt') if (AQUI / 'yolov8n.pt').exists() else 'yolov8n.pt')


def tronco_hsv(frame, caixa, faixa=None):
    """cor mediana do tronco (faixa do meio da caixa da pessoa) e a fração dos pixels dentro da faixa do fardamento."""
    import cv2
    import numpy as np
    x1, y1, x2, y2 = [int(v) for v in caixa]
    h = y2 - y1
    w = x2 - x1
    recorte = frame[max(0, y1 + int(h * 0.22)):max(0, y1 + int(h * 0.5)), max(0, x1 + int(w * 0.25)):max(0, x2 - int(w * 0.25))]
    if recorte.size == 0:
        return None, None
    hsv = cv2.cvtColor(recorte, cv2.COLOR_BGR2HSV).reshape(-1, 3)
    med = tuple(int(v) for v in np.median(hsv, axis=0))
    fr = None
    if faixa:
        ok = ((hsv[:, 0] >= faixa['h'][0]) & (hsv[:, 0] <= faixa['h'][1]) & (hsv[:, 1] >= faixa['s'][0]) & (hsv[:, 1] <= faixa['s'][1])
              & (hsv[:, 2] >= faixa['v'][0]) & (hsv[:, 2] <= faixa['v'][1]))
        fr = float(ok.mean())
    return med, fr


def pes(caixa):
    x1, y1, x2, y2 = caixa
    return ((x1 + x2) / 2.0, float(y2))


def diferenca_zona(frame, poligono, referencia):
    """0..1: quanto a zona mudou em relação à foto de referência (cinza, borrado, só dentro do polígono)."""
    import cv2
    import numpy as np
    mask = np.zeros(frame.shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [np.array(poligono, dtype=np.int32)], 255)
    a = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (7, 7), 0)
    b = cv2.GaussianBlur(cv2.cvtColor(referencia, cv2.COLOR_BGR2GRAY), (7, 7), 0)
    if a.shape != b.shape:
        b = cv2.resize(b, (a.shape[1], a.shape[0]))
    d = cv2.absdiff(a, b)
    dentro = d[mask > 0]
    if dentro.size == 0:
        return None
    return float((dentro > 30).mean())


def foto_zona(frame, poligono):
    """recorte da zona (só a área do produto) em JPEG base64, pequeno."""
    import base64
    import cv2
    import numpy as np
    xs = [p[0] for p in poligono]
    ys = [p[1] for p in poligono]
    x1, x2, y1, y2 = max(0, int(min(xs))), int(max(xs)), max(0, int(min(ys))), int(max(ys))
    rec = frame[y1:y2, x1:x2].copy()
    mask = np.zeros(rec.shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [np.array([(p[0] - x1, p[1] - y1) for p in poligono], dtype=np.int32)], 255)
    rec[mask == 0] = 0
    ok, buf = cv2.imencode('.jpg', rec, [cv2.IMWRITE_JPEG_QUALITY, 80])
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.tobytes()).decode() if ok else None


def dentro_poligono(ponto, poligono):
    import cv2
    import numpy as np
    return cv2.pointPolygonTest(np.array(poligono, dtype=np.int32), (float(ponto[0]), float(ponto[1])), False) >= 0


# ------------------------------------------------------------------ uma câmera
class Camera(threading.Thread):
    def __init__(self, cam, ip, cfg, zonas, modelo_lock):
        super().__init__(daemon=True)
        self.cam = cam
        self.ip = ip
        self.cfg = cfg
        self.zonas_cfg = zonas
        self.modelo_lock = modelo_lock
        self.fps = cfg['fpsPorta'] if cam['papel'] == 'PORTA' else cfg['fpsSalao']
        self.fps_real = 0.0
        self.faixa = (cam.get('fardamento') or {}).get('faixa')
        lp = cam.get('linhaPorta')
        self.porta = Porta([tuple(p) for p in lp['pontos']], lp['dentro'], cam['id'], cfg['grupoSeg']) if (cam['papel'] == 'PORTA' and lp) else None
        esc = cam.get('escalaMetro')
        self.atend = Atendimentos(cam['id'], esc, cfg['distanciaAtendimentoM'], cfg['tempoAtendimentoSeg']) if (cam['papel'] == 'SALAO' and esc) else None
        self.zonas = [(z, Zona(z['id'], cam['id'], z.get('limiteDiferenca') or 0.15, cfg['zonaForaMin'])) for z in zonas if z.get('poligono')]
        self.ultima_zona = 0
        self.vivos = set()

    def run(self):
        import cv2
        modelo = carregar_modelo()
        while True:
            cap = cv2.VideoCapture(rtsp(self.ip), cv2.CAP_FFMPEG)
            if not cap.isOpened():
                print(f"[{self.cam['nome']}] sem imagem; tento de novo em 20 s", flush=True)
                time.sleep(20)
                continue
            intervalo = 1.0 / max(1, self.fps)
            prox = 0
            quadros, t0 = 0, time.time()
            while True:
                ok, frame = cap.read()  # lê sempre para não acumular atraso no buffer
                if not ok:
                    break
                agora = time.time()
                if agora < prox:
                    continue
                prox = agora + intervalo
                self.processar(modelo, frame, agora)
                quadros += 1
                if agora - t0 >= 10:
                    self.fps_real = quadros / (agora - t0)
                    quadros, t0 = 0, agora
            cap.release()
            time.sleep(5)

    def processar(self, modelo, frame, ts):
        r = modelo.track(frame, persist=True, classes=[0], tracker='bytetrack.yaml', verbose=False, conf=0.35)[0]
        pessoas = []
        if r.boxes is not None and r.boxes.id is not None:
            for caixa, tid in zip(r.boxes.xyxy.tolist(), r.boxes.id.int().tolist()):
                med, fr = tronco_hsv(frame, caixa, self.faixa)
                pessoas.append((tid, pes(caixa), eh_vendedor(med, self.faixa, fr), caixa))
        ids = {p[0] for p in pessoas}
        if self.porta:
            for (tid, pe, vend, _) in pessoas:
                FILA.por(self.porta.atualizar(tid, pe, vend, ts))
        if self.atend:
            FILA.por(self.atend.atualizar([(t, p, v) for (t, p, v, _) in pessoas], ts))
            for tid in self.vivos - ids:
                FILA.por(self.atend.sumiu(tid))
        self.vivos = ids
        if self.zonas and ts - self.ultima_zona >= 60:
            self.ultima_zona = ts
            self.checar_zonas(frame, pessoas, ts)

    def checar_zonas(self, frame, pessoas, ts):
        import cv2
        for (z, estado) in self.zonas:
            pol = z['poligono']
            tem_pessoa = any(dentro_poligono(p, pol) or dentro_poligono(((c[0] + c[2]) / 2, (c[1] + c[3]) / 2), pol) for (_, p, _, c) in pessoas)
            ref_arq = REF_DIR / f"{z['id']}.jpg"
            if not ref_arq.exists():
                if tem_pessoa:
                    continue
                REF_DIR.mkdir(exist_ok=True)
                cv2.imwrite(str(ref_arq), frame)
                foto = foto_zona(frame, pol)
                if foto:
                    FILA.por([{'tipo': 'REFERENCIA', 'ts': ts, 'cameraId': self.cam['id'], 'zonaId': z['id'], 'foto': foto}])
                continue
            ref = cv2.imread(str(ref_arq))
            dif = None if tem_pessoa else diferenca_zona(frame, pol, ref)
            evs = estado.checar(ts, dif, tem_pessoa)
            for e in evs:
                f = foto_zona(frame, pol)
                if f:
                    e['foto'] = f
            FILA.por(evs)


# ------------------------------------------------------------------ serviço
def medir_cpu(cams, segundos=3 * 3600):
    """nas primeiras horas: mede o processador e informa; se não aguenta, a tela mostra 'computador não aguenta'."""
    try:
        import psutil
    except ImportError:
        return
    inicio = time.time()
    while time.time() - inicio < segundos:
        time.sleep(300)
        cpu = psutil.cpu_percent(interval=5)
        porta = [c.fps_real for c in cams if c.cam['papel'] == 'PORTA']
        salao = [c.fps_real for c in cams if c.cam['papel'] == 'SALAO']
        fp = round(min(porta), 1) if porta else None
        fs = round(min(salao), 1) if salao else None
        aguenta = cpu < 90 and all(c.fps_real >= 0.8 * c.fps for c in cams if c.fps_real)
        FILA.por([{'tipo': 'CPU', 'ts': time.time(), 'cpuPct': round(cpu, 1), 'fpsPorta': fp, 'fpsSalao': fs, 'aguenta': aguenta}])


def rodar():
    if not ENV.get('CONTADOR_TOKEN'):
        sys.exit('Falta CONTADOR_TOKEN no .env (gere em teniscash.com.br/gestao/fluxo → Câmeras).')
    conf = api('GET', '/config')
    cfg, ips = conf['config'], cameras_do_env()
    lock = threading.Lock()
    cams = []
    for cam in conf['cameras']:
        if cam['id'] not in ips:
            print(f"[{cam['nome']}] sem IP no .env (CAMERAS=...), fica parada", flush=True)
            continue
        c = Camera(cam, ips[cam['id']], cfg, [z for z in conf['zonas'] if z['cameraId'] == cam['id']], lock)
        c.start()
        cams.append(c)
    threading.Thread(target=medir_cpu, args=(cams,), daemon=True).start()
    ultimo_sinal = 0
    while True:
        if time.time() - ultimo_sinal >= 300:  # sinal de vida a cada 5 minutos
            ultimo_sinal = time.time()
            FILA.por([{'tipo': 'SINAL', 'ts': time.time(), 'versao': VERSAO}])
        FILA.enviar()
        time.sleep(30)


# ------------------------------------------------------------------ calibrar (na loja, com tela)
def calibrar():
    import cv2
    print('Calibração. A imagem fica só neste computador; ao TenisCash vão só os desenhos e a cor do fardamento.')
    conf = api('GET', '/config')
    ips = cameras_do_env()
    cams = {c['id']: c for c in conf['cameras']}
    for cid, ip in ips.items():
        print(f'  {cid} @ {ip}' + (f" — {cams[cid]['nome']} ({cams[cid]['papel']})" if cid in cams else ' — NOVA'))
    cid = input('Câmera (id do .env; para câmera nova digite um nome curto, ex.: porta): ').strip()
    ip = ips.get(cid) or input('IP da câmera: ').strip()
    cap = cv2.VideoCapture(rtsp(ip), cv2.CAP_FFMPEG)
    ok, frame = cap.read()
    cap.release()
    if not ok:
        sys.exit('Não consegui a imagem desta câmera. Confira IP, usuário e senha da conta da câmera no .env.')
    cam = dict(cams.get(cid) or {'nome': cid, 'papel': 'PORTA' if 'porta' in cid.lower() else 'SALAO'})
    if cid in cams:
        cam['id'] = cid
    pontos = []

    def clique(ev, x, y, *_):
        if ev == cv2.EVENT_LBUTTONDOWN:
            pontos.append((x, y))

    cv2.namedWindow('calibrar')
    cv2.setMouseCallback('calibrar', clique)

    def coletar(msg, n=None):
        pontos.clear()
        print(msg + (' (Enter quando terminar)' if n is None else ''))
        while True:
            img = frame.copy()
            for p in pontos:
                cv2.circle(img, p, 5, (30, 87, 229), -1)
            if len(pontos) > 1:
                cv2.polylines(img, [__import__('numpy').array(pontos)], n is None, (30, 87, 229), 2)
            cv2.imshow('calibrar', img)
            k = cv2.waitKey(30)
            if (n and len(pontos) >= n) or (n is None and k == 13 and len(pontos) >= 3):
                return list(pontos)
            if k == 27:
                return None

    papel = input(f"Papel PORTA ou SALAO [{cam['papel']}]: ").strip().upper() or cam['papel']
    cam['papel'] = papel
    h, w = frame.shape[:2]
    if papel == 'PORTA':
        lp = coletar('Clique 2 pontos: a linha da porta (de um batente ao outro).', 2)
        if lp:
            dentro = input('O lado de DENTRO da loja fica à esquerda ou à direita, olhando do 1º para o 2º ponto? [esquerda/direita]: ').strip().lower()
            cam['linhaPorta'] = {'pontos': lp, 'dentro': 'direita' if dentro.startswith('d') else 'esquerda'}
            margem = min(min(p[0] for p in lp), min(p[1] for p in lp), w - max(p[0] for p in lp), h - max(p[1] for p in lp))
            if margem < 15:
                print('ATENÇÃO: a porta encosta na borda da imagem. Para contar certo, a câmera precisa ver a passagem inteira, de cima.')
    m = coletar('Clique 2 pontos no CHÃO que estejam a 1 metro um do outro.', 2)
    if m:
        cam['metro'] = m
    if input('Marcar o fardamento agora? Clique no tronco de vendedores de fardamento, 10 vezes [s/n]: ').lower().startswith('s'):
        cliques = coletar('Clique 10 vezes no meio do peito de vendedores de fardamento.', 10)
        hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
        amostras = [tuple(int(v) for v in hsv[y, x]) for (x, y) in (cliques or [])]
        faixa = aprender_fardamento(amostras)
        if faixa:
            cam['fardamento'] = {'faixa': faixa, 'amostras': len(amostras)}
    corpo = {'cameras': [cam]}
    r = api('POST', '/calibracao', corpo)
    cam_id = r['cameras'][0]
    zonas = []
    while papel == 'SALAO' and input('Desenhar uma zona de produto? [s/n]: ').lower().startswith('s'):
        nome = input('Nome da zona (ex.: parede de corrida): ').strip()
        pol = coletar('Clique os cantos da zona e aperte Enter.')
        if pol:
            zonas.append({'cameraId': cam_id, 'nome': nome, 'poligono': pol, 'limiteDiferenca': 0.15})
    if zonas:
        api('POST', '/calibracao', {'zonas': zonas})
    cv2.destroyAllWindows()
    linhas = [l for l in (AQUI / '.env').read_text(encoding='utf-8').splitlines()] if (AQUI / '.env').exists() else []
    if cid != cam_id:
        print(f'\nCâmera salva com o id {cam_id}. No .env, troque "{cid}@{ip}" por "{cam_id}@{ip}" na linha CAMERAS.')
    print('Pronto. Reinicie o serviço do contador para valer.')


def testar():
    print('TenisCash:', ENV['TENISCASH_URL'])
    print('Código do contador:', 'ok' if ENV.get('CONTADOR_TOKEN') else 'FALTA')
    print('Usuário da câmera:', 'ok' if ENV.get('CAMERA_USUARIO') else 'FALTA', '| senha:', 'ok' if ENV.get('CAMERA_SENHA') else 'FALTA')
    conf = api('GET', '/config')
    print('Câmeras no TenisCash:', len(conf['cameras']), '| zonas:', len(conf['zonas']))
    import cv2
    for cid, ip in cameras_do_env().items():
        cap = cv2.VideoCapture(rtsp(ip), cv2.CAP_FFMPEG)
        ok, frame = cap.read()
        cap.release()
        print(f'  {cid} @ {ip}:', f'imagem {frame.shape[1]}x{frame.shape[0]}' if ok else 'SEM IMAGEM')


if __name__ == '__main__':
    modo = sys.argv[1] if len(sys.argv) > 1 else 'rodar'
    {'rodar': rodar, 'calibrar': calibrar, 'testar': testar}[modo]()
