#!/usr/bin/env python3
"""공간 분석 튜토리얼의 계산을 파이썬으로 다시 해 보기

    pip install geopandas pyproj shapely scikit-learn scipy libpysal esda
    python3 spatial_basics.py            # 값을 차례로 인쇄
    python3 spatial_basics.py --json     # 값을 JSON으로 (페이지의 값과 견줄 때)

같은 폴더의 places.csv(배경지 서른 곳)와 sido.geojson(시도 16개의 경계, 2026년 10월 기준)을 읽어요.
튜토리얼 페이지(assets/js/geo.js)는 같은 계산을 자바스크립트로 직접 짰고, 이 파일은 표준 라이브러리로 같은 값을 내요.

  좌표 변환      pyproj (EPSG:4326 → EPSG:5179)
  공간 결합      geopandas.sjoin
  커널 밀도      scikit-learn KernelDensity(kernel='gaussian', bandwidth=30km)
  가까운 이웃    scipy cKDTree, pdist
  무작위 실험    페이지와 같은 난수(mulberry32, 시드 2026)로 999번 — 그래서 숫자가 똑같아요
  모란 지수      esda.Moran (libpysal의 격자 이웃, 줄마다 합이 1)

경계 자료: 통계청 SGIS(공공누리 제1유형)의 행정동 경계를 vuski/admdongkor(CC BY 4.0)가 가공한 ver20261001을
시도별로 합치고 단순화한 것. 배경지 목록은 연습용으로 고른 것이고 좌표는 어림값이에요.
"""
import json
import math
import os
import sys

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from scipy.spatial import cKDTree
from scipy.spatial.distance import pdist
from sklearn.neighbors import KernelDensity

HERE = os.path.dirname(os.path.abspath(__file__))
R_EARTH = 6371.0088          # 지구의 평균 반지름(km)


def haversine(lat1, lon1, lat2, lon2):
    """대원 거리(km)"""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 2 * R_EARTH * math.asin(math.sqrt(a))


def mulberry32(seed):
    """페이지와 같은 난수 만들기(0 이상 1 미만)"""
    a = seed & 0xFFFFFFFF

    def imul(x, y):
        return (x * y) & 0xFFFFFFFF

    def rnd():
        nonlocal a
        a = (a + 0x6D2B79F5) & 0xFFFFFFFF
        t = imul(a ^ (a >> 15), 1 | a)
        t = ((t + imul(t ^ (t >> 7), 61 | t)) & 0xFFFFFFFF) ^ t
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return rnd


def main():
    out = {}
    df = pd.read_csv(os.path.join(HERE, 'places.csv'))
    sido = gpd.read_file(os.path.join(HERE, 'sido.geojson')).to_crs(5179)
    pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df.lon, df.lat), crs=4326).to_crs(5179)
    xy = np.column_stack([pts.geometry.x, pts.geometry.y])
    place = dict(zip(df.place, range(len(df))))
    out['proj'] = xy.tolist()

    # 1. 거리: 대원 거리와 미터 좌표계의 평면 거리
    pairs = [('인천 차이나타운', '평창 봉평'), ('춘천 실레마을', '하동 평사리')]
    out['hav'] = [haversine(df.lat[place[a]], df.lon[place[a]], df.lat[place[b]], df.lon[place[b]]) for a, b in pairs]
    out['planar'] = [float(np.hypot(*(xy[place[a]] - xy[place[b]])) / 1000) for a, b in pairs]

    # 2. 공간 결합: 점마다 시도 이름을 붙이고 세기 → 넓이로 나누기
    joined = gpd.sjoin(pts, sido[['name', 'geometry']].rename(columns={'name': 'sido'}), how='left', predicate='within')
    out['sido'] = joined.sido.tolist()
    counts = sido.name.map(joined.groupby('sido').size()).fillna(0).astype(int)
    out['counts'] = counts.tolist()
    out['dens'] = (counts / sido.area_km2 * 1000).tolist()
    out['areaDrawn'] = (sido.area / 1e6).tolist()            # 단순화한 경계의 넓이(km²)
    land = sido.union_all()
    out['land'] = land.area / 1e6
    out['box'] = list(sido.total_bounds)

    # 3. 버퍼: 평사리에서 50km 안
    d = np.hypot(*(xy - xy[place['하동 평사리']]).T) / 1000
    out['buf'] = sorted([[df.place[i], float(d[i])] for i in range(len(df)) if 0 < d[i] <= 50], key=lambda r: r[1])

    # 4. 평균 중심, 표준 거리
    c = xy.mean(axis=0)
    out['mc'] = [float(c[0]), float(c[1]), float(np.sqrt(((xy - c) ** 2).sum(axis=1).mean()) / 1000)]

    # 5. 가장 가까운 이웃, 가까운 짝, 최근린 지수(Clark & Evans, 1954)
    def mean_nn(a):
        return float(cKDTree(a).query(a, k=2)[0][:, 1].mean() / 1000)
    n = len(xy)
    out['meanNN'] = mean_nn(xy)
    out['pairs'] = int((pdist(xy) <= 10_000).sum())
    exp = 0.5 / math.sqrt(n / out['land'])
    out['nni'] = {'exp': exp, 'R': out['meanNN'] / exp, 'z': (out['meanNN'] - exp) / (0.26136 / math.sqrt(n * n / out['land']))}

    # 6. 커널 밀도(대역폭 30km): 페이지와 같은 8km 격자의 칸 가운데에서
    x0, y0, x1, y1 = sido.total_bounds
    gx = x0 + (np.arange(math.ceil((x1 - x0) / 8000)) + 0.5) * 8000
    gy = y0 + (np.arange(math.ceil((y1 - y0) / 8000)) + 0.5) * 8000
    grid = np.array([[x, y] for y in gy for x in gx])
    dens = np.exp(KernelDensity(kernel='gaussian', bandwidth=30_000).fit(xy).score_samples(grid)) * 1e6 * n * 1000   # 1,000km²에 몇 곳
    k = int(dens.argmax())
    out['kdeMax'] = float(dens[k])
    out['kdePeak'] = grid[k].tolist()

    # 7. 무작위 실험: 땅 위에 점 30개를 999번 뿌림 (페이지와 같은 난수, 같은 순서)
    rnd, sims, got_nn, got_pairs = mulberry32(2026), 999, [], []
    while len(got_nn) < sims:
        cand = []
        while len(cand) < n:
            x = x0 + rnd() * (x1 - x0)
            y = y0 + rnd() * (y1 - y0)
            if shapely.contains_xy(land, x, y):
                cand.append((x, y))
        a = np.array(cand)
        got_nn.append(mean_nn(a))
        got_pairs.append(int((pdist(a) <= 10_000).sum()))
    out['sim'] = {'meanNN': float(np.mean(got_nn)), 'meanPairs': float(np.mean(got_pairs)), 'maxPairs': int(max(got_pairs)),
                  'leNN': int(sum(v <= out['meanNN'] for v in got_nn)), 'gePairs': int(sum(v >= out['pairs'] for v in got_pairs)),
                  'first': got_nn[:5], 'firstPairs': got_pairs[:12]}

    # 8. 모란 지수: 진한 칸 18개 · 옅은 칸 18개의 세 무늬 (6×6, 변이 닿은 칸이 이웃)
    from esda import Moran
    from libpysal.weights import lat2W
    w = lat2W(6, 6, rook=True)
    cluster = [int(ch) for ch in '111100' '111100' '111000' '111000' '110000' '110000']
    rnd = mulberry32(13)                                     # 페이지의 ‘아무렇게나 섞은 무늬’와 같은 섞기
    mixed = cluster[:]
    for i in range(len(mixed) - 1, 0, -1):
        j = int(rnd() * (i + 1))
        mixed[i], mixed[j] = mixed[j], mixed[i]
    check = [(k % 6 + k // 6) % 2 for k in range(36)]
    out['moran'] = {name: float(Moran(np.array(v, dtype=float), w, permutations=0).I) for name, v in [('cluster', cluster), ('random', mixed), ('check', check)]}
    out['patRandom'] = mixed

    # 9. 격자로 세기: 100km 격자와, 옆으로 50km 민 격자 (가장 진한 두 칸)
    def top2(cell, ox):
        i = np.floor((xy[:, 0] - (x0 - ox * 1000)) / (cell * 1000)).astype(int)
        j = np.floor((xy[:, 1] - y0) / (cell * 1000)).astype(int)
        return sorted(pd.Series(list(zip(i, j))).value_counts().tolist(), reverse=True)[:2]
    out['quad'] = [top2(100, 0), top2(100, 50), top2(50, 0)]

    if '--json' in sys.argv:
        print(json.dumps(out, ensure_ascii=False))
        return
    print('1. 거리')
    for (a, b), h, p in zip(pairs, out['hav'], out['planar']):
        print(f'   {a} → {b}: 대원 거리 {h:.1f}km · 평면 거리(EPSG:5179) {p:.1f}km')
    print('2. 시도별 개수와 1,000km²에 몇 곳')
    for name, cnt, dn in zip(sido.short, out['counts'], out['dens']):
        print(f'   {name:5s} {cnt}곳  {dn:.2f}')
    print('3. 평사리에서 50km 안:', ', '.join(f'{p} {km:.1f}km' for p, km in out['buf']))
    print(f"4. 평균 중심 (EPSG:5179) {out['mc'][0]:.0f}m, {out['mc'][1]:.0f}m · 표준 거리 {out['mc'][2]:.1f}km")
    print(f"5. 가장 가까운 이웃까지 평균 {out['meanNN']:.1f}km · 10km 안의 짝 {out['pairs']}쌍 · 최근린 지수 R {out['nni']['R']:.2f} (z {out['nni']['z']:.2f})")
    print(f"6. 커널 밀도(30km)의 가장 높은 곳: 1,000km²에 {out['kdeMax']:.2f}곳")
    s = out['sim']
    print(f"7. 무작위 999번: 이웃까지 평균 {s['meanNN']:.1f}km (실제보다 짧은 경우 {s['leNN']}번) · 10km 안의 짝 평균 {s['meanPairs']:.1f}쌍, 가장 많아도 {s['maxPairs']}쌍 (실제 이상 {s['gePairs']}번)")
    print('8. 모란 지수:', ', '.join(f'{k} {v:.2f}' for k, v in out['moran'].items()))
    print('9. 격자의 가장 진한 두 칸: 100km', out['quad'][0], '· 옆으로 50km', out['quad'][1], '· 50km', out['quad'][2])


if __name__ == '__main__':
    main()
