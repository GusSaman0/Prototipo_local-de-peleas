# Pinta las texturas de los personajes sobre el UV compartido de la malla base.
# Cada personaje es una función que recibe las regiones del cuerpo (máscaras por texel) y pinta colores planos.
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
    R['eyes'] = head & (z > 0) & (np.abs(y - 0.905) < 0.022) & (ax > 0.008) & (ax < 0.042)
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

def paint(M, fn):
    S = M['S']
    img = np.zeros((S, S, 3), np.uint8)
    R = regions(M)
    def put(mask, col): img[mask & R['m']] = hexc(col)
    fn(R, put)
    return uvmap.dilate(img, R['m'], 8)

if __name__ == '__main__':
    obj, out = sys.argv[1], sys.argv[2]
    ids = sys.argv[3:] or list(C)
    M = uvmap.build(obj, 512)
    os.makedirs(out, exist_ok=True)
    for i in ids:
        Image.fromarray(paint(M, C[i])).save(os.path.join(out, i + '.png'), optimize=True)
        print('textura', i)
