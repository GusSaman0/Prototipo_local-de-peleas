# Pinta las texturas de los personajes sobre el UV compartido de la malla base.
# Cada personaje es una función que recibe las regiones del cuerpo (máscaras por texel) y pinta colores base.
# Después finish() les da acabado más realista: luz suave horneada, ruido de tela/piel en 3D (sin costuras de UV),
# líneas de costura entre colores y más oscuro hacia los pies. Sin ojos pintados (pedido de Pablo).
# Uso: python3 -I tools/paint/paint.py <obj base> <carpeta salida> [id ...]
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
import uvmap

def hexc(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.uint8)

def regions(M):
    P, m = M['P'], M['mask']
    x, y, z = P[..., 0], P[..., 1], P[..., 2]
    ax = np.abs(x)
    edge = np.where(y > 0.62, 0.105, np.where(y > 0.52, 0.112, 0.13))
    arm = m & (y < 0.80) & (y > 0.42) & (ax > edge)
    head = m & (y > 0.835) & ~arm
    R = dict(x=x, y=y, z=z, ax=ax, m=m, N=M['N'])
    R['head'] = head
    R['face'] = head & (z > 0.005) & (y < 0.975) & (ax < 0.058)
    R['eyes'] = np.zeros_like(m)   # sin ojos pintados (antes: franja a la altura de los ojos)
    R['eyeline'] = head & (z > 0) & (np.abs(y - 0.905) < 0.022) & (ax > 0.008) & (ax < 0.042)   # solo para antifaces/máscaras
    R['neck'] = m & (y > 0.795) & (y <= 0.835) & ~arm
    R['arm'] = arm
    R['upperarm'] = arm & (y >= 0.64)
    R['forearm'] = arm & (y < 0.64) & (y >= 0.535)
    R['hand'] = arm & (y < 0.535)
    R['torso'] = m & (y >= 0.50) & (y <= 0.835) & ~arm & ~head
    R['chest'] = R['torso'] & (y > 0.62)
    R['belt'] = R['torso'] & (y < 0.545)
    R['legs'] = m & (y < 0.50) & ~arm
    R['thigh'] = R['legs'] & (y >= 0.27)
    R['boots'] = R['legs'] & (y < 0.25)
    R['front'] = m & (z > 0.0)
    R['back'] = m & (z <= 0.0)
    return R

def tri_logo(R, cx, cy, w, h):  # triángulo/rombo en el pecho, vista de frente
    return (np.abs(R['x'] - cx) / w + np.abs(R['y'] - cy) / h) < 1

def crescent(R, cx, cy, r, off):
    d1 = np.hypot(R['x'] - cx, R['y'] - cy); d2 = np.hypot(R['x'] - cx - off, R['y'] - cy)
    return (d1 < r) & (d2 > r * 0.85)

def bolt(R, cx, cy, s):  # zigzag de rayo
    x, y = (R['x'] - cx) / s, (R['y'] - cy) / s
    zig = 0.35 * np.sign(np.sin(y * 7.0)) * np.minimum(1, np.abs(np.sin(y * 7.0)) * 3)
    return (np.abs(x - zig * 0.4 - y * 0.25) < 0.18) & (np.abs(y) < 1)

C = {}
def char(f): C[f.__name__.replace('_', '-')] = f; return f

@char
def duende_verde(R, put):
    put(R['m'], '#4f8a2a')                                    # piel/traje verde
    put(R['torso'] | R['upperarm'] & (R['y'] > 0.72), '#5b2a86')  # túnica morada
    put(R['hand'] | R['forearm'] & (R['y'] < 0.58), '#5b2a86')   # guantes
    put(R['boots'], '#5b2a86')
    put(R['belt'], '#2e1446')
    put(R['head'] & ((R['y'] > 0.955) | R['back'] & (R['y'] > 0.87)), '#5b2a86')  # gorro
    put(R['eyes'], '#ffd23f')
    put(R['face'] & (np.abs(R['y'] - 0.862) < 0.008) & (R['ax'] < 0.03), '#2b0f12')  # sonrisa
    put(R['torso'] & R['front'] & (np.abs(R['y'] - 0.70) < 0.012), '#3d1a5c')

@char
def red_skull(R, put):
    put(R['m'], '#4b5320')                                    # uniforme verde olivo
    put(R['head'], '#c0201b')                                 # calavera roja
    put(R['eyes'], '#1a0505')
    put(R['face'] & (np.abs(R['y'] - 0.875) < 0.01) & (R['ax'] < 0.012), '#3a0b0a')  # nariz
    put(R['face'] & (np.abs(R['y'] - 0.853) < 0.006) & (R['ax'] < 0.032), '#f1e3c8')  # dientes
    put(R['hand'] | R['boots'] | R['belt'], '#141414')
    put(R['torso'] & R['front'] & (R['ax'] < 0.008), '#2f3414')   # botonadura
    put(R['upperarm'] & (np.abs(R['y'] - 0.72) < 0.02) & (R['x'] > 0), '#b3001b')  # brazalete

@char
def black_panther(R, put):
    put(R['m'], '#1b1b22')
    sil = '#b9bfd0'
    put(R['torso'] & R['front'] & (np.abs(R['y'] - (0.79 - 0.6 * R['ax'])) < 0.008), sil)  # collar
    put(R['torso'] & R['front'] & (np.abs(R['x']) < 0.004) & (R['y'] > 0.56), sil)
    put(R['legs'] & (np.abs((R['y'] * 40) % 2 - 1) < 0.12) & R['front'], '#3a3a48')
    put(R['eyes'], '#e8f0ff')
    put(R['head'] & (np.abs(R['ax'] - 0.02) < 0.004) & (R['y'] > 0.93), sil)

@char
def electro(R, put):
    put(R['m'], '#2f7a3a')                                    # traje verde clásico
    put(R['hand'] | R['forearm'] & (R['y'] < 0.57) | R['boots'] & (R['y'] < 0.2), '#ffd400')
    put(R['torso'] & R['front'] & bolt(R, 0.0, 0.68, 0.12), '#ffd400')
    put(R['legs'] & (np.abs(R['ax'] - 0.06) < 0.01) & (R['y'] > 0.25), '#ffd400')
    put(R['face'], '#ffd400')                                 # máscara de estrella
    put(R['head'] & ~R['face'] & (R['y'] < 0.96), '#f1c27d')
    put(R['face'] & (R['y'] < 0.875), '#f1c27d')
    put(R['eyes'], '#ffffff')
    put(R['belt'], '#e0b000')

@char
def rogue(R, put):
    put(R['m'], '#2e8b57')                                    # traje verde
    put(R['chest'] | R['upperarm'] | R['legs'] & R['front'] & (R['y'] > 0.30) & (R['ax'] < 0.05), '#f2d22e')  # amarillo
    put(R['torso'] & (R['y'] > 0.6) & (R['ax'] > 0.07) | R['upperarm'] & R['back'], '#7a4a24')  # chamarra café
    put(R['hand'] | R['forearm'] & (R['y'] < 0.56), '#f2d22e')
    put(R['boots'], '#2e8b57'); put(R['belt'], '#3b2412')
    put(R['head'], '#6b3a1e')                                 # cabello castaño
    put(R['head'] & (R['ax'] < 0.022) & (R['y'] > 0.94) & R['front'], '#f4f4f4')  # mechón blanco
    put(R['face'] & (R['y'] < 0.94), '#e8b48a')
    put(R['eyes'] & (R['ax'] < 0.035), '#2f6d3a')
    put(R['neck'], '#e8b48a')

@char
def nightcrawler(R, put):
    put(R['m'], '#1c1c2a')                                    # traje negro
    put(R['torso'] & (R['ax'] > 0.045) & R['front'], '#a3121c')  # paneles rojos
    put(R['legs'] & (R['ax'] > 0.07), '#a3121c')
    put(R['hand'] | R['face'] | R['neck'], '#22337a')         # piel azul
    put(R['head'] & ~R['face'], '#0e1030')                    # cabello azul oscuro
    put(R['eyes'], '#ffe14d')
    put(R['face'] & (np.abs(R['y'] - 0.855) < 0.005) & (R['ax'] < 0.02), '#f4f4f4')  # colmillos
    put(R['boots'], '#22337a')

@char
def moon_knight(R, put):
    put(R['m'], '#141418')                                    # traje negro (cómic)
    put(R['head'] & ~(R['face'] & (R['y'] < 0.95)), '#f2f2ee')    # capucha blanca
    put(R['eyes'], '#ffffff')
    put(R['forearm'] | R['hand'] & (R['y'] > 0.5), '#f2f2ee')    # brazaletes
    put(R['torso'] & R['front'] & crescent(R, 0.0, 0.69, 0.06, 0.035), '#f2f2ee')  # media luna
    put(R['belt'], '#d9d9d4')
    put(R['upperarm'] & (R['y'] > 0.76) | R['torso'] & R['back'] & (R['y'] > 0.6), '#f2f2ee')  # capa sobre hombros

@char
def mr_knight(R, put):
    put(R['m'], '#f2f2ee')                                    # traje blanco
    put(R['torso'] & R['front'] & (R['ax'] < 0.035) & (R['y'] > 0.58), '#d8d8d2')  # chaleco
    put(R['torso'] & R['front'] & (R['ax'] < 0.007) & (R['y'] > 0.64), '#1d1d24')  # corbata
    put(R['hand'], '#1d1d24')                                 # guantes negros
    put(R['boots'] & (R['y'] < 0.04), '#e4e4de')
    put(R['legs'] & (np.abs(R['ax'] - 0.06) < 0.004), '#cfcfc8')
    put(R['eyes'], '#8fe9ff')                                 # ojos brillantes
    put(R['head'] & R['front'] & crescent(R, 0.0, 0.955, 0.016, 0.009), '#b8b8b2')  # luna en la frente

@char
def ghost_rider(R, put):
    put(R['m'], '#16161a')                                    # cuero negro
    put(R['torso'] & R['front'] & (R['ax'] < 0.006) & (R['y'] > 0.55), '#9aa0a8')  # cierre
    put(R['upperarm'] & (np.abs((R['y'] * 60) % 2 - 1) < 0.2), '#9aa0a8')     # estoperoles
    put(R['torso'] & (R['ax'] > 0.07) & (R['y'] > 0.7), '#2a2a30')
    put(R['head'], '#efe8d6')                                 # calavera
    put(R['eyes'], '#ff6a00')
    put(R['face'] & (np.abs(R['y'] - 0.858) < 0.008) & (R['ax'] < 0.03), '#3a2a20')
    put(R['head'] & (R['y'] > 0.95), '#ff8c1a')               # flamas
    put(R['head'] & (R['y'] > 0.975), '#ffd23f')
    put(R['belt'], '#6d4a2b')

@char
def tormenta(R, put):
    put(R['m'], '#141418')                                    # traje negro
    gold = '#d9a520'
    put(R['torso'] & R['front'] & (np.abs(R['y'] - (0.80 - 1.2 * R['ax'])) < 0.012), gold)  # escote en V
    put(R['belt'] | R['forearm'] & (R['y'] < 0.58) & (R['y'] > 0.55), gold)
    put(R['hand'] | R['face'] | R['neck'], '#6b4226')        # piel
    put(R['head'] & ~R['face'], '#f4f4f4')                   # cabello blanco
    put(R['head'] & R['front'] & (R['y'] > 0.945) & (R['ax'] < 0.04), '#f4f4f4')
    put(R['eyes'], '#ffffff')
    put(R['boots'], '#1f1f26')

@char
def wolverine(R, put):
    put(R['m'], '#f2c230')                                    # traje amarillo
    blue = '#1f4e9c'
    put(R['torso'] & (R['ax'] > 0.068) & (R['y'] > 0.56) | R['upperarm'] & (R['y'] > 0.74) | R['legs'] & (R['ax'] > 0.1) & (R['y'] > 0.25), blue)
    put(R['hand'] | R['forearm'] & (R['y'] < 0.57) | R['boots'], blue)
    put(R['belt'], '#c1121f')
    put(R['head'], '#f2c230')
    put(R['head'] & (R['ax'] > 0.03) & (R['y'] > 0.89) | R['head'] & R['back'] & (R['y'] > 0.9), '#141414')  # aletas negras
    put(R['eyes'], '#ffffff')
    put(R['face'] & (R['y'] < 0.875), '#e0a878')             # barbilla
    put(R['face'] & (R['y'] < 0.875) & (R['ax'] > 0.035), '#3b2a1a')  # patillas

@char
def hulk(R, put):
    put(R['m'], '#4c9a2a')                                    # piel verde
    put.mat(R['m'] & ~R['legs'], 'skin')
    put(R['legs'] & (R['y'] > 0.2), '#5b2a86')               # pantalón morado roto
    put(R['legs'] & (R['y'] > 0.2) & (R['y'] < 0.26) & (np.abs((R['x'] * 90) % 2 - 1) < 0.5), '#4c9a2a')
    put(R['belt'] & (R['y'] < 0.52), '#5b2a86')
    put(R['head'] & ((R['y'] > 0.95) | R['back'] & (R['y'] > 0.88)), '#141414')  # cabello
    put(R['eyes'], '#d8f3dc')
    put(R['face'] & (np.abs(R['y'] - 0.86) < 0.006) & (R['ax'] < 0.028), '#1b4332')
    put(R['torso'] & R['front'] & (np.abs(R['x']) < 0.004) & (R['y'] > 0.58) & (R['y'] < 0.78), '#3a7d1f')  # pecho
    put(R['torso'] & R['front'] & (np.abs(R['y'] - 0.71) < 0.004) & (R['ax'] < 0.06), '#3a7d1f')

@char
def abominacion(R, put):
    put(R['m'], '#6b7f3a')                                    # piel escamosa
    put.mat(R['m'], 'skin')
    sc = (np.abs((R['x'] * 70 + R['y'] * 40) % 2 - 1) < 0.25) & (np.abs((R['x'] * 70 - R['y'] * 40) % 2 - 1) < 0.25)
    put(sc, '#4f5f28')
    put(R['torso'] & R['back'] & (R['ax'] < 0.02), '#c9b458')  # espina
    put(R['legs'] & (R['y'] > 0.3) | R['belt'], '#2b2d42')   # short oscuro
    put(R['eyes'], '#ffd23f')
    put(R['face'] & (np.abs(R['y'] - 0.86) < 0.008) & (R['ax'] < 0.035), '#1a1a1a')
    put(R['head'] & (R['ax'] > 0.045) & (np.abs(R['y'] - 0.9) < 0.02), '#8a9a52')  # orejas
    put(R['hand'] & (R['y'] < 0.48), '#d8d2b0')             # garras

@char
def gambito(R, put):
    put(R['m'], '#1d2b53')                                    # traje azul oscuro
    put(R['chest'] | R['torso'] & (R['y'] > 0.56) & R['front'], '#b5179e')  # peto magenta
    put(R['upperarm'] & (R['y'] > 0.74), '#b5179e')
    put(R['hand'] | R['forearm'] & (R['y'] < 0.56), '#141414')
    put(R['boots'], '#3b2a1a'); put(R['belt'], '#3b2a1a')
    put(R['head'], '#141414')                                 # capucha negra
    put(R['face'] & (R['y'] < 0.935), '#e0a878')
    put(R['head'] & (R['y'] > 0.955) & R['front'] & (R['ax'] < 0.03), '#5a3a1e')  # cabello
    put(R['eyes'] & (R['ax'] < 0.036), '#141414')
    put(R['eyes'] & (R['ax'] < 0.03) & (R['ax'] > 0.015), '#e5383b')  # ojos rojos

# Ruido de valor 3D (continuo sobre la malla aunque el UV tenga cortes).
def vnoise(P, freq, seed=0):
    q = P * freq + seed * 17.13
    i = np.floor(q).astype(np.int64); f = q - i
    f = f * f * (3 - 2 * f)
    def h(dx, dy, dz):
        n = (i[..., 0] + dx) * 73856093 ^ (i[..., 1] + dy) * 19349663 ^ (i[..., 2] + dz) * 83492791 ^ seed * 2654435761
        n = (n ^ (n >> 13)) * 1274126177
        return ((n ^ (n >> 16)) & 0xffff) / 65535.0
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[..., 0] if dx else 1 - f[..., 0]) * (f[..., 1] if dy else 1 - f[..., 1]) * (f[..., 2] if dz else 1 - f[..., 2])
                out = out + w * h(dx, dy, dz)
    return out

def fbm(P, freq, oct=4, seed=0):
    t, a, norm = 0, 1.0, 0
    for o in range(oct):
        t = t + a * vnoise(P, freq * 2 ** o, seed + o); norm += a; a *= 0.5
    return t / norm

def finish(img, R, mats):
    f = img.astype(np.float32)
    P = np.stack([R['x'], R['y'], R['z']], -1); N = R['N']; m = R['m']
    # 1) luz suave desde arriba-frente + oclusión hacia abajo (pies más oscuros)
    L = np.array([0.25, 0.75, 0.6]); L /= np.linalg.norm(L)
    nl = np.clip((N * L).sum(-1), -1, 1)
    shade = 0.82 + 0.22 * np.clip(nl, 0, 1) - 0.06 * np.clip(-nl, 0, 1)
    shade *= 0.9 + 0.1 * np.clip(R['y'] / 0.6, 0, 1)
    # 2) ruido de material por región (tela fina por defecto)
    tex = 1 + 0.05 * (fbm(P, 60, 3, 1) - 0.5) + 0.03 * (vnoise(P, 260, 7) - 0.5)
    for mask, kind in mats:
        if kind == 'skin': tex = np.where(mask, 1 + 0.07 * (fbm(P, 35, 4, 3) - 0.5), tex)
        elif kind == 'metal':
            br = 1 + 0.10 * (vnoise(P * [1, 9, 1], 30, 5) - 0.5) + 0.12 * np.clip(nl, 0, 1) ** 8
            tex = np.where(mask, br, tex)
        elif kind == 'rock':
            n = fbm(P, 28, 4, 9)
            tex = np.where(mask, 0.88 + 0.3 * n, tex)
        elif kind == 'leather': tex = np.where(mask, 1 + 0.09 * (fbm(P, 90, 3, 11) - 0.5), tex)
    f *= (shade * tex)[..., None]
    # 3) costuras: oscurece donde cambia el color base entre texeles vecinos de la misma isla
    base = img.astype(np.int32)
    edge = np.zeros(m.shape, bool)
    for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
        nb = np.roll(base, (dy, dx), (0, 1)); nm = np.roll(m, (dy, dx), (0, 1))
        edge |= m & nm & (np.abs(base - nb).sum(-1) > 60)
    f[edge] *= 0.72
    return np.clip(f, 0, 255).astype(np.uint8)

@char
def coloso(R, put):
    steel = R['head'] | R['neck'] | R['arm']
    put(R['m'], '#a61e22')                                    # traje rojo
    put(R['chest'] & (R['y'] > 0.74) | R['torso'] & (R['ax'] > 0.085) & (R['y'] > 0.6), '#e9b72f')   # hombros/costados amarillos
    put(R['belt'] | R['legs'] & (R['y'] > 0.44), '#1b1b1f')   # cinturón y short negros
    put(R['boots'], '#1b1b1f')
    put(steel, '#9ea9b5')                                     # piel de acero
    seg = steel & (np.abs((R['y'] * 55) % 1 - 0.5) < 0.05)     # placas horizontales
    put(seg, '#6f7a86')
    put(R['head'] & ((R['y'] > 0.96) | R['back'] & (R['y'] > 0.9)), '#2a2422')   # cabello oscuro
    put.mat(steel, 'metal')
    put.mat(R['torso'] | R['legs'], 'leather')

@char
def la_mole(R, put):
    put(R['m'], '#c8682a')                                    # roca naranja
    P = np.stack([R['x'], R['y'], R['z']], -1)
    crack = np.abs(fbm(P, 22, 3, 21) - 0.5) < 0.018           # grietas entre rocas
    put(crack, '#5a2a10')
    put(R['legs'] & (R['y'] > 0.36) | R['belt'], '#1f4e9c')   # short azul
    put(R['belt'] & (R['y'] < 0.515), '#13325f')
    put.mat(~(R['legs'] & (R['y'] > 0.36) | R['belt']), 'rock')

@char
def deadpool(R, put):
    put(R['m'], '#a4161a')                                    # traje rojo
    blk = '#141414'
    put(R['torso'] & (R['ax'] > 0.075) & (R['y'] < 0.79), blk)   # costados negros
    put(R['upperarm'] & (R['z'] < -0.01) | R['forearm'] & (R['z'] < -0.012), blk)
    put(R['legs'] & (R['ax'] > 0.105) & (R['y'] > 0.27), blk)
    put(R['head'] & R['front'] & (np.abs(R['y'] - 0.905) < 0.03) & (R['ax'] > 0.006) & (R['ax'] < 0.05), blk)   # antifaz (sin ojos)
    put(R['belt'], '#3a3a3a')
    put(R['belt'] & R['front'] & (np.hypot(R['x'], R['y'] - 0.525) < 0.018), '#d4a017')   # hebilla
    put(R['boots'], '#1a1a1a')
    put(R['hand'], '#141414')
    put.mat(R['m'], 'leather')

def paint(M, fn):
    S = M['S']
    img = np.zeros((S, S, 3), np.uint8)
    R = regions(M)
    R['N'] = M['N']
    mats = []
    def put(mask, col): img[mask & R['m']] = hexc(col)
    put.mat = lambda mask, kind: mats.append((mask & R['m'], kind))   # put.mat(R['head'], 'skin')
    fn(R, put)
    img = finish(img, R, mats)
    return uvmap.dilate(img, R['m'], 8)

if __name__ == '__main__':
    obj, out = sys.argv[1], sys.argv[2]
    ids = sys.argv[3:] or list(C)
    M = uvmap.build(obj, 512)
    os.makedirs(out, exist_ok=True)
    for i in ids:
        Image.fromarray(paint(M, C[i])).save(os.path.join(out, i + '.png'), optimize=True)
        print('textura', i)
