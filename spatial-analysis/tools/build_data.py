#!/usr/bin/env python3
"""공간 분석 튜토리얼의 데이터 만들기: 시도 경계 + 세계 윤곽 + 배경지 → assets/js/data.js, examples/sido.geojson

    pip install shapely pyproj numpy
    python3 tools/build_data.py <행정동 경계.geojson> <ne_50m_land.geojson>

입력 (저장소에 넣지 않아요 — 내려받아 쓰세요)
    행정동 경계    vuski/admdongkor의 HangJeongDong_ver????????.geojson (통계청 SGIS 공공누리 제1유형 → CC BY 4.0)
                   속성 sido(코드) · sidonm(시도 이름)을 써요. 지금 데이터는 ver20261001로 만들었어요.
    세계 육지 윤곽 Natural Earth 1:5천만 land (ne_50m_land.geojson, 퍼블릭 도메인)
    배경지         examples/places.csv (title, author, year, place, lat, lon, book) — 이 파일이 원본이에요. book이 1이면 『』로 적어요.

하는 일
    1. 행정동을 시도별로 합쳐요(EPSG:5179에서).
    2. 모든 경계선을 한데 모아 교차점마다 끊고 다시 면으로 만들어, 이웃한 시도가 같은 꼭짓점을 쓰게 해요.
    3. 그 상태로 단순화해요(shapely coverage_simplify, 허용 오차 1,000m) — 이웃끼리 틈이나 겹침이 생기지 않아요.
    4. 8km²보다 작은 섬과 4km²보다 작은 구멍은 빼요(배경지가 있는 섬은 남김).
    5. 위도 · 경도로 되돌려 소수 셋째 자리(약 100m)에 맞추고, 맞추다 스스로 엇갈린 곳은 그 꼭짓점을 빼요.
    6. data.js(앞 점과의 차이로 적은 정수 목록)와 examples/sido.geojson을 써요. 넓이(area)는 단순화하기 전 값이에요.

시도 이름이나 수가 바뀌면 아래 ORDER를 고치세요. 경계가 바뀌면 자막 속 숫자가 달라질 수 있어요(페이지 콘솔의 경고를 확인).
"""
import csv
import json
import os
import re
import sys

import numpy as np
import pyproj
import shapely
from shapely.geometry import Point, shape

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TOL, MIN_ISLAND, MIN_HOLE, SC = 1000.0, 8e6, 4e6, 1000
ORDER = [('서울특별시', '서울'), ('부산광역시', '부산'), ('대구광역시', '대구'), ('인천광역시', '인천'), ('대전광역시', '대전'), ('울산광역시', '울산'),
         ('세종특별자치시', '세종'), ('경기도', '경기'), ('강원특별자치도', '강원'), ('충청북도', '충북'), ('충청남도', '충남'), ('전북특별자치도', '전북'),
         ('전남광주통합특별시', '전남광주'), ('경상북도', '경북'), ('경상남도', '경남'), ('제주특별자치도', '제주')]
DAEHWA = [37.5010, 128.4560]
HEAD = '''/* 공간 분석 튜토리얼 — 데이터 (손으로 고치지 마세요: tools/build_data.py가 만들어요)
 *
 * sido    시도 16개의 경계(2026년 10월 1일 기준 — 2026년 7월 1일 광주광역시와 전라남도가 전남광주통합특별시로 합쳐진 뒤).
 *         출처: 통계청 통계지리정보서비스(SGIS, https://sgis.kostat.go.kr)가 공공누리 제1유형으로 개방한 행정동 경계를
 *         vuski/admdongkor(https://github.com/vuski/admdongkor, CC BY 4.0)가 가공한 ver20261001을 시도별로 합치고 단순화한 것.
 *         단순화: 이웃한 시도가 경계선을 똑같이 쓰게 한 뒤(shapely coverage_simplify, 허용 오차 1,000m) 8km²보다 작은 섬을 뺐어요
 *         (배경지가 있는 섬은 남김). area는 단순화하기 전 경계를 EPSG:5179에서 잰 넓이(km²)예요.
 *         polys: [[바깥 고리, 구멍…], …]. 고리는 [경도×1000, 위도×1000]을 앞 점과의 차이로 적은 정수 목록(약 100m 눈금).
 * world   세계의 육지 윤곽. 출처: Natural Earth(naturalearthdata.com, 퍼블릭 도메인) 1:5천만 land를 단순화(허용 오차 0.6도, 작은 섬은 뺌).
 *         고리는 [경도×10, 위도×10]을 앞 점과의 차이로 적은 정수 목록.
 * places  소설의 배경지 서른 곳: [작품, 작가, 발표(완간) 연도, 배경으로 알려진 곳, 위도, 경도, 장편 · 소설집이면 1] (원본: examples/places.csv).
 *         널리 알려진 작품에서 고른 연습용 목록이에요. 작품마다 주 배경으로 알려진 한 곳만 골랐고,
 *         좌표는 그 마을 · 거리 · 시가지 가운데쯤의 어림값(소수 넷째 자리까지 적었지만 믿을 수 있는 것은 1km 안팎)이에요.
 * daehwa  「메밀꽃 필 무렵」에서 봉평장을 떠나 밤길을 걸어 가는 대화(평창 대화면)의 어림 좌표 [위도, 경도] — ‘선’의 예로 씀
 */
'''


def rnd_ring(coords, scale):
    """[(x, y)…] → 눈금에 맞춘 정수 점 목록 (잇달아 겹친 점은 빼고, 닫는 점은 두지 않음)"""
    pts = []
    for x, y in coords:
        p = (round(x * scale), round(y * scale))
        if not pts or pts[-1] != p:
            pts.append(p)
    if len(pts) > 1 and pts[0] == pts[-1]:
        pts.pop()
    return pts


def delta(pts):
    out, px, py = [], 0, 0
    for x, y in pts:
        out += [x - px, y - py]
        px, py = x, y
    return out


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    dong_src, land_src = sys.argv[1], sys.argv[2]
    fwd = pyproj.Transformer.from_crs(4326, 5179, always_xy=True)
    inv = pyproj.Transformer.from_crs(5179, 4326, always_xy=True)

    rows = list(csv.DictReader(open(os.path.join(ROOT, 'examples', 'places.csv'), encoding='utf-8')))
    places = [[r['title'], r['author'], int(r['year']) if r['year'] else None, r['place'], float(r['lat']), float(r['lon']), int(r['book'])] for r in rows]
    pts = [Point(*fwd.transform(p[5], p[4])) for p in places]

    # 1. 행정동 → 시도
    groups = {}
    for f in json.load(open(dong_src, encoding='utf-8'))['features']:
        g = shapely.make_valid(shape(f['geometry']))
        g = shapely.transform(g, lambda c: np.column_stack(fwd.transform(c[:, 0], c[:, 1])))
        groups.setdefault((f['properties']['sido'], f['properties']['sidonm']), []).append(g)
    keys = sorted(groups)
    names = [k[1] for k in keys]
    if sorted(names) != sorted(n for n, _ in ORDER):
        sys.exit('시도 이름이 ORDER와 달라요: ' + ', '.join(names))
    full = [shapely.union_all(groups[k]).buffer(1).buffer(-1) for k in keys]      # 1m 부풀렸다 줄여 아주 가는 틈을 메움
    # 2. 이웃한 시도가 같은 꼭짓점을 쓰게: 경계선을 노딩 → 면 → 시도에 나눠 줌
    faces = list(shapely.polygonize([shapely.union_all([g.boundary for g in full])]).geoms)
    tree, buckets = shapely.STRtree(full), [[] for _ in keys]
    for fc in faces:
        rp = fc.representative_point()
        hit = [i for i in tree.query(rp) if full[i].contains(rp)]
        if hit:
            buckets[hit[0]].append(fc)
    cov = [shapely.union_all(b) for b in buckets]
    # 3. 단순화 4. 작은 섬 · 구멍 빼기
    simp = list(shapely.coverage_simplify(cov, TOL))
    by_name = {}
    for (code, name), gf, gs in zip(keys, cov, simp):
        keep = []
        for p in (gs.geoms if gs.geom_type == 'MultiPolygon' else [gs]):
            if p.area >= MIN_ISLAND or any(p.contains(q) for q in pts):
                keep.append(shapely.Polygon(p.exterior, [h for h in p.interiors if shapely.Polygon(h).area >= MIN_HOLE]))
        by_name[name] = (code, gf.area / 1e6, sorted(keep, key=lambda p: -p.area))
    # 5. 위도 · 경도로, 눈금에 맞춤
    raw = []
    for name, _ in ORDER:
        polys = []
        for w in by_name[name][2]:
            rings = [rnd_ring(zip(*inv.transform(*np.array(r.coords).T)), SC) for r in [w.exterior] + list(w.interiors)]
            rings = [q for q in rings if len(q) >= 3]
            if rings:
                polys.append(rings)
        raw.append(polys)

    def invalid(rw):
        return [(i, k, shapely.is_valid_reason(shapely.Polygon(p[0], p[1:]))) for i, polys in enumerate(rw) for k, p in enumerate(polys) if not shapely.Polygon(p[0], p[1:]).is_valid]
    bad = invalid(raw)
    for _ in range(12):
        if not bad:
            break
        i, k, why = bad[0]
        x, y = map(float, re.search(r'\[([-\d.]+) ([-\d.]+)\]', why).groups())
        cands = sorted({q for ring in raw[i][k] for q in ring if abs(q[0] - x) < 40 and abs(q[1] - y) < 40}, key=lambda q: (q[0] - x) ** 2 + (q[1] - y) ** 2)
        for pt in cands:
            trial = [[[[q for q in ring if q != pt] for ring in poly] for poly in polys] for polys in raw]
            now = invalid(trial)
            if len(now) < len(bad):
                print(f'  엇갈린 곳({x / SC:.3f}, {y / SC:.3f}) 둘레의 꼭짓점 {pt[0] / SC}, {pt[1] / SC}를 뺌')
                raw, bad = trial, now
                break
        else:
            sys.exit('스스로 엇갈린 곳을 고치지 못했어요: ' + why)
    geoms = [shapely.MultiPolygon([shapely.Polygon(p[0], p[1:]) for p in polys]) for polys in raw]
    print('시도', len(raw), '· 꼭짓점', sum(len(r) for polys in raw for p in polys for r in p), '· 유효하지 않은 다각형', len(invalid(raw)), '· 덮개로 유효', bool(shapely.coverage_is_valid(geoms)))
    # 배경지가 모두 어느 시도 안에 드는지
    for p, name in zip(places, [next((n for (n, _), g in zip(ORDER, geoms) if g.contains(Point(p[5] * SC, p[4] * SC))), None) for p in places]):
        if not name:
            print('  경계 밖에 떨어진 배경지:', p[3])
    sido = [{'code': by_name[name][0], 'name': name, 'short': short, 'area': round(by_name[name][1], 1), 'polys': [[delta(r) for r in p] for p in polys]} for (name, short), polys in zip(ORDER, raw)]

    # 세계 윤곽
    world = []
    for f in json.load(open(land_src, encoding='utf-8'))['features']:
        g = shape(f['geometry'])
        for p in (g.geoms if g.geom_type == 'MultiPolygon' else [g]):
            if p.area < 6:                      # 제곱도: 작은 섬은 뺌
                continue
            r = rnd_ring(p.simplify(0.6, preserve_topology=True).exterior.coords, 10)
            if len(r) >= 3:
                world.append(delta(r))
    print('세계 고리', len(world), '· 꼭짓점', sum(len(r) // 2 for r in world))

    # 6. 쓰기
    js = json.dumps
    out = os.path.join(ROOT, 'assets', 'js', 'data.js')
    with open(out, 'w', encoding='utf-8') as fo:
        fo.write(HEAD + 'window.GEO_DATA = {\n  sido: [\n')
        fo.write(',\n'.join('    ' + js(s, ensure_ascii=False, separators=(',', ':')) for s in sido))
        fo.write('\n  ],\n  world: [\n')
        fo.write(',\n'.join('    ' + js(r, separators=(',', ':')) for r in world))
        fo.write('\n  ],\n  places: [\n')
        fo.write(',\n'.join('    ' + js(p, ensure_ascii=False) for p in places))
        fo.write(f'\n  ],\n  daehwa: {js(DAEHWA)},\n}};\n')
    feats = [{'type': 'Feature', 'properties': {'code': s['code'], 'name': s['name'], 'short': s['short'], 'area_km2': s['area']},
              'geometry': {'type': 'MultiPolygon', 'coordinates': [[[[x / SC, y / SC] for x, y in r + [r[0]]] for r in p] for p in polys]}} for s, polys in zip(sido, raw)]
    gj = os.path.join(ROOT, 'examples', 'sido.geojson')
    with open(gj, 'w', encoding='utf-8') as fo:
        fo.write('{"type":"FeatureCollection","name":"sido_2026-10","features":[\n' + ',\n'.join(js(x, ensure_ascii=False, separators=(',', ':')) for x in feats) + '\n]}\n')
    print('저장:', os.path.relpath(out, ROOT), os.path.getsize(out), 'bytes ·', os.path.relpath(gj, ROOT), os.path.getsize(gj), 'bytes')


if __name__ == '__main__':
    main()
