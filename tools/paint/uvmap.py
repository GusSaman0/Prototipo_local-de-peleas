# Mapa texel -> punto 3D de la malla base (todas las mallas comparten el mismo UV).
# Devuelve arreglos (S x S): mask, P (x,y,z normalizados: y 0=pies 1=cabeza, x lateral, z frente +), N normal, F cara.
import numpy as np

def load_obj(path):
    V, T, F = [], [], []
    for l in open(path, encoding='utf-8', errors='ignore'):
        p = l.split()
        if not p: continue
        if p[0] == 'v': V.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt': T.append([float(x) for x in p[1:3]])
        elif p[0] == 'f':
            idx = [q.split('/') for q in p[1:]]
            for k in range(1, len(idx) - 1):
                tri = [idx[0], idx[k], idx[k + 1]]
                F.append([(int(a[0]) - 1, int(a[1]) - 1) for a in tri])
    return np.array(V), np.array(T), F

def build(path, S=512, front_sign=1.0):
    V, T, F = load_obj(path)
    ymin, ymax = V[:, 1].min(), V[:, 1].max()
    H = ymax - ymin
    body = V[(V[:, 1] - ymin) / H > 0.45]
    cx, cz = body[:, 0].mean(), body[:, 2].mean()
    Vn = np.stack([(V[:, 0] - cx) / H, (V[:, 1] - ymin) / H, front_sign * (V[:, 2] - cz) / H], 1)
    mask = np.zeros((S, S), bool)
    P = np.zeros((S, S, 3)); N = np.zeros((S, S, 3)); FI = -np.ones((S, S), int)
    for fi, tri in enumerate(F):
        vs = Vn[[t[0] for t in tri]]
        uv = T[[t[1] for t in tri]] * [S, S]
        uv[:, 1] = S - uv[:, 1]  # v hacia abajo en la imagen
        n = np.cross(vs[1] - vs[0], vs[2] - vs[0]); n /= (np.linalg.norm(n) + 1e-12)
        x0, y0 = np.floor(uv.min(0)).astype(int); x1, y1 = np.ceil(uv.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S - 1), min(y1, S - 1)
        if x1 < x0 or y1 < y0: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        a, b, c = uv
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9: continue
        l1 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        l2 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        l3 = 1 - l1 - l2
        e = -0.02  # un poco de margen para cubrir bordes
        inside = (l1 >= e) & (l2 >= e) & (l3 >= e)
        if not inside.any(): continue
        p = l1[..., None] * vs[0] + l2[..., None] * vs[1] + l3[..., None] * vs[2]
        yy, xx = np.nonzero(inside)
        Y, X = yy + y0, xx + x0
        P[Y, X] = p[yy, xx]; N[Y, X] = n; FI[Y, X] = fi; mask[Y, X] = True
    return dict(mask=mask, P=P, N=N, F=FI, S=S)

def dilate(img, mask, it=6):
    # extiende los colores fuera de las islas para que no se vean costuras
    img = img.copy(); m = mask.copy()
    for _ in range(it):
        acc = np.zeros_like(img, float); cnt = np.zeros(m.shape)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sm = np.roll(m, (dy, dx), (0, 1)); si = np.roll(img, (dy, dx), (0, 1))
            acc += si * sm[..., None]; cnt += sm
        new = (~m) & (cnt > 0)
        img[new] = (acc[new] / cnt[new][:, None]).astype(img.dtype)
        m = m | new
    return img
