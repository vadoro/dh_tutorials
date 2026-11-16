/* 공간 분석 튜토리얼 — 영상 장면
 *
 * EV.render(g, t)는 시각 t와 사용자 상태 EV.S만으로 그립니다. 같은 t면 언제나 같은 그림이라
 * 되감기와 MP4 추출(tools/render-video.cjs)이 정확합니다. 화면 좌표는 1280×720 기준.
 * 지도의 좌표, 거리, 시도별 개수, 밀도, 무작위 실험, 모란 지수는 모두 geo.js의 진짜 계산값이고,
 * 자막 속 숫자와 다르면 콘솔에 경고를 냅니다. 설명용 그림은 README의 ‘진짜 계산과 설명용 그림’에 적었습니다.
 */
(function () {
  'use strict';
  const G = window.GEO, P = G.PLACES, SIDO = G.SIDO, XY = G.XY;
  const EV = (window.EV = {});
  const W = 1280, H = 720, RAD = Math.PI / 180;
  EV.W = W; EV.H = H;

  /* ---------- 도우미 ---------- */
  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
  const ramp = (u, start, dur) => ease(clamp((u - start) / dur));
  const f0 = x => G.fmt(x, 0), f1 = x => G.fmt(x, 1), f2 = x => G.fmt(x, 2);
  const FD = '"Hahmlet"', FB = '"IBM Plex Sans KR"', FM = '"IBM Plex Mono"';
  const fnt = (px, w = 400, fam = FB) => `${w} ${px}px ${fam}${fam === FB ? '' : ', ' + FB}, "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif`;
  EV.fonts = { FD, FB, FM, fnt };
  const COL = {
    bg: '#0E141B', grid: 'rgba(238,242,245,0.04)', text: '#EEF2F5', soft: '#C6CFD7', muted: '#94A1AE', dim: '#5E6B78',
    faint: 'rgba(238,242,245,0.14)', line: 'rgba(238,242,245,0.32)', panel: '#17202A', panel2: '#202B37',
    accent: '#FFB45E', cool: '#6FD3F2', ok: '#7BE0A6', no: '#FF8E8E', land: '#1C2834', land2: '#263544', coast: 'rgba(238,242,245,0.30)',
  };
  EV.COL = COL;
  // 값이 클수록 밝은 한 가지 색 계열 (0~1): 어두운 땅 색 → 구리색 → 밝은 호박색
  const STOPS = [[38, 52, 66], [150, 92, 60], [255, 205, 112]];
  const seq = t => { t = clamp(t) * 2; const k = t >= 1 ? 1 : 0, p = t - k, a = STOPS[k], b = STOPS[k + 1]; return `rgb(${Math.round(lerp(a[0], b[0], p))},${Math.round(lerp(a[1], b[1], p))},${Math.round(lerp(a[2], b[2], p))})`; };
  EV.seq = seq;

  // 사용자 상태 ('직접 해 보기'와 화면 누르기로 바뀜). 영상 추출은 언제나 기본값
  const S0 = { sel: null, lat: null, lon: null, layers: null, mix: null, da: null, db: null, sido: null, buf: null, bufc: null,
    metric: null, method: null, k: null, h: null, center: true, seed: null, cells: null, cell: null, ox: null, plat: null };
  const S = (EV.S = Object.assign({}, S0));
  EV.resetS = () => { const sel = S.sel; Object.assign(S, S0); S.sel = sel; };   // 재생하면 영상 흐름으로 (고른 곳은 남김)
  const touched = () => Object.keys(S0).some(k => k !== 'center' && S[k] != null);   // 사용자가 무언가 골랐나
  let HITS = [];
  EV.hits = () => HITS;

  let REC = null;
  function txt(g, s, x, y, o = {}) {
    s = String(s);
    if (REC) REC.add(s);
    g.font = fnt(o.size || 18, o.weight || 400, o.fam || FB);
    g.fillStyle = o.color || COL.text; g.textAlign = o.align || 'left'; g.textBaseline = o.base || 'middle';
    g.fillText(s, x, y);
    return g.measureText(s).width;
  }
  const tw = (g, s, size, weight = 400, fam = FB) => { g.font = fnt(size, weight, fam); return g.measureText(String(s)).width; };
  // 지도 위 글씨: 어두운 테두리를 둘러 경계선 위에서도 읽히게
  function halo(g, s, x, y, o = {}) {
    s = String(s);
    if (REC) REC.add(s);
    g.font = fnt(o.size || 14, o.weight || 600, o.fam || FB); g.textAlign = o.align || 'left'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = o.hw || 4; g.strokeStyle = 'rgba(14,20,27,0.9)'; g.strokeText(s, x, y);
    g.fillStyle = o.color || COL.text; g.fillText(s, x, y);
  }
  function tag(g, pt, s, side = 'r', o = {}) {
    const d = o.d == null ? 10 : o.d, x = pt[0], y = pt[1];
    if (side === 'r') halo(g, s, x + d, y, o);
    else if (side === 'l') halo(g, s, x - d, y, Object.assign({}, o, { align: 'right' }));
    else if (side === 't') halo(g, s, x, y - d - 7, Object.assign({}, o, { align: 'center' }));
    else halo(g, s, x, y + d + 8, Object.assign({}, o, { align: 'center' }));
  }
  // 이름표 여러 개를 서로, 그리고 다른 점과 겹치지 않게 놓기. items: [{ pt, text, side, color }]
  function placeTags(g, items, size = 13) {
    const placed = [], pts = items.map(it => it.pt);
    items.forEach((it, i) => {
      const w = tw(g, it.text, size, 600), h = size + 5, x = it.pt[0], y = it.pt[1], d = 10;
      const cands = { r: [x + d, y - h / 2], l: [x - d - w, y - h / 2], t: [x - w / 2, y - d - h - 1], b: [x - w / 2, y + d + 1] };
      const free = k => { const r = cands[k]; return !placed.some(q => r[0] < q[0] + q[2] && q[0] < r[0] + w && r[1] < q[1] + q[3] && q[1] < r[1] + h) && !pts.some((q, j) => j !== i && q[0] > r[0] - 6 && q[0] < r[0] + w + 6 && q[1] > r[1] - 6 && q[1] < r[1] + h + 6); };
      const order = [it.side || 'r', 'r', 'l', 't', 'b'], side = order.find(free) || order[0];
      placed.push([cands[side][0], cands[side][1], w, h]);
      tag(g, it.pt, it.text, side, { size, color: it.color });
    });
  }
  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  function fade(g, a, fn) { if (a <= 0.001) return; g.save(); g.globalAlpha *= Math.min(1, a); fn(); g.restore(); }
  function panelBox(g, x, y, w, h, fill = COL.panel) { rr(g, x, y, w, h, 12); g.fillStyle = fill; g.fill(); }
  function arrow(g, x0, y0, x1, y1, color, lw = 2, head = 10, dash) {
    const ang = Math.atan2(y1 - y0, x1 - x0);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = lw; g.lineCap = 'round';
    if (dash) g.setLineDash(dash);
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1 - Math.cos(ang) * head * 0.7, y1 - Math.sin(ang) * head * 0.7); g.stroke();
    g.setLineDash([]);
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 - Math.cos(ang - 0.42) * head, y1 - Math.sin(ang - 0.42) * head); g.lineTo(x1 - Math.cos(ang + 0.42) * head, y1 - Math.sin(ang + 0.42) * head); g.closePath(); g.fill();
  }
  function mark(g, ok, x, y, s = 10) {
    g.lineWidth = 3; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = ok ? COL.ok : COL.no; g.beginPath();
    if (ok) { g.moveTo(x - s * 0.6, y); g.lineTo(x - s * 0.15, y + s * 0.5); g.lineTo(x + s * 0.7, y - s * 0.55); }
    else { g.moveTo(x - s * 0.55, y - s * 0.55); g.lineTo(x + s * 0.55, y + s * 0.55); g.moveTo(x + s * 0.55, y - s * 0.55); g.lineTo(x - s * 0.55, y + s * 0.55); }
    g.stroke();
  }
  function chip(g, w, x, y, o = {}) {
    const size = o.size || 20, cw = tw(g, w, size, 600) + 28, h = size + 18;
    rr(g, x, y - h / 2, cw, h, 10);
    g.fillStyle = o.fill || COL.panel2; g.fill();
    if (o.stroke) { g.strokeStyle = o.stroke; g.lineWidth = o.lw || 2; g.stroke(); }
    txt(g, w, x + cw / 2, y + 1, { size, weight: 600, color: o.color || COL.text, align: 'center' });
    return cw;
  }
  function line(g, a, b, color, lw = 2, dash) {
    g.strokeStyle = color; g.lineWidth = lw; g.lineCap = 'round'; if (dash) g.setLineDash(dash);
    g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke(); g.setLineDash([]);
  }
  function dot(g, x, y, r, color, ring) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill();
    g.lineWidth = 1.2; g.strokeStyle = 'rgba(14,20,27,0.85)'; g.stroke();
    if (ring) { g.beginPath(); g.arc(x, y, r + 4, 0, Math.PI * 2); g.strokeStyle = COL.text; g.lineWidth = 1.6; g.stroke(); }
  }

  /* ---------- 지도 그리기 ---------- */
  // 미터 좌표(EPSG:5179)를 상자 안에 같은 비율로 맞춤. ext: 보여 줄 범위 [x0, y0, x1, y1] (없으면 전국)
  const MAPS = {};
  function mapIn(box, pad = 0, ext) {
    const key = [box.x, box.y, box.w, box.h, pad, ext ? ext.map(Math.round).join() : ''].join('|');
    if (MAPS[key]) return MAPS[key];
    const b = ext || G.BOX, s = Math.min((box.w - 2 * pad) / (b[2] - b[0]), (box.h - 2 * pad) / (b[3] - b[1]));
    const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2, ox = box.x + box.w / 2, oy = box.y + box.h / 2;
    const pt = (x, y) => [ox + (x - cx) * s, oy - (y - cy) * s];
    const paths = SIDO.map(sd => {
      const p = new Path2D();
      sd.xy.forEach(poly => poly.forEach(r => { for (let i = 0; i < r.length; i += 2) { const q = pt(r[i], r[i + 1]); if (i) p.lineTo(q[0], q[1]); else p.moveTo(q[0], q[1]); } p.closePath(); }));
      return p;
    });
    return (MAPS[key] = { box, s, km: s * 1000, pt, paths, of: p => pt(p.xy[0], p.xy[1]), ll: (lon, lat) => pt.apply(null, G.project(lon, lat)), cen: i => pt(SIDO[i].cen[0], SIDO[i].cen[1]) });
  }
  function drawLand(g, M, o = {}) {
    SIDO.forEach((sd, i) => { g.fillStyle = o.fill ? o.fill(i) : COL.land; g.fill(M.paths[i], 'evenodd'); });
    if (o.stroke !== false) { g.strokeStyle = o.stroke || COL.coast; g.lineWidth = o.lw || 0.8; g.lineJoin = 'round'; SIDO.forEach((sd, i) => g.stroke(M.paths[i])); }
  }
  function drawPlaces(g, M, o = {}) {
    P.forEach((p, i) => {
      const a = o.alpha ? o.alpha(i, p) : 1; if (a <= 0) return;
      const q = M.of(p), hl = o.hl ? o.hl(i, p) : false;
      fade(g, a, () => dot(g, q[0], q[1], hl ? (o.rh || 6) : (o.r || 4.2), o.color ? o.color(i, p) : COL.accent, hl));
      if (o.hit !== false) HITS.push({ x: q[0] - 10, y: q[1] - 10, w: 20, h: 20, kind: 'place', i });
    });
    if (S.sel != null && o.sel !== false) {            // 화면에서 누르거나 ‘직접 해 보기’에서 고른 곳
      const p = P[S.sel], q = M.of(p);
      dot(g, q[0], q[1], 6, COL.cool, true);
      tag(g, q, p.place, q[0] > M.box.x + M.box.w * 0.6 ? 'l' : 'r', { color: COL.cool, size: 14 });
    }
  }
  const MB = { x: 730, y: 28, w: 500, h: 560 };        // 전국 지도의 기본 자리 (오른쪽)
  const LB = { x: 70, y: 150, w: 430, h: 440 }, RB = { x: 520, y: 150, w: 430, h: 440 };   // 두 지도를 나란히 놓을 때
  const pl = name => G.byPlace(name);
  const BP = pl('평창 봉평'), PS = pl('하동 평사리'), HG = pl('하동 화개장터'), SL = pl('춘천 실레마을'), IC = pl('인천 차이나타운'), JN = pl('서울 종로'), GJ = pl('광주 금남로'), NH = pl('광주 남한산성'), SN = pl('성남');
  const DAEHWA = { lat: window.GEO_DATA.daehwa[0], lon: window.GEO_DATA.daehwa[1] }; DAEHWA.xy = G.project(DAEHWA.lon, DAEHWA.lat);
  const circleAt = (g, M, xy, km) => { const c = M.pt(xy[0], xy[1]); g.beginPath(); g.arc(c[0], c[1], km * M.km, 0, Math.PI * 2); };

  /* ---------- 미리 계산 ---------- */
  const COUNTS = G.JOIN.counts;
  const DENS = SIDO.map((s, i) => COUNTS[i] / s.area * 1000);            // 1,000km²에 몇 곳
  const NN = G.nearest(XY);
  const MC = G.meanCenter(P);
  const MC_NEAR = P.map((p, i) => ({ i, km: Math.hypot(p.xy[0] - MC.x, p.xy[1] - MC.y) / 1000 })).sort((a, b) => a.km - b.km)[0];
  const BUF = G.within(P, PS, 50);
  const KDES = {};
  const kde = h => KDES[h] || (KDES[h] = G.kde(XY, h, 8));
  const PEAKS = G.peaks(kde(30), 0.3);
  const SIM_SEED = 2026, SIMS = 999, PAIR_R = 10;
  let SIM = null;
  const sim = () => {                                                      // 무작위 실험은 처음 쓸 때 한 번만
    if (SIM) return SIM;
    const e = G.experiment(P.length, SIMS, SIM_SEED, PAIR_R);
    e.obsNN = G.meanNN(XY); e.obsPairs = G.pairsWithin(XY, PAIR_R);
    e.meanNN = G.mean(e.mnn); e.meanPairs = G.mean(e.pairs); e.maxPairs = Math.max.apply(null, e.pairs);
    e.leNN = e.mnn.filter(x => x <= e.obsNN).length; e.gePairs = e.pairs.filter(x => x >= e.obsPairs).length;
    return (SIM = e);
  };
  EV.sim = sim;
  const randomSet = seed => G.randomXY(P.length, G.rng(seed));
  const RSETS = {};
  const rset = seed => RSETS[seed] || (RSETS[seed] = randomSet(seed));
  // 모란 지수 예시: 진한 칸 18개 · 옅은 칸 18개를 세 가지로 놓음
  const GN = 6, NB = G.gridNeighbors(GN, GN, 'rook');
  const PAT_CLUSTER = ['111100', '111100', '111000', '111000', '110000', '110000'].join('').split('').map(Number);
  const SHUFFLE_SEED = 13;
  const PAT_RANDOM = G.shuffle(PAT_CLUSTER, SHUFFLE_SEED);
  const PAT_CHECK = PAT_CLUSTER.map((v, k) => ((k % GN) + Math.floor(k / GN)) % 2);
  const MORAN = { cluster: G.moran(PAT_CLUSTER, NB), random: G.moran(PAT_RANDOM, NB), check: G.moran(PAT_CHECK, NB) };
  EV.PAT = { cluster: PAT_CLUSTER, random: PAT_RANDOM, check: PAT_CHECK, nb: NB, n: GN }; EV.MORAN = MORAN;
  const QUAD = {};
  const quad = (cell, ox) => QUAD[cell + '|' + ox] || (QUAD[cell + '|' + ox] = (() => {
    const q = G.quadrat(XY, cell, ox, 0), top = Array.from(q.n).sort((a, b) => b - a);
    q.top = [top[0], top[1]]; return q;
  })());
  EV.quad = quad;
  const CROSS = (p, i) => G.crossings(p.xy[0], p.xy[1], SIDO[i].xy[0][0]);
  const GW = G.sidoIdx('강원'), JG = G.sidoIdx('전남광주');
  EV.calc = { COUNTS, DENS, NN, MC, MC_NEAR, BUF, PEAKS, kde };

  /* ---------- 장면 정의 ---------- */
  const CHAPTERS = [
    { id: 'intro', n: '00', title: '들어가며', sub: '이야기에는 주소가 있다', t: 0 },
    { id: 'coord', n: '01', title: '위도와 경도', sub: '자리를 숫자로', t: 21 },
    { id: 'vector', n: '02', title: '점 · 선 · 면', sub: '도형과 속성, 레이어', t: 56 },
    { id: 'proj', n: '03', title: '둥근 지구를 펴기', sub: '투영과 좌표계', t: 91 },
    { id: 'dist', n: '04', title: '거리 재기', sub: '대원 거리와 가까운 이웃', t: 140 },
    { id: 'join', n: '05', title: '겹쳐 보기', sub: '공간 결합과 버퍼', t: 175 },
    { id: 'choro', n: '06', title: '색으로 칠하기', sub: '단계구분도와 정규화', t: 217 },
    { id: 'density', n: '07', title: '점의 모양', sub: '평균 중심과 커널 밀도', t: 259 },
    { id: 'pattern', n: '08', title: '모인 걸까, 우연일까', sub: '무작위와 견주기', t: 294 },
    { id: 'moran', n: '09', title: '이웃은 닮는다', sub: '공간 자기상관', t: 343 },
    { id: 'caution', n: '10', title: '조심할 점', sub: '나누는 방법 · 고른 목록 · 없는 장소', t: 385 },
    { id: 'outro', n: '11', title: '정리', sub: '파이썬으로 해 보기', t: 427 },
  ];
  const END = 455;
  const CAPTIONS = [
    [0.6, 7, '소설에는 대개 무대가 되는 곳이 있어요. 「메밀꽃 필 무렵」은 봉평, 『토지』는 하동 평사리처럼요.'],
    [7, 14, '표에 적힌 지명을 지도 위에 올려놓으면, 글로 읽을 때는 보이지 않던 모양이 드러나요.'],
    [14, 21, '오늘은 한국 소설 서른 편의 배경지로 **공간 분석**(spatial analysis)의 기본을 따라가 볼게요.'],

    [21.4, 28, '지도에 올리려면 먼저 자리를 숫자로 적어야 해요. 지구 위의 자리는 **위도**와 **경도**, 두 숫자로 나타내요.'],
    [28, 35, '위도는 적도에서 남북으로, 경도는 영국 그리니치를 지나는 선에서 동서로 얼마나 떨어졌는지를 잰 각도예요.'],
    [35, 42, '봉평은 북위 37.61도, 동경 128.37도예요. 소수 둘째 자리까지 적으면 1킬로미터쯤까지 가려낼 수 있어요.'],
    [42, 49, '‘평창 봉평’ 같은 지명이나 주소를 좌표로 바꾸는 일을 **지오코딩**(geocoding)이라고 해요.'],
    [49, 56, '이름만 믿으면 안 돼요. ‘광주’는 경기도에도 있고 전라도에도 있어요. 하나씩 확인해야 해요.'],

    [56.4, 63, '지도 데이터는 세 가지 도형으로 그려요. **점**, **선**, **면**이에요. 이런 데이터를 벡터 데이터라고 해요.'],
    [63, 70, '배경지처럼 한 자리는 점, 길이나 강처럼 이어진 것은 선, 시도처럼 경계가 있는 땅은 면으로 나타내요.'],
    [70, 77, '도형마다 표의 한 줄이 붙어 있어요. 작품 이름, 작가, 발표 연도 같은 **속성**이에요.'],
    [77, 84, '도형과 속성을 한 묶음으로 다루는 도구가 지리정보시스템, 줄여서 **GIS**예요.'],
    [84, 91, '점, 선, 면을 종류별로 한 장씩 따로 두고 겹쳐 보는데, 이 한 장 한 장을 **레이어**라고 해요.'],

    [91.4, 98, '그런데 지구는 둥글고 지도는 평평해요. 둥근 면을 평면으로 옮기는 방법을 **투영**(projection)이라고 해요.'],
    [98, 105, '위도와 경도를 그대로 가로세로 눈금에 놓으면 가장 간단해요. 하지만 적도에서 멀어질수록 땅이 옆으로 늘어나요.'],
    [105, 112, '경도 1도의 길이가 적도에서는 약 111킬로미터인데, 서울의 위도에서는 약 88킬로미터로 줄기 때문이에요.'],
    [112, 119, '웹 지도에서 흔히 쓰는 메르카토르 도법은 모양을 지키는 대신, 극지방으로 갈수록 크기를 부풀려요.'],
    [119, 126, '위도 60도에서는 길이가 2배, 넓이는 4배로 그려져요. 그린란드가 아프리카만큼 커 보이는 까닭이에요.'],
    [126, 133, '어떤 투영도 모양과 넓이와 거리를 한꺼번에 지키지는 못해요. 그래서 지역마다 왜곡이 작은 **좌표계**를 골라 써요.'],
    [133, 140, '한국에서는 EPSG 5179 좌표계를 많이 써요. 단위가 미터라서 거리와 넓이를 바로 잴 수 있어요.'],

    [140.4, 147, '이제 거리를 재 볼까요? 인천에서 봉평까지, 경도 차이에 111을 곱하면 195킬로미터예요. 실제로는 155킬로미터인데요.'],
    [147, 154, '각도는 길이가 아니에요. 지구를 공으로 보고 두 점을 잇는 가장 짧은 길, **대원 거리**를 계산해야 해요.'],
    [154, 161, '「동백꽃」의 춘천 실레마을에서 『토지』의 하동 평사리까지는 대원 거리로 약 295킬로미터예요.'],
    [161, 168, '미터 단위 좌표계로 옮겨 자로 재듯 계산해도 거의 같아요. 차이는 1킬로미터가 안 돼요.'],
    [168, 175, '모든 점 사이의 거리를 재면 점마다 가장 가까운 이웃을 찾을 수 있어요. 평사리의 이웃은 6.6킬로미터 떨어진 화개장터예요.'],

    [175.4, 182, '점과 면을 겹치면 새로운 것을 물을 수 있어요. 이 배경지는 어느 시도 안에 있을까요?'],
    [182, 189, '점에서 한쪽으로 선을 그어 경계와 만나는 횟수를 세요. 홀수 번이면 안, 짝수 번이면 밖이에요.'],
    [189, 196, '모든 점을 이렇게 검사하면 점마다 시도 이름이 붙어요. 위치로 두 표를 잇는 **공간 결합**(spatial join)이에요.'],
    [196, 203, '이제 시도별로 셀 수 있어요. 서울과 전남광주가 5곳씩, 전북이 4곳이고, 대전, 울산, 세종, 충북에는 한 곳도 없어요.'],
    [203, 210, '어떤 점에서 일정한 거리 안쪽을 그린 영역은 **버퍼**(buffer)라고 해요.'],
    [210, 217, '평사리에서 반지름 50킬로미터 버퍼를 그리면 화개장터, 구례, 남원, 벌교까지 5곳이 들어와요. 지리산과 섬진강 둘레예요.'],

    [217.4, 224, '센 값을 지도에 칠해 볼까요? 지역을 값에 따라 색으로 칠한 지도를 **단계구분도**(choropleth)라고 해요.'],
    [224, 231, '개수로 칠하면 서울과 전남광주가 가장 진해요. 그런데 넓은 지역일수록 점이 많이 들어가기 쉬워요.'],
    [231, 238, '그래서 넓이로 나눠 봐요. 1,000제곱킬로미터에 몇 곳인지로 바꾸면 그림이 달라져요.'],
    [238, 245, '좁은 서울은 훨씬 진해지고, 넓은 전남광주와 전북은 옅어져요. 부산과 인천이 그 자리에 올라와요.'],
    [245, 252, '이렇게 넓이나 인구로 나누는 일을 **정규화**라고 해요. 무엇으로 나누느냐에 따라 지도가 하는 말이 달라져요.'],
    [252, 259, '색의 단계를 어디서 끊느냐도 중요해요. 같은 값을 등간격으로 끊으면 서울 말고는 거의 다 가장 옅은 색이 돼요.'],

    [259.4, 266, '경계에 얽매이지 않고 점 자체의 모양을 볼 수도 있어요. 먼저 모든 점의 평균 자리, **평균 중심**이에요.'],
    [266, 273, '서른 곳의 평균 중심은 대전 남쪽에 있어요. 정작 그 둘레에는 배경지가 없어요. 평균이 늘 대표는 아니에요.'],
    [273, 280, '점마다 둥근 언덕을 하나씩 쌓아 더하면 점이 몰린 곳이 높아져요. **커널 밀도 추정**이에요.'],
    [280, 287, '언덕의 너비인 대역폭을 30킬로미터로 하면 서울과 지리산 둘레, 두 곳이 가장 높이 솟아요.'],
    [287, 294, '대역폭을 넓히면 지도가 뭉개지고, 좁히면 점마다 따로 솟아요. 알맞은 너비는 질문에 따라 달라요.'],

    [294.4, 301, '점들이 서울과 남쪽에 모여 보여요. 정말 모인 걸까요, 우연히도 이렇게 될 수 있을까요?'],
    [301, 308, '견줄 기준이 필요해요. 같은 땅에 점 서른 개를 아무렇게나 뿌려 보는 거예요.'],
    [308, 315, '무작위라고 고르게 퍼지지는 않아요. 군데군데 뭉치고 빈 곳도 생겨요. 이렇게 999번을 뿌렸어요.'],
    [315, 322, '먼저 가장 가까운 이웃까지의 평균 거리예요. 실제는 28킬로미터, 무작위는 평균 34킬로미터예요.'],
    [322, 329, '더 짧긴 하지만, 999번 가운데 78번은 실제보다도 짧았어요. 제주나 춘천처럼 외딴 점이 평균을 끌어올리거든요.'],
    [329, 336, '이번에는 10킬로미터 안에 있는 가까운 짝을 세어 봐요. 실제는 10쌍인데, 무작위는 평균 1.3쌍이고 가장 많아도 7쌍이었어요.'],
    [336, 343, '가까운 거리에서는 뚜렷이 모여 있는 거예요. 무엇을 재느냐에 따라 답이 달라지니, 잰 방법을 함께 밝혀야 해요.'],

    [343.4, 350, '지리학자 토블러는 말했어요. “모든 것은 서로 관련되어 있지만, 가까운 것끼리 더 깊이 관련되어 있다.”'],
    [350, 357, '이웃한 지역끼리 값이 닮은 정도를 **공간 자기상관**이라고 하고, **모란 지수**(Moran\'s I)로 재요.'],
    [357, 364, '진한 칸은 진한 칸끼리, 옅은 칸은 옅은 칸끼리 붙어 있으면 1에 가까워요. 이 무늬는 0.76이에요.'],
    [364, 371, '같은 칸들을 아무렇게나 섞으면 0 근처가 되고, 바둑판처럼 번갈아 놓으면 −1이 돼요.'],
    [371, 378, '진한 칸도 옅은 칸도 18개씩 그대로인데, 놓인 자리만으로 숫자가 달라져요. 보통의 통계는 이 차이를 보지 못해요.'],
    [378, 385, '방언, 선거 결과, 전염병처럼 이웃끼리 닮는 현상을 다룰 때 꼭 확인하는 값이에요.'],

    [385.4, 392, '조심할 점도 있어요. 같은 점을 100킬로미터 격자로 세면 가장 진한 칸이 7곳, 다음 칸이 6곳이에요.'],
    [392, 399, '격자를 옆으로 50킬로미터만 밀어 볼까요? 이번에는 10곳과 4곳이에요. 점은 그대로인데 그림이 달라졌어요.'],
    [399, 406, '나누는 방법에 따라 결과가 달라지는 이 일을 **공간 단위 문제**(MAUP)라고 해요. 행정 구역도 마찬가지예요.'],
    [406, 413, '2026년 7월에 광주와 전남이 합쳐지면서, 시도별로 센 값도 그 전과 달라졌어요. 옛 자료에는 그때의 경계를 써야 해요.'],
    [413, 420, '지도는 데이터가 모인 방식도 보여 줘요. 이 서른 곳은 널리 알려진 작품에서 고른 것이지, 한국 소설 전체가 아니에요.'],
    [420, 427, '장소가 한 점이 아닐 때도 많아요. 「무진기행」의 무진은 지도에 없고, 『토지』의 무대는 평사리에서 간도까지 이어져요.'],

    [427.4, 434, '정리해 볼까요? 지명을 좌표로 바꾸고, 알맞은 좌표계로 옮겨 거리와 넓이를 재요.'],
    [434, 441, '점과 면을 겹쳐 세고, 색으로 칠하고, 밀도와 모임을 무작위와 견줘 확인해요.'],
    [441, 448, '그리고 출처와 기준을 함께 적어요. 파이썬에서는 지오판다스(geopandas)로 이 모든 일을 할 수 있어요.'],
    [448, 455, '아래 놀이터에서 내 장소 목록으로 지도를 만들어 보세요.'],
  ];
  EV.CHAPTERS = CHAPTERS; EV.CAPTIONS = CAPTIONS; EV.END = END;
  EV.POSTER = 284;
  EV.chapterAt = t => { let i = 0; CHAPTERS.forEach((c, k) => { if (t >= c.t) i = k; }); return i; };
  EV.captionAt = t => { const c = CAPTIONS.find(c => t >= c[0] && t < c[1]); return c ? c[2] : ''; };

  // 자막 속 숫자가 계산과 맞는지 확인 (무작위 실험은 EV.verifySim에서 — 처음 그릴 때)
  (function verify() {
    const warn = m => console.warn('공간 분석 영상: ' + m);
    const short = i => SIDO[i].short, cnt = n => COUNTS[G.sidoIdx(n)];
    if (P.length !== 30 || SIDO.length !== 16) warn('배경지 30곳 / 시도 16개가 아님');
    if (G.JOIN.outside || G.JOIN.of.some(o => o.snapped)) warn('시도 경계 밖에 떨어진 배경지가 있음');
    if (f2(BP.lat) !== '37.61' || f2(BP.lon) !== '128.37') warn('봉평 좌표가 자막과 다름');
    if (f0(G.lonKm(0)) !== '111' || f0(G.lonKm(JN.lat)) !== '88' || f1(G.latKm() / 100) !== '1.1') warn('경도 1도의 길이가 자막과 다름');
    if (f1(G.mercScale(60)) !== '2.0') warn('메르카토르 배율이 자막과 다름');
    if (f0(Math.abs(IC.lon - BP.lon) * 111) !== '195' || f0(G.haversine(IC, BP)) !== '155') warn('인천–봉평 거리가 자막과 다름');
    if (f0(G.haversine(SL, PS)) !== '295' || Math.abs(G.haversine(SL, PS) - G.planar(SL, PS)) >= 1) warn('실레마을–평사리 거리가 자막과 다름');
    if (P[NN[PS.i].j] !== HG || f1(NN[PS.i].km) !== '6.6') warn('평사리의 가장 가까운 이웃이 자막과 다름');
    if (CROSS(BP, GW).length !== 1 || CROSS(SN, GW).length !== 2) warn('반직선 검사 예시가 그림과 다름');
    if (cnt('서울') !== 5 || cnt('전남광주') !== 5 || cnt('전북') !== 4 || Math.max.apply(null, COUNTS) !== 5) warn('시도별 개수가 자막과 다름');
    if (SIDO.filter((s, i) => !COUNTS[i]).map(s => s.short).join() !== '대전,울산,세종,충북') warn('한 곳도 없는 시도가 자막과 다름');
    if (BUF.length !== 5 || BUF.map(o => P[o.i].place).sort().join() !== ['하동 화개장터', '구례', '남원 광한루', '남원 노봉마을', '보성 벌교'].sort().join()) warn('평사리 50km 버퍼가 자막과 다름');
    const byD = SIDO.map((s, i) => i).sort((a, b) => DENS[b] - DENS[a]).map(short);
    if (byD.slice(0, 3).join() !== '서울,부산,인천' || byD.indexOf('전남광주') < 5 || byD.indexOf('전북') < 5) warn('넓이로 나눈 순서가 자막과 다름');
    const pos = DENS.filter(v => v > 0), eq = G.breaks(pos, 4, 'equal');
    if (SIDO.filter((s, i) => DENS[i] > 0 && G.classOf(DENS[i], eq) > 0).map(s => s.short).join() !== '서울,부산') warn('등간격 단계가 자막과 다름');
    if (short(G.sidoAtXY(MC.x, MC.y)) !== '충남' || MC.lat > 36.35 || Math.abs(MC.lon - 127.38) > 0.2 || MC_NEAR.km < 50) warn('평균 중심이 자막과 다름');
    const pk = PEAKS.map(p => short(G.sidoAtXY(p.x, p.y)));
    if (pk[0] !== '서울' || pk[1] !== '전남광주') warn('밀도 봉우리가 자막과 다름');
    if (f2(MORAN.cluster) !== '0.76' || Math.abs(MORAN.random) > 0.05 || f2(MORAN.check) !== '−1.00') warn('모란 지수가 자막과 다름');
    if (PAT_CLUSTER.filter(Boolean).length !== 18 || PAT_CHECK.filter(Boolean).length !== 18) warn('무늬의 진한 칸이 18개가 아님');
    const a = quad(100, 0).top, b = quad(100, 50).top;
    if (a.join() !== '7,6' || b.join() !== '10,4') warn('격자로 센 값이 자막과 다름');
  })();
  let SIM_OK = false;
  function verifySim() {
    if (SIM_OK) return; SIM_OK = true;
    const e = sim();
    if (f0(e.obsNN) !== '28' || f0(e.meanNN) !== '34' || e.leNN !== 78 || e.obsPairs !== 10 || f1(e.meanPairs) !== '1.3' || e.maxPairs !== 7) console.warn('공간 분석 영상: 무작위 실험 결과가 자막과 다름', e.obsNN, e.meanNN, e.leNN, e.obsPairs, e.meanPairs, e.maxPairs);
  }
  EV.verifySim = verifySim;

  function heading(g, ch) {
    txt(g, `${ch.n} · ${ch.sub}`, 80, 80, { size: 15, weight: 500, fam: FM, color: COL.accent, base: 'alphabetic' });
    txt(g, ch.title, 80, 124, { size: 38, weight: 700, fam: FD, base: 'alphabetic' });
  }
  // 색 단계 범례: 단계마다 칸 하나
  function legendSteps(g, x, y, labels, colors, o = {}) {
    const cw = o.cw || 58;
    labels.forEach((s, k) => {
      rr(g, x + k * cw, y, cw - 4, 12, 3); g.fillStyle = colors[k]; g.fill();
      if (colors[k] === COL.land) { g.strokeStyle = COL.coast; g.lineWidth = 1; g.stroke(); }
      txt(g, s, x + k * cw + (cw - 4) / 2, y + 26, { size: 12, fam: FM, color: COL.muted, align: 'center' });
    });
  }

  /* ---------- 00 들어가며 ---------- */
  function sceneIntro(g, u) {
    const M = mapIn(MB, 8);
    const rows = ['메밀꽃 필 무렵', '토지', '동백꽃', '탁류', '순이 삼촌'].map(G.byTitle), side = ['r', 'r', 'l', 'l', 'r'];
    const x0 = 80, y0 = 170, rh = 46;
    fade(g, ramp(u, 0.4, 0.6), () => {
      panelBox(g, x0, y0, 540, 44 + rows.length * rh + 40);
      txt(g, '작품', x0 + 24, y0 + 26, { size: 14, color: COL.muted }); txt(g, '배경', x0 + 310, y0 + 26, { size: 14, color: COL.muted });
      rows.forEach((p, k) => fade(g, ramp(u, 0.9 + k * 0.45, 0.5), () => {
        const y = y0 + 44 + rh * k + rh / 2;
        txt(g, G.cite(p), x0 + 24, y, { size: 21, weight: 600 });
        txt(g, p.place, x0 + 310, y, { size: 21, weight: 600, color: COL.accent });
      }));
      fade(g, ramp(u, 3.4, 0.5), () => txt(g, `… 모두 ${P.length}편`, x0 + 24, y0 + 44 + rows.length * rh + 18, { size: 15, color: COL.muted }));
    });
    fade(g, S.sel != null ? 1 : ramp(u, 7, 0.9), () => {
      drawLand(g, M);
      drawPlaces(g, M, { alpha: (i, p) => S.sel != null ? 1 : rows.indexOf(p) >= 0 ? ramp(u, 7.6 + rows.indexOf(p) * 0.35, 0.4) : ramp(u, 10 + (i % 10) * 0.12, 0.4), hl: (i, p) => rows.indexOf(p) >= 0 });
      rows.forEach((p, k) => fade(g, ramp(u, 7.8 + k * 0.35, 0.4), () => tag(g, M.of(p), p.place, side[k], { size: 14 })));
    });
    fade(g, ramp(u, 14.4, 0.7), () => {
      txt(g, '공간 분석이 묻는 것', x0, 500, { size: 15, weight: 700, color: COL.accent });
      let x = x0;
      ['어디에 있을까', '얼마나 가까울까', '어떻게 모여 있을까'].forEach((s, k) => fade(g, ramp(u, 14.8 + k * 0.5, 0.5), () => { x += chip(g, s, x, 544, { size: 18 }) + 10; }));
    });
  }

  /* ---------- 01 위도와 경도 ---------- */
  // 지구본 그림(정사 투영): 가운데 (lon0, lat0), 보이는 쪽만
  function ortho(lon, lat, lon0, lat0) {
    const l = (lon - lon0) * RAD, p = lat * RAD, p0 = lat0 * RAD;
    const cosc = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l);
    return [Math.cos(p) * Math.sin(l), Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l), cosc >= 0];
  }
  function globe(g, cx, cy, r, lon0, lat0, o = {}) {
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = '#121B25'; g.fill();
    const path = (pts, color, lw) => {
      g.beginPath(); let pen = false;
      pts.forEach(([lon, lat]) => { const q = ortho(lon, lat, lon0, lat0); if (!q[2]) { pen = false; return; } const x = cx + q[0] * r, y = cy - q[1] * r; if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; });
      g.strokeStyle = color; g.lineWidth = lw; g.stroke();
    };
    const mer = lon => { const a = []; for (let lat = -90; lat <= 90; lat += 5) a.push([lon, lat]); return a; };
    const par = lat => { const a = []; for (let lon = -180; lon <= 180; lon += 5) a.push([lon, lat]); return a; };
    for (let lon = -180; lon < 180; lon += 30) path(mer(lon), COL.faint, 1);
    for (let lat = -60; lat <= 60; lat += 30) path(par(lat), COL.faint, 1);
    G.WORLD.forEach(rg => { const a = []; for (let i = 0; i < rg.length; i += 2) a.push([rg[i], rg[i + 1]]); a.push([rg[0], rg[1]]); path(a, 'rgba(238,242,245,0.42)', 1); });
    if (o.axes) { path(par(0), COL.accent, 2.2); path(mer(0), COL.cool, 2.2); }
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.strokeStyle = COL.line; g.lineWidth = 1.5; g.stroke();
    return (lon, lat) => { const q = ortho(lon, lat, lon0, lat0); return [cx + q[0] * r, cy - q[1] * r, q[2]]; };
  }
  function graticule(g, M, hi) {
    const b = M.box;
    g.save(); g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
    const curve = (fn, color, lw) => { g.beginPath(); for (let k = 0; k <= 40; k++) { const q = fn(k / 40); if (k) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } g.strokeStyle = color; g.lineWidth = lw; g.stroke(); };
    for (let lat = 33; lat <= 38; lat++) { curve(p => M.ll(124 + 8 * p, lat), COL.faint, 1); halo(g, lat + '°', M.ll(124.95, lat)[0], M.ll(124.95, lat)[1] - 9, { size: 12, fam: FM, color: COL.muted, weight: 500 }); }
    for (let lon = 125; lon <= 131; lon++) { curve(p => M.ll(lon, 32.5 + 6.5 * p), COL.faint, 1); if (lon > 125) halo(g, lon + '°', M.ll(lon, 33.02)[0] + 5, M.ll(lon, 33.02)[1], { size: 12, fam: FM, color: COL.muted, weight: 500 }); }
    if (hi) { curve(p => M.ll(124 + 8 * p, hi.lat), COL.accent, 1.8); curve(p => M.ll(hi.lon, 32.5 + 6.5 * p), COL.cool, 1.8); }
    g.restore();
  }
  function sceneCoord(g, u) {
    const M = mapIn(MB, 8), user = S.lat != null;
    const fp = user ? { lat: S.lat, lon: S.lon, xy: G.project(S.lon, S.lat) } : BP;
    drawLand(g, M);
    fade(g, ramp(u, 0.8, 0.8), () => graticule(g, M, u > 3.2 || user ? fp : null));
    drawPlaces(g, M, { alpha: () => 0.55, r: 3.2, sel: false });
    const two = !user && u >= 28;
    fade(g, user ? 1 : ramp(u, 3.2, 0.6) * (two ? 1 - ramp(u, 28, 0.5) * 0.6 : 1), () => { const q = M.of(fp); dot(g, q[0], q[1], 6, COL.accent, true); tag(g, q, user ? '고른 자리' : '봉평', 'r', { size: 15 }); });
    // 위쪽 읽기 카드
    const x0 = 80;
    fade(g, user ? 1 : ramp(u, 3.4, 0.6), () => {
      panelBox(g, x0, 156, 560, 84);
      txt(g, user ? '고른 자리' : '평창 봉평', x0 + 24, 184, { size: 15, color: COL.muted });
      let x = x0 + 24;
      x += txt(g, '위도 ', x, 214, { size: 20, color: COL.soft }); x += txt(g, f2(fp.lat) + '°', x, 214, { size: 26, weight: 700, fam: FM, color: COL.accent }) + 26;
      x += txt(g, '경도 ', x, 214, { size: 20, color: COL.soft }); txt(g, f2(fp.lon) + '°', x, 214, { size: 26, weight: 700, fam: FM, color: COL.cool });
    });
    // 지구본: 적도와 그리니치를 지나는 선
    fade(g, ramp(u, 7.2, 0.8) * (1 - ramp(u, 20.6, 0.6)), () => {
      const pr = globe(g, 220, 408, 132, 66, 18, { axes: true });
      const k = pr(127.5, 36.5); dot(g, k[0], k[1], 4.5, COL.accent, true);
      const e = pr(40, 0), m = pr(0, 38);
      halo(g, '적도 · 위도 0°', e[0] - 4, e[1] + 16, { size: 13, color: COL.accent, align: 'center' });
      halo(g, '경도 0°', m[0] + 8, m[1] - 4, { size: 13, color: COL.cool });
      fade(g, ramp(u, 9, 0.6), () => {
        txt(g, '위도', 396, 322, { size: 17, weight: 700, color: COL.accent }); txt(g, '적도에서 남북으로 잰 각도', 396, 348, { size: 15, color: COL.soft }); txt(g, '−90° ~ 90°', 396, 372, { size: 14, fam: FM, color: COL.muted });
        txt(g, '경도', 396, 420, { size: 17, weight: 700, color: COL.cool }); txt(g, '그리니치를 지나는 선에서', 396, 446, { size: 15, color: COL.soft }); txt(g, '동서로 잰 각도', 396, 468, { size: 15, color: COL.soft }); txt(g, '−180° ~ 180°', 396, 492, { size: 14, fam: FM, color: COL.muted });
      });
    });
    // 소수 자리와 정밀도
    fade(g, ramp(u, 14.4, 0.6) * (1 - ramp(u, 20.6, 0.6)), () => {
      panelBox(g, 384, 300, 256, 216, COL.panel2);
      txt(g, '위도를 어디까지 적나', 404, 326, { size: 14, weight: 700, color: COL.accent });
      [['1°', 1], ['0.1°', 0.1], ['0.01°', 0.01], ['0.0001°', 0.0001]].forEach(([a, d], k) => {
        const y = 364 + k * 38, km = G.latKm() * d;
        txt(g, a, 404, y, { size: 18, fam: FM, weight: 600 });
        txt(g, km >= 1 ? `약 ${km >= 10 ? f0(km) : f1(km)}km` : `약 ${f0(km * 1000)}m`, 620, y, { size: 17, color: k === 2 ? COL.accent : COL.soft, align: 'right', weight: k === 2 ? 700 : 400 });
      });
    });
    // 지오코딩
    fade(g, ramp(u, 21.2, 0.7), () => {
      txt(g, '지오코딩', x0, 290, { size: 15, weight: 700, color: COL.accent });
      const w1 = chip(g, '평창 봉평', x0, 334, { size: 21 });
      arrow(g, x0 + w1 + 12, 334, x0 + w1 + 78, 334, COL.line, 2, 9);
      chip(g, `${f2(BP.lat)}, ${f2(BP.lon)}`, x0 + w1 + 90, 334, { size: 21, stroke: COL.accent });
      txt(g, '지명 · 주소', x0 + 4, 372, { size: 13, color: COL.muted }); txt(g, '좌표 (위도, 경도)', x0 + w1 + 94, 372, { size: 13, color: COL.muted });
    });
    // 같은 이름, 다른 곳
    fade(g, ramp(u, 28.2, 0.7), () => {
      txt(g, '같은 이름, 다른 곳', x0, 430, { size: 15, weight: 700, color: COL.accent });
      const w1 = chip(g, '광주', x0, 492, { size: 21 });
      [[NH, '경기도 광주 · 『남한산성』', 468], [GJ, '전라도 광주 · 『소년이 온다』', 516]].forEach(([p, s, y], k) => fade(g, ramp(u, 29 + k * 0.7, 0.5), () => {
        arrow(g, x0 + w1 + 10, 492, x0 + w1 + 62, y, COL.line, 2, 8);
        txt(g, s, x0 + w1 + 74, y, { size: 17, weight: 600 });
        txt(g, `${f2(p.lat)}, ${f2(p.lon)}`, 640, y, { size: 14, fam: FM, color: COL.muted, align: 'right' });
        const q = M.of(p); dot(g, q[0], q[1], 6, COL.accent, true); tag(g, q, k ? '광주 (전라도)' : '광주 (경기도)', k ? 'l' : 'r', { size: 14 });
      }));
    });
  }

  /* ---------- 02 점 · 선 · 면 ---------- */
  function sceneVector(g, u) {
    const M = mapIn(MB, 8), L = S.layers || { poly: true, line: true, point: true };
    const aPoly = S.layers ? (L.poly ? 1 : 0) : 1, aPt = S.layers ? (L.point ? 1 : 0) : ramp(u, 0.6, 0.6), aLine = S.layers ? (L.line ? 1 : 0) : ramp(u, 8, 0.6);
    g.save(); g.globalAlpha *= 0.25 + 0.75 * aPoly;
    drawLand(g, M, { fill: i => i === GW && (u > 9.6 || S.layers) && aPoly ? '#2E4558' : COL.land });
    g.restore();
    if (aPoly && (u > 9.6 || S.layers)) halo(g, '면: 강원', M.cen(GW)[0] + 6, M.cen(GW)[1] - 34, { size: 14, color: COL.soft, align: 'center' });
    fade(g, aPt, () => drawPlaces(g, M, { alpha: () => 0.8, hl: (i, p) => p === BP, hit: true }));
    if (aPt) fade(g, aPt, () => tag(g, M.of(BP), '점: 봉평', 'l', { size: 14 }));
    // 돋보기: 봉평 → 대화 (선)
    fade(g, aLine, () => {
      const c = [MB.x + MB.w - 96, MB.y + 150], R = 80, bp = M.of(BP);
      const mx = (BP.xy[0] + DAEHWA.xy[0]) / 2, my = (BP.xy[1] + DAEHWA.xy[1]) / 2, ext = [mx - 17000, my - 17000, mx + 17000, my + 17000];
      const Z = mapIn({ x: c[0] - R, y: c[1] - R, w: 2 * R, h: 2 * R }, 0, ext);
      line(g, bp, [c[0] - R * 0.82, c[1] + R * 0.58], COL.line, 1.2, [3, 4]);
      g.save(); g.beginPath(); g.arc(c[0], c[1], R, 0, Math.PI * 2); g.clip();
      g.fillStyle = COL.bg; g.fillRect(c[0] - R, c[1] - R, 2 * R, 2 * R);
      drawLand(g, Z, { fill: () => '#22313F' });
      const a = Z.of(BP), b = Z.of(DAEHWA);
      line(g, a, b, COL.cool, 3.5);
      dot(g, a[0], a[1], 6, COL.accent, false); dot(g, b[0], b[1], 4, COL.soft, false);
      halo(g, '봉평', a[0] - 10, a[1] - 14, { size: 13, align: 'right' }); halo(g, '대화', b[0] + 8, b[1] + 14, { size: 13, color: COL.soft });
      g.restore();
      g.beginPath(); g.arc(c[0], c[1], R, 0, Math.PI * 2); g.strokeStyle = COL.line; g.lineWidth = 1.5; g.stroke();
      halo(g, '선: 봉평에서 대화로 가는 밤길', c[0], c[1] + R + 16, { size: 13, color: COL.cool, align: 'center' });
      halo(g, '(두 곳을 곧게 이은 선)', c[0], c[1] + R + 34, { size: 12, color: COL.muted, align: 'center', weight: 500 });
    });
    const x0 = 80, stack = !S.layers && u >= 28;
    // 세 가지 도형
    const kinds = [['점', 'point', '배경지 · 건물 · 사건이 일어난 자리', COL.accent], ['선', 'line', '길 · 강 · 철도 · 여행 경로', COL.cool], ['면', 'polygon', '시도 · 호수 · 옛 나라의 땅', COL.soft]];
    fade(g, 1 - ramp(u, 27.6, 0.5), () => kinds.forEach(([name, en, ex, color], k) => fade(g, ramp(u, 0.8 + k * 0.5, 0.5), () => {
      const y = 186 + k * 60;
      panelBox(g, x0, y - 25, 560, 50, COL.panel);
      g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2.5; g.lineJoin = 'round';
      if (k === 0) { g.beginPath(); g.arc(x0 + 30, y, 6, 0, Math.PI * 2); g.fill(); }
      else if (k === 1) { g.beginPath(); g.moveTo(x0 + 16, y + 8); g.lineTo(x0 + 26, y - 7); g.lineTo(x0 + 35, y + 3); g.lineTo(x0 + 45, y - 8); g.stroke(); }
      else { g.beginPath(); g.moveTo(x0 + 17, y - 6); g.lineTo(x0 + 33, y - 11); g.lineTo(x0 + 45, y); g.lineTo(x0 + 36, y + 11); g.lineTo(x0 + 20, y + 8); g.closePath(); g.globalAlpha *= 0.35; g.fill(); g.globalAlpha /= 0.35; g.stroke(); }
      const w = txt(g, name, x0 + 62, y, { size: 21, weight: 700 });
      txt(g, en, x0 + 70 + w, y + 1, { size: 13, fam: FM, color: COL.muted });
      txt(g, ex, x0 + 180, y, { size: 16, color: COL.soft });
    })));
    // 속성 표
    fade(g, ramp(u, 14.2, 0.7), () => {
      const y = 372, cols = [['작품', G.cite(BP), 0], ['작가', BP.author, 208], ['연도', BP.year, 300], ['위도', f2(BP.lat), 376], ['경도', f2(BP.lon), 462]];
      txt(g, '점 하나 = 표의 한 줄 (속성)', x0, y, { size: 15, weight: 700, color: COL.accent });
      panelBox(g, x0, y + 18, 560, 86, COL.panel2);
      cols.forEach(([h, v, dx]) => { txt(g, h, x0 + 20 + dx, y + 42, { size: 13, color: COL.muted }); txt(g, v, x0 + 20 + dx, y + 76, { size: 17, weight: 600, fam: typeof v === 'number' || /^[\d.]+$/.test(v) ? FM : FB }); });
      line(g, [x0 + 12, y + 58], [x0 + 548, y + 58], COL.faint, 1);
    });
    // GIS
    fade(g, ramp(u, 21.2, 0.7), () => {
      let x = x0; const y = 536;
      x += chip(g, '도형: 어디에', x, y, { size: 18, stroke: COL.accent }) + 12; x += txt(g, '+', x, y, { size: 22, color: COL.muted }) + 12;
      x += chip(g, '속성: 무엇이', x, y, { size: 18, stroke: COL.cool }) + 12; x += txt(g, '=', x, y, { size: 22, color: COL.muted }) + 12;
      chip(g, 'GIS 데이터', x, y, { size: 18, fill: COL.accent, color: '#2A1700' });
    });
    // 레이어: 종류별로 한 장씩
    fade(g, stack ? ramp(u, 28.2, 0.7) : 0, () => {
      [['점 레이어 · 배경지', COL.accent], ['선 레이어 · 길', COL.cool], ['면 레이어 · 시도', COL.soft]].forEach(([s, color], k) => {
        const y = 176 + k * 60 - (1 - ramp(u, 28.4 + k * 0.4, 0.6)) * 14, sk = 34;
        g.beginPath(); g.moveTo(x0 + sk, y - 22); g.lineTo(x0 + 330 + sk, y - 22); g.lineTo(x0 + 330, y + 22); g.lineTo(x0, y + 22); g.closePath();
        g.fillStyle = 'rgba(32,43,55,0.92)'; g.fill(); g.strokeStyle = color; g.lineWidth = 1.6; g.stroke();
        txt(g, s, x0 + 392, y, { size: 18, weight: 600, color });
      });
      txt(g, '겹쳐서 한 장의 지도로', x0 + 392, 176 + 3 * 60 - 14, { size: 14, color: COL.muted });
    });
  }

  /* ---------- 03 둥근 지구를 펴기 ---------- */
  // 세계 지도: m = 0이면 위도 · 경도를 그대로(플레이트 카레), m = 1이면 메르카토르
  function worldMap(g, m, cx, cy, o = {}) {
    const L = lerp(90, 80, m), sc = lerp(2.36, 1.56, m);
    const pw = (lon, lat) => { const la = clamp(lat, -L, L); return [cx + lon * sc, cy - lerp(la, G.mercY(la) / RAD, m) * sc]; };
    const top = pw(0, L)[1], bot = pw(0, -L)[1];
    g.fillStyle = '#121B25'; g.fillRect(cx - 180 * sc, top, 360 * sc, bot - top);
    g.beginPath();
    G.WORLD.forEach(rg => { for (let i = 0; i < rg.length; i += 2) { const q = pw(rg[i], rg[i + 1]); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); } g.closePath(); });
    g.fillStyle = '#2A3A4A'; g.fill(); g.strokeStyle = 'rgba(238,242,245,0.34)'; g.lineWidth = 0.8; g.stroke();
    g.strokeStyle = COL.faint; g.lineWidth = 1;
    for (let lon = -180; lon <= 180; lon += 30) { g.beginPath(); g.moveTo(pw(lon, 0)[0], top); g.lineTo(pw(lon, 0)[0], bot); g.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const y = pw(0, lat)[1]; g.strokeStyle = COL.faint; g.lineWidth = 1; g.beginPath(); g.moveTo(cx - 180 * sc, y); g.lineTo(cx + 180 * sc, y); g.stroke(); if (o.labels !== false) halo(g, lat + '°', cx - 180 * sc + 6, y - 9, { size: 12, fam: FM, color: COL.muted, weight: 500 }); }
    g.strokeStyle = COL.line; g.lineWidth = 1.2; g.strokeRect(cx - 180 * sc, top, 360 * sc, bot - top);
    return { pw, sc, top, bot };
  }
  // 지구 위에서 반지름이 같은 원(km)을 지도에 옮긴 것 — 투영이 크기와 모양을 어떻게 바꾸는지 보여 줌
  function capCircle(lon0, lat0, km) {
    const d = km / G.R, p0 = lat0 * RAD, out = [];
    for (let k = 0; k <= 36; k++) { const b = k / 36 * 2 * Math.PI, p = Math.asin(Math.sin(p0) * Math.cos(d) + Math.cos(p0) * Math.sin(d) * Math.cos(b)); out.push([lon0 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p0), Math.cos(d) - Math.sin(p0) * Math.sin(p)) / RAD, p / RAD]); }
    return out;
  }
  const KOREA_LL = (() => { let b = [Infinity, Infinity, -Infinity, -Infinity]; SIDO.forEach(s => s.ll.forEach(p => { const r = p[0]; for (let i = 0; i < r.length; i += 2) b = [Math.min(b[0], r[i]), Math.min(b[1], r[i + 1]), Math.max(b[2], r[i]), Math.max(b[3], r[i + 1])]; })); return b; })();
  function koreaRaw(g, box) {          // 위도 · 경도를 그대로 가로세로에 놓은 한국
    const b = KOREA_LL, s = Math.min(box.w / (b[2] - b[0]), box.h / (b[3] - b[1])), ox = box.x + box.w / 2, oy = box.y + box.h / 2, cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
    g.beginPath();
    SIDO.forEach(sd => sd.ll.forEach(p => { const r = p[0]; for (let i = 0; i < r.length; i += 2) { const x = ox + (r[i] - cx) * s, y = oy - (r[i + 1] - cy) * s; if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); }));
    g.fillStyle = '#2A3A4A'; g.fill();
  }
  function sceneProj(g, u) {
    const user = S.mix != null, cx = 640, cy = 372;
    const m = user ? S.mix : ramp(u, 21.6, 2.6), phaseA = user ? 0 : 1 - ramp(u, 6.4, 0.8), kor = user ? 0 : ramp(u, 42.2, 0.9);
    // 지구본
    fade(g, phaseA, () => {
      globe(g, 320, 356, 182, 96 + u * 5, 24);
      arrow(g, 548, 356, 650, 356, COL.line, 2.5, 12);
      txt(g, '투영', 599, 330, { size: 16, weight: 700, color: COL.accent, align: 'center' });
      g.save(); g.translate(690, 234); g.scale(0.5, 0.5); worldMap(g, 0, 450, 244, { labels: false }); g.restore();
      txt(g, '둥근 지구', 320, 562, { size: 15, color: COL.muted, align: 'center' }); txt(g, '평평한 지도', 915, 490, { size: 15, color: COL.muted, align: 'center' });
    });
    fade(g, (1 - phaseA) * (1 - kor), () => {
      const wm = worldMap(g, m, cx, cy);
      // 반지름 600km의 원들
      fade(g, user ? 1 : ramp(u, 23, 1), () => [0, 30, 60].forEach(lat => [-120, -60, 0, 60, 120].forEach(lon => {
        g.beginPath(); capCircle(lon, lat, 600).forEach((q, k) => { const z = wm.pw(q[0], q[1]); if (k) g.lineTo(z[0], z[1]); else g.moveTo(z[0], z[1]); }); g.closePath();
        g.fillStyle = 'rgba(255,180,94,0.30)'; g.fill(); g.strokeStyle = COL.accent; g.lineWidth = 1.3; g.stroke();
      })));
      const k = wm.pw(127.5, 36.5); dot(g, k[0], k[1], 3.5, COL.cool, false);
      fade(g, user ? 1 : ramp(u, 28.4, 0.6) * (1 - ramp(u, 34.6, 0.5)), () => {
        const gr = wm.pw(-42, 73), af = wm.pw(20, 6);
        halo(g, '그린란드', gr[0], gr[1], { size: 14, align: 'center' }); halo(g, '아프리카', af[0], af[1], { size: 14, align: 'center' });
      });
    });
    const title = (s, a) => fade(g, a, () => txt(g, s, 1200, 124, { size: 15, weight: 600, color: COL.soft, align: 'right', base: 'alphabetic' }));
    if (user) title(m < 0.02 ? '위도 · 경도를 그대로 (플레이트 카레 도법)' : m > 0.98 ? '메르카토르 도법' : `두 도법 사이 (${Math.round(m * 100)}%)`, 1);
    else { title('위도 · 경도를 그대로 가로세로에 (플레이트 카레 도법)', ramp(u, 7.2, 0.6) * (1 - ramp(u, 21.2, 0.5))); title('메르카토르 도법', ramp(u, 22.4, 0.6) * (1 - kor)); }
    if (user) {
      fade(g, 1, () => { panelBox(g, 880, 476, 320, 100, 'rgba(23,32,42,0.94)'); txt(g, '주황색 원은 모두 반지름 600km', 900, 504, { size: 14, color: COL.accent, weight: 700 }); txt(g, '지구 위에서는 크기가 같아요.', 900, 530, { size: 14, color: COL.soft }); txt(g, '지도에서 달라 보이면 왜곡이에요.', 900, 554, { size: 14, color: COL.soft }); });
      return;
    }
    // 경도 1도의 길이
    fade(g, ramp(u, 14.2, 0.7) * (1 - ramp(u, 20.8, 0.5)), () => {
      panelBox(g, 846, 392, 354, 184, 'rgba(23,32,42,0.95)');
      txt(g, '경도 1°의 길이', 866, 418, { size: 14, weight: 700, color: COL.accent });
      [['적도', 0], ['서울의 위도', JN.lat], ['위도 60°', 60]].forEach(([s, lat], k) => {
        const y = 452 + k * 40, km = G.lonKm(lat);
        txt(g, s, 866, y, { size: 15, color: COL.soft });
        rr(g, 966, y - 7, 150 * km / G.lonKm(0) * ramp(u, 14.6 + k * 0.4, 0.8), 14, 4); g.fillStyle = k === 1 ? COL.accent : '#5B6C7C'; g.fill();
        txt(g, `${f0(km)}km`, 1184, y, { size: 16, fam: FM, weight: 600, align: 'right', color: k === 1 ? COL.accent : COL.text });
      });
      panelBox(g, 80, 392, 300, 184, 'rgba(23,32,42,0.95)');
      txt(g, '그대로 놓은 한국', 160, 418, { size: 13, color: COL.muted, align: 'center' }); txt(g, '제 모양의 한국', 304, 418, { size: 13, color: COL.muted, align: 'center' });
      koreaRaw(g, { x: 96, y: 434, w: 132, h: 128 });
      const Z = mapIn({ x: 244, y: 434, w: 120, h: 128 }, 0); drawLand(g, Z, { fill: () => '#2A3A4A', stroke: false });
    });
    // 메르카토르의 배율
    fade(g, ramp(u, 28.6, 0.7) * (1 - ramp(u, 34.6, 0.5)), () => {
      panelBox(g, 880, 440, 320, 136, 'rgba(23,32,42,0.95)');
      txt(g, '메르카토르에서 늘어나는 정도', 900, 466, { size: 14, weight: 700, color: COL.accent });
      [[0, 498], [60, 530], [75, 558]].forEach(([lat, y]) => { const k = G.mercScale(lat); txt(g, `위도 ${lat}°`, 900, y, { size: 15, color: COL.soft }); txt(g, `길이 ${f1(k)}배 · 넓이 ${f1(k * k)}배`, 1184, y, { size: 15, fam: FB, weight: lat === 60 ? 700 : 400, color: lat === 60 ? COL.accent : COL.text, align: 'right' }); });
    });
    // 한꺼번에 지킬 수는 없다
    fade(g, ramp(u, 35.2, 0.7) * (1 - kor), () => {
      panelBox(g, 370, 488, 540, 88, 'rgba(23,32,42,0.96)');
      let x = 394; ['모양', '넓이', '거리'].forEach(s => { x += chip(g, s, x, 518, { size: 18, stroke: COL.accent }) + 10; });
      txt(g, '셋을 한꺼번에 지키는 투영은 없어요', x + 8, 518, { size: 17, weight: 600 });
      txt(g, '지역과 목적에 맞는 좌표계를 골라요. 좌표계에는 EPSG 번호가 붙어 있어요.', 394, 556, { size: 14, color: COL.muted });
    });
    // 한국의 미터 좌표계
    fade(g, kor, () => {
      const Z = mapIn({ x: 420, y: 150, w: 440, h: 440 }, 6);
      g.strokeStyle = 'rgba(111,211,242,0.22)'; g.lineWidth = 1;
      for (let e = 700; e <= 1400; e += 100) { const a = Z.pt(e * 1000, 1450000), b = Z.pt(e * 1000, 2100000); if (a[0] < 430 || a[0] > 850) continue; g.beginPath(); g.moveTo(a[0], 156); g.lineTo(b[0], 584); g.stroke(); txt(g, `${e}km`, a[0], 600, { size: 12, fam: FM, color: COL.cool, align: 'center' }); }
      for (let n = 1500; n <= 2100; n += 100) { const a = Z.pt(700000, n * 1000); if (a[1] < 160 || a[1] > 584) continue; g.beginPath(); g.moveTo(428, a[1]); g.lineTo(852, a[1]); g.stroke(); txt(g, `${n}km`, 420, a[1], { size: 12, fam: FM, color: COL.cool, align: 'right' }); }
      drawLand(g, Z, { fill: () => '#22313F' });
      panelBox(g, 890, 200, 310, 190, COL.panel);
      txt(g, 'EPSG:5179', 912, 234, { size: 24, weight: 700, fam: FM, color: COL.accent });
      [['단위', '미터'], ['가운데 경선', `동경 ${G.TM.lon0}°`], ['서울 종로', `${f0(JN.xy[0] / 1000)}km, ${f0(JN.xy[1] / 1000)}km`]].forEach(([a, b], k) => { txt(g, a, 912, 278 + k * 34, { size: 15, color: COL.muted }); txt(g, b, 1180, 278 + k * 34, { size: 16, weight: 600, align: 'right' }); });
      txt(g, '가로세로 눈금이 그대로 거리', 912, 412, { size: 14, color: COL.soft });
      const a = Z.pt(1100000, 1500000), b = Z.pt(1200000, 1500000); line(g, a, b, COL.text, 3); txt(g, '100km', (a[0] + b[0]) / 2, a[1] - 12, { size: 13, fam: FM, align: 'center' });
    });
  }

  /* ---------- 04 거리 재기 ---------- */
  function pairLine(g, M, a, b, label, la, lb, sa = 'l', sb = 'r') {
    const p = M.of(a), q = M.of(b);
    line(g, p, q, COL.accent, 2.6);
    dot(g, p[0], p[1], 5.5, COL.accent, true); dot(g, q[0], q[1], 5.5, COL.accent, true);
    if (la) tag(g, p, la, sa, { size: 14 }); if (lb) tag(g, q, lb, sb, { size: 14 });
    if (label) halo(g, label, (p[0] + q[0]) / 2 + 10, (p[1] + q[1]) / 2 - 12, { size: 17, weight: 700, fam: FM, color: COL.accent, hw: 5 });
  }
  const lastWord = p => p.place.split(' ').slice(-1)[0];
  function sceneDist(g, u) {
    const M = mapIn(MB, 8), x0 = 80, user = S.da != null && S.db != null && S.da !== S.db;
    drawLand(g, M);
    if (user) {
      const a = P[S.da], b = P[S.db], hv = G.haversine(a, b), pn = G.planar(a, b);
      drawPlaces(g, M, { alpha: () => 0.5, r: 3.2, sel: false });
      pairLine(g, M, a, b, `${f1(hv)}km`, lastWord(a), lastWord(b), M.of(a)[0] < M.of(b)[0] ? 'l' : 'r', M.of(a)[0] < M.of(b)[0] ? 'r' : 'l');
      panelBox(g, x0, 160, 560, 216);
      txt(g, `${a.place} → ${b.place}`, x0 + 24, 192, { size: 19, weight: 700 });
      [['대원 거리 (하버사인)', `${f1(hv)}km`, COL.accent], ['평면 거리 (EPSG:5179)', `${f1(pn)}km`, COL.text], ['각도를 그대로 쓴 값 (× 111)', `${f1(G.naive(a, b))}km`, COL.no]].forEach(([s, v, c], k) => { txt(g, s, x0 + 24, 240 + k * 44, { size: 16, color: COL.soft }); txt(g, v, x0 + 536, 240 + k * 44, { size: 22, weight: 700, fam: FM, color: c, align: 'right' }); });
      return;
    }
    const nnA = ramp(u, 28.2, 0.8);
    fade(g, nnA, () => NN.forEach((o, i) => line(g, M.of(P[i]), M.of(P[o.j]), 'rgba(111,211,242,0.75)', 1.5)));
    drawPlaces(g, M, { alpha: () => 0.75, r: 3.6 });
    fade(g, ramp(u, 0.6, 0.6) * (1 - ramp(u, 13.4, 0.6)), () => pairLine(g, M, IC, BP, `${f0(G.haversine(IC, BP))}km`, '인천', '봉평', 'l', 'r'));
    fade(g, ramp(u, 14.2, 0.6) * (1 - ramp(u, 27.6, 0.6)), () => pairLine(g, M, SL, PS, `${f0(G.haversine(SL, PS))}km`, '실레마을', '평사리', 'r', 'r'));
    fade(g, nnA, () => { const p = M.of(PS), q = M.of(HG); line(g, p, q, COL.accent, 3); dot(g, p[0], p[1], 5, COL.accent, true); dot(g, q[0], q[1], 5, COL.accent, true); tag(g, p, `평사리 – 화개장터 ${f1(NN[PS.i].km)}km`, 'r', { size: 14, color: COL.accent }); });
    // 각도를 그대로 쓰면
    const dlon = Math.abs(IC.lon - BP.lon);
    fade(g, ramp(u, 0.8, 0.6) * (1 - ramp(u, 13.6, 0.5)), () => {
      panelBox(g, x0, 160, 560, 150);
      txt(g, '인천 차이나타운 → 평창 봉평', x0 + 24, 188, { size: 15, color: COL.muted });
      fade(g, ramp(u, 1.6, 0.5), () => { txt(g, `경도 차이 ${f2(dlon)}° × 111km = ${f0(dlon * 111)}km`, x0 + 24, 226, { size: 20, fam: FB, weight: 600 }); fade(g, ramp(u, 4.2, 0.4), () => mark(g, false, x0 + 520, 226, 11)); });
      fade(g, ramp(u, 4.6, 0.5), () => { txt(g, `실제 거리 ${f0(G.haversine(IC, BP))}km`, x0 + 24, 268, { size: 20, weight: 700, color: COL.accent }); mark(g, true, x0 + 520, 268, 11); txt(g, `이 위도에서 경도 1°는 약 ${f0(G.lonKm(IC.lat))}km`, x0 + 250, 269, { size: 14, color: COL.muted }); });
    });
    // 하버사인 공식
    fade(g, ramp(u, 7.4, 0.7) * (1 - ramp(u, 27.6, 0.6)), () => {
      panelBox(g, x0, 328, 560, 142, COL.panel2);
      txt(g, '대원 거리 (하버사인 공식)', x0 + 24, 356, { size: 15, weight: 700, color: COL.accent });
      txt(g, 'a = sin²(위도 차 ÷ 2) + cos(위도₁) · cos(위도₂) · sin²(경도 차 ÷ 2)', x0 + 24, 394, { size: 15, fam: FB, color: COL.soft });
      txt(g, '거리 = 2 × 지구 반지름 × asin(√a)', x0 + 24, 424, { size: 15, color: COL.soft });
      txt(g, `지구 반지름 ${f0(G.R).replace(/(\d)(\d{3})$/, '$1,$2')}km`, x0 + 24, 452, { size: 14, color: COL.muted });
    });
    // 실레마을 → 평사리
    fade(g, ramp(u, 14.4, 0.6) * (1 - ramp(u, 27.6, 0.6)), () => {
      const hv = G.haversine(SL, PS), pn = G.planar(SL, PS);
      panelBox(g, x0, 160, 560, 150);
      txt(g, '춘천 실레마을 → 하동 평사리', x0 + 24, 188, { size: 15, color: COL.muted });
      txt(g, '대원 거리', x0 + 24, 228, { size: 18, color: COL.soft }); txt(g, `${f1(hv)}km`, x0 + 536, 228, { size: 26, weight: 700, fam: FM, color: COL.accent, align: 'right' });
      fade(g, ramp(u, 21.2, 0.6), () => { txt(g, '평면 거리 (EPSG:5179)', x0 + 24, 272, { size: 18, color: COL.soft }); txt(g, `${f1(pn)}km`, x0 + 536, 272, { size: 26, weight: 700, fam: FM, align: 'right' }); txt(g, `차이 ${f1(Math.abs(hv - pn))}km`, x0 + 536, 300, { size: 13, color: COL.muted, align: 'right' }); });
    });
    // 가장 가까운 이웃
    fade(g, nnA, () => {
      panelBox(g, x0, 160, 560, 232);
      txt(g, '점마다 가장 가까운 이웃', x0 + 24, 188, { size: 15, weight: 700, color: COL.accent });
      [PS, JN, SL, pl('제주 북촌리')].forEach((p, k) => {
        const o = NN[p.i], y = 232 + k * 40;
        txt(g, p.place, x0 + 24, y, { size: 17, weight: 600 }); arrow(g, x0 + 196, y, x0 + 236, y, COL.line, 1.6, 8);
        txt(g, P[o.j].place, x0 + 250, y, { size: 17, color: COL.soft }); txt(g, `${f1(o.km)}km`, x0 + 536, y, { size: 18, fam: FM, weight: 600, align: 'right', color: k ? COL.text : COL.accent });
      });
    });
  }

  /* ---------- 05 겹쳐 보기 ---------- */
  function sceneJoin(g, u) {
    const M = mapIn(MB, 8), x0 = 80;
    const userS = S.sido != null, userB = S.buf != null || S.bufc != null, user = userS || userB;
    const bc = S.bufc != null ? P[S.bufc] : PS, br = S.buf != null ? S.buf : 50;
    const cntA = user ? 0 : ramp(u, 21.4, 0.8) * (1 - ramp(u, 28, 0.6)), bufA = userB ? 1 : userS ? 0 : ramp(u, 28.6, 0.8);
    drawLand(g, M, { fill: i => userS ? (i === S.sido ? '#3A5266' : COL.land) : cntA > 0.01 && COUNTS[i] ? seq(0.25 + 0.75 * COUNTS[i] / 5 * cntA) : COL.land });
    const inside = G.within(P, bc, br), inSet = {}; inside.forEach(o => { inSet[o.i] = o.km; });
    fade(g, bufA, () => { circleAt(g, M, bc.xy, br); g.fillStyle = 'rgba(111,211,242,0.14)'; g.fill(); g.strokeStyle = COL.cool; g.lineWidth = 1.6; g.stroke(); });
    drawPlaces(g, M, { alpha: (i, p) => userS ? (p.sido === S.sido ? 1 : 0.3) : 0.85, r: 3.8, hl: (i, p) => (!user && u < 14 && p === BP) || (bufA > 0.5 && (p === bc || inSet[i] != null)), color: (i, p) => bufA > 0.5 && p === bc ? COL.cool : COL.accent });
    if (userS) halo(g, `${SIDO[S.sido].short} ${COUNTS[S.sido]}곳`, M.cen(S.sido)[0], M.cen(S.sido)[1], { size: 15, align: 'center', color: COL.text });
    fade(g, user ? 0 : ramp(u, 1.2, 0.5) * (1 - ramp(u, 13.4, 0.6)), () => tag(g, M.of(BP), '봉평은 어느 시도?', 'r', { size: 14 }));
    fade(g, cntA, () => SIDO.forEach((s, i) => { if (COUNTS[i]) halo(g, COUNTS[i], M.cen(i)[0], M.cen(i)[1], { size: 14, fam: FM, align: 'center', weight: 700 }); }));
    if (userS) {                                        // 고른 시도 안의 작품
      const list = P.filter(p => p.sido === S.sido);
      panelBox(g, x0, 160, 560, 64 + Math.max(1, list.length) * 34);
      txt(g, `${SIDO[S.sido].name} 안의 배경지 ${list.length}곳`, x0 + 24, 190, { size: 17, weight: 700, color: COL.accent });
      if (!list.length) txt(g, '이 목록에는 한 곳도 없어요.', x0 + 24, 232, { size: 16, color: COL.muted });
      list.forEach((p, k) => { txt(g, G.cite(p), x0 + 24, 232 + k * 34, { size: 17, weight: 600 }); txt(g, p.place, x0 + 536, 232 + k * 34, { size: 15, color: COL.soft, align: 'right' }); });
      return;
    }
    // 반직선 검사: 강원을 크게
    fade(g, user ? 0 : ramp(u, 7.2, 0.7) * (1 - ramp(u, 13.6, 0.6)), () => {
      const ZB = { x: x0, y: 156, w: 580, h: 424 }, gb = SIDO[GW].box, ext = [SN.xy[0] - 34000, gb[1] - 8000, gb[2] + 12000, gb[3] + 8000], Z = mapIn(ZB, 8, ext);
      panelBox(g, ZB.x, ZB.y, ZB.w, ZB.h, '#111922');
      g.save(); rr(g, ZB.x, ZB.y, ZB.w, ZB.h, 12); g.clip();
      drawLand(g, Z, { fill: i => i === GW ? '#2E4558' : COL.land });
      halo(g, '강원', Z.cen(GW)[0] + 30, Z.cen(GW)[1] - 60, { size: 17, color: COL.soft, align: 'center' });
      [[BP, 8, '봉평', 't'], [SN, 10.4, '성남', 'b']].forEach(([p, t0, name, side]) => {
        const xs = CROSS(p, GW), prog = ramp(u, t0, 1.8), xe = lerp(p.xy[0], ext[2], prog), a = Z.of(p), b = Z.pt(xe, p.xy[1]);
        fade(g, ramp(u, t0 - 0.4, 0.4), () => {
          line(g, a, b, COL.cool, 2, [6, 5]);
          const hit = xs.filter(x => x <= xe);
          hit.forEach((x, k) => { const q = Z.pt(x, p.xy[1]); g.beginPath(); g.arc(q[0], q[1], 7, 0, Math.PI * 2); g.fillStyle = COL.bg; g.fill(); g.strokeStyle = COL.cool; g.lineWidth = 2; g.stroke(); txt(g, k + 1, q[0], q[1] + 0.5, { size: 11, fam: FM, weight: 700, color: COL.cool, align: 'center' }); });
          dot(g, a[0], a[1], 6, COL.accent, true); tag(g, a, name, side, { size: 14 });
          if (prog > 0.97) { const inn = xs.length % 2 === 1; halo(g, `경계와 ${xs.length}번 만남 → ${inn ? '안' : '밖'}`, a[0] + 16, a[1] + (side === 't' ? 26 : -26), { size: 15, color: inn ? COL.ok : COL.no, weight: 700 }); }
        });
      });
      g.restore();
    });
    // 공간 결합: 점마다 시도 이름이 붙음
    fade(g, user ? 0 : ramp(u, 14.2, 0.7) * (1 - ramp(u, 20.8, 0.5)), () => {
      panelBox(g, x0, 160, 560, 268);
      txt(g, '공간 결합', x0 + 24, 190, { size: 15, weight: 700, color: COL.accent });
      txt(g, '배경지 (점)', x0 + 24, 226, { size: 13, color: COL.muted }); txt(g, '위도, 경도', x0 + 220, 226, { size: 13, color: COL.muted }); txt(g, '시도 (면에서 가져옴)', x0 + 380, 226, { size: 13, color: COL.muted });
      [BP, JN, PS, GJ].forEach((p, k) => {
        const y = 266 + k * 42;
        txt(g, p.place, x0 + 24, y, { size: 18, weight: 600 }); txt(g, `${f2(p.lat)}, ${f2(p.lon)}`, x0 + 220, y, { size: 15, fam: FM, color: COL.soft });
        fade(g, ramp(u, 15.4 + k * 0.6, 0.5), () => { arrow(g, x0 + 338, y, x0 + 370, y, COL.line, 1.6, 8); txt(g, SIDO[p.sido].short, x0 + 384, y, { size: 18, weight: 700, color: COL.accent }); });
      });
    });
    // 시도별 개수
    fade(g, cntA, () => {
      const order = SIDO.map((s, i) => i).sort((a, b) => COUNTS[b] - COUNTS[a] || a - b);
      txt(g, '시도별 배경지 수', x0, 160, { size: 15, weight: 700, color: COL.accent });
      order.forEach((i, k) => {
        const y = 190 + k * 25, a = ramp(u, 21.6 + k * 0.1, 0.5);
        txt(g, SIDO[i].short, x0, y, { size: 15, color: COUNTS[i] ? COL.text : COL.muted, weight: COUNTS[i] ? 600 : 400 });
        if (COUNTS[i]) { rr(g, x0 + 96, y - 8, 70 * COUNTS[i] * a, 16, 4); g.fillStyle = seq(0.25 + 0.75 * COUNTS[i] / 5); g.fill(); }
        txt(g, COUNTS[i], x0 + 106 + 70 * COUNTS[i] * a, y + 1, { size: 15, fam: FM, weight: 600, color: COUNTS[i] ? COL.text : COL.dim });
      });
    });
    // 버퍼: 가운데 점 둘레를 크게
    fade(g, bufA, () => {
      const ZB = { x: x0, y: 156, w: 380, h: 424 }, half = Math.max(br * 1.75, 60) * 1000, ext = [bc.xy[0] - half * 0.9, bc.xy[1] - half, bc.xy[0] + half * 0.9, bc.xy[1] + half], Z = mapIn(ZB, 0, ext);
      panelBox(g, ZB.x, ZB.y, ZB.w, ZB.h, '#111922');
      g.save(); rr(g, ZB.x, ZB.y, ZB.w, ZB.h, 12); g.clip();
      drawLand(g, Z);
      const grow = userB ? 1 : ramp(u, 29.2, 1.6);
      circleAt(g, Z, bc.xy, br * grow); g.fillStyle = 'rgba(111,211,242,0.13)'; g.fill(); g.strokeStyle = COL.cool; g.lineWidth = 2; g.stroke();
      const c = Z.of(bc); line(g, c, [c[0] + br * grow * Z.km, c[1]], COL.cool, 1.4, [4, 4]); halo(g, `${br}km`, c[0] + br * grow * Z.km / 2, c[1] - 11, { size: 13, fam: FM, color: COL.cool, align: 'center' });
      const tags = [];
      P.forEach((p, i) => { const q = Z.of(p); if (q[0] < ZB.x - 10 || q[0] > ZB.x + ZB.w + 10 || q[1] < ZB.y - 10 || q[1] > ZB.y + ZB.h + 10) return; const inn = inSet[i] != null && inSet[i] <= br * grow; dot(g, q[0], q[1], p === bc ? 6.5 : inn ? 5.5 : 4, p === bc ? COL.cool : inn ? COL.accent : '#7C8894', p === bc || inn); if (p === bc || inn) tags.push({ pt: q, text: lastWord(p), side: p === bc ? 'b' : q[0] < c[0] ? 'l' : 'r', color: p === bc ? COL.cool : COL.text }); });
      placeTags(g, tags.slice(0, 12));
      g.restore();
      const lx = x0 + 400;
      txt(g, `${lastWord(bc)}에서 ${br}km 안`, lx, 176, { size: 15, weight: 700, color: COL.cool });
      txt(g, `${inside.length}곳`, lx, 214, { size: 30, weight: 700, fam: FB });
      inside.slice(0, 9).forEach((o, k) => fade(g, userB ? 1 : ramp(u, 31 + k * 0.5, 0.5), () => { txt(g, lastWord(P[o.i]), lx, 258 + k * 32, { size: 16, weight: 600 }); txt(g, `${f1(o.km)}km`, lx + 200, 258 + k * 32, { size: 14, fam: FM, color: COL.muted, align: 'right' }); }));
      if (inside.length > 9) txt(g, `… 그 밖에 ${inside.length - 9}곳`, lx, 258 + 9 * 32, { size: 14, color: COL.muted });
    });
  }

  /* ---------- 06 색으로 칠하기 ---------- */
  // 0은 따로 두고(빈 땅 색), 0보다 큰 값만 k단계로 나눔
  function classer(values, k, method) {
    const pos = values.filter(v => v > 0), br = G.breaks(pos, k, method);
    return { k, br, of: v => v > 0 ? G.classOf(v, br) : -1, color: c => c < 0 ? COL.land : seq(0.26 + 0.74 * (k === 1 ? 1 : c / (k - 1))), lo: Math.min.apply(null, pos), hi: Math.max.apply(null, pos) };
  }
  EV.classer = classer;
  function choroMap(g, box, values, C, title, o = {}) {
    const M = mapIn(box, 6);
    drawLand(g, M, { fill: i => C.color(C.of(values[i])), stroke: 'rgba(14,20,27,0.95)', lw: 1 });
    txt(g, title, box.x + 4, box.y - 4, { size: 15, weight: 700, color: COL.accent });
    if (o.label) SIDO.forEach((s, i) => { if (values[i] > 0) { const c = M.cen(i); halo(g, o.label(values[i]), c[0], c[1], { size: 12, fam: FM, align: 'center', weight: 600 }); } });
    const fm = o.fmt || f2, edges = [C.lo].concat(C.br, [C.hi]);
    txt(g, '0', box.x + 28, box.y + 150, { size: 12, fam: FM, color: COL.muted }); rr(g, box.x + 6, box.y + 143, 14, 14, 3); g.fillStyle = COL.land; g.fill(); g.strokeStyle = COL.coast; g.lineWidth = 1; g.stroke();
    for (let c = 0; c < C.k; c++) { const y = box.y + 172 + c * 22; rr(g, box.x + 6, y - 7, 14, 14, 3); g.fillStyle = C.color(c); g.fill(); txt(g, `${c ? '' : fm(edges[0])}~${fm(edges[c + 1])}`, box.x + 28, y, { size: 12, fam: FM, color: COL.muted }); }
    return M;
  }
  function sceneChoro(g, u) {
    const user = S.metric != null || S.method != null || S.k != null;
    const metric = S.metric || 'dens', method = S.method || 'quantile', k = S.k || 4;
    const cEq = classer(COUNTS, 4, 'equal'), dEq = classer(DENS, 4, 'equal'), dQ = classer(DENS, 4, 'quantile');
    const swap = user ? 0 : ramp(u, 35.4, 0.9), mName = { equal: '등간격', quantile: '분위수' };
    fade(g, 1 - swap, () => choroMap(g, LB, COUNTS, cEq, '개수 · 등간격', { label: v => v, fmt: f0 }));
    fade(g, swap, () => choroMap(g, LB, DENS, dEq, '넓이로 나눈 값 · 등간격'));
    fade(g, user ? 1 : ramp(u, 14.4, 0.9), () => {
      if (user) { const vals = metric === 'count' ? COUNTS : DENS; choroMap(g, RB, vals, classer(vals, k, method), `${metric === 'count' ? '개수' : '넓이로 나눈 값'} · ${mName[method]} ${k}단계`, metric === 'count' ? { label: v => v, fmt: f0 } : {}); }
      else choroMap(g, RB, DENS, dQ, '넓이로 나눈 값 · 분위수');
    });
    const x = 976, list = (title, vals, fm, a, lx = x) => fade(g, a, () => {
      txt(g, title, lx, 176, { size: 14, weight: 700, color: COL.accent });
      SIDO.map((s, i) => i).sort((p, q) => vals[q] - vals[p] || p - q).slice(0, 6).forEach((i, r) => { txt(g, SIDO[i].short, lx, 212 + r * 30, { size: 16, weight: 600 }); txt(g, fm(vals[i]), lx + 224, 212 + r * 30, { size: 16, fam: FM, align: 'right', color: COL.soft }); });
    });
    if (user) { list(metric === 'count' ? '개수가 많은 순서' : '1,000km²에 몇 곳', metric === 'count' ? COUNTS : DENS, metric === 'count' ? f0 : f2, 1); return; }
    list('개수가 많은 순서', COUNTS, f0, ramp(u, 1, 0.6) * (1 - ramp(u, 14, 0.5)), 580);
    list('1,000km²에 몇 곳', DENS, f2, ramp(u, 14.8, 0.6));
    fade(g, ramp(u, 28.4, 0.7), () => {
      panelBox(g, x - 12, 398, 248, 88, COL.panel2);
      txt(g, '정규화', x, 422, { size: 14, weight: 700, color: COL.accent });
      txt(g, '개수 ÷ 넓이', x, 450, { size: 17, weight: 600 }); txt(g, '개수 ÷ 인구 …', x, 472, { size: 13, color: COL.muted });
    });
    fade(g, ramp(u, 36.4, 0.7), () => { txt(g, '같은 값, 다른 끊기', x, 516, { size: 14, weight: 700, color: COL.accent }); txt(g, '왼쪽: 값의 범위를 똑같이 나눔', x, 540, { size: 13, color: COL.soft }); txt(g, '오른쪽: 지역 수를 똑같이 나눔', x, 560, { size: 13, color: COL.soft }); });
  }

  /* ---------- 07 점의 모양 ---------- */
  function heat(g, M, kd, a) {
    const gr = kd.grid, c = gr.cell * 1000, sz = c * M.s + 0.6, base = g.globalAlpha;
    for (let j = 0; j < gr.ny; j++) for (let i = 0; i < gr.nx; i++) {
      const k = j * gr.nx + i; if (!gr.land[k]) continue;
      const t = kd.v[k] / kd.max; if (t < 0.03) continue;
      const q = M.pt(gr.x0 + i * c, gr.y0 + (j + 1) * c);
      g.globalAlpha = base * a * (0.35 + 0.65 * Math.sqrt(t)); g.fillStyle = seq(Math.sqrt(t)); g.fillRect(q[0], q[1], sz, sz);
    }
    g.globalAlpha = base;
  }
  const hAt = u => u < 28.4 ? 30 : u < 30.4 ? lerp(30, 80, ease((u - 28.4) / 2)) : u < 31 ? 80 : u < 33 ? lerp(80, 12, ease((u - 31) / 2)) : u < 33.6 ? 12 : u < 35 ? lerp(12, 30, ease((u - 33.6) / 1.4)) : 30;
  function sceneDensity(g, u) {
    const M = mapIn(MB, 8), x0 = 80, user = S.h != null, h = user ? S.h : Math.round(hAt(u)), kd = kde(h);
    const kA = user ? 1 : ramp(u, 14.6, 1.6);
    drawLand(g, M);
    fade(g, kA, () => { heat(g, M, kd, 1); g.strokeStyle = 'rgba(238,242,245,0.2)'; g.lineWidth = 0.7; SIDO.forEach((s, i) => g.stroke(M.paths[i])); });
    drawPlaces(g, M, { alpha: () => 0.9, r: kA > 0.5 ? 2.8 : 4, color: () => kA > 0.5 ? '#EEF2F5' : COL.accent });
    if (S.center) {
      const c = M.pt(MC.x, MC.y), cA = user ? 1 : ramp(u, 2.4, 0.6);
      fade(g, cA * (user ? 0.7 : 1 - ramp(u, 14.4, 0.8) * 0.75), () => { g.setLineDash([6, 5]); circleAt(g, M, [MC.x, MC.y], MC.sd * (user ? 1 : ramp(u, 7.4, 1.2))); g.strokeStyle = COL.cool; g.lineWidth = 1.5; g.stroke(); g.setLineDash([]); });
      fade(g, cA, () => { g.strokeStyle = COL.cool; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(c[0] - 9, c[1]); g.lineTo(c[0] + 9, c[1]); g.moveTo(c[0], c[1] - 9); g.lineTo(c[0], c[1] + 9); g.stroke(); if (user || u < 14.4) tag(g, c, '평균 중심', 'r', { size: 14, color: COL.cool, d: 13 }); });
      fade(g, user ? 0 : ramp(u, 9, 0.6) * (1 - ramp(u, 14, 0.5)), () => { const q = M.of(P[MC_NEAR.i]); line(g, c, q, COL.cool, 1.4, [3, 4]); halo(g, `${f0(MC_NEAR.km)}km`, (c[0] + q[0]) / 2 - 6, (c[1] + q[1]) / 2 - 12, { size: 13, fam: FM, color: COL.cool, align: 'right' }); });
    }
    fade(g, user ? (h === 30 ? 1 : 0) : ramp(u, 21.6, 0.6) * (1 - ramp(u, 28, 0.5)), () => PEAKS.slice(0, 2).forEach((p, k) => { const q = M.pt(p.x, p.y); g.beginPath(); g.arc(q[0], q[1], 15, 0, Math.PI * 2); g.strokeStyle = COL.text; g.lineWidth = 1.6; g.stroke(); tag(g, q, k ? '지리산 둘레' : '서울', k ? 'r' : 'l', { size: 15, d: 20 }); }));
    // 평균 중심 카드
    fade(g, (user ? 1 : ramp(u, 2.6, 0.6)) * (user ? 1 : 1 - ramp(u, 13.8, 0.6)), () => {
      panelBox(g, x0, 160, 560, user ? 96 : 156);
      txt(g, '평균 중심', x0 + 24, 190, { size: 15, weight: 700, color: COL.cool });
      txt(g, `위도 ${f2(MC.lat)}°, 경도 ${f2(MC.lon)}°`, x0 + 24, 226, { size: 20, weight: 600, fam: FB }); txt(g, `표준 거리 ${f0(MC.sd)}km`, x0 + 536, 226, { size: 16, color: COL.soft, align: 'right' });
      if (!user) fade(g, ramp(u, 8.4, 0.6), () => { txt(g, `${SIDO[G.sidoAtXY(MC.x, MC.y)].short} 땅 · 대전 남쪽`, x0 + 24, 264, { size: 16, color: COL.soft }); txt(g, `가장 가까운 배경지(${lastWord(P[MC_NEAR.i])})까지 ${f0(MC_NEAR.km)}km`, x0 + 24, 292, { size: 16, color: COL.soft }); });
    });
    // 언덕 쌓기 (설명용 그림): 점마다 언덕 하나, 더한 높이가 밀도
    fade(g, kA, () => {
      const bx = x0, by = user ? 280 : 336, bw = 560, bh = user ? 300 : 244, base = by + bh - 44, xs = [0.1, 0.17, 0.24, 0.3, 0.56, 0.8, 0.86], sd = clamp(0.055 * h / 30, 0.012, 0.3);
      if (!user) g.globalAlpha *= ramp(u, 14.2, 0.6);
      panelBox(g, bx, by, bw, bh, COL.panel2);
      txt(g, '커널 밀도 추정', bx + 24, by + 28, { size: 15, weight: 700, color: COL.accent });
      txt(g, `대역폭 ${h}km`, bx + bw - 24, by + 28, { size: 17, fam: FB, weight: 700, align: 'right' });
      const X = t => bx + 30 + t * (bw - 60), kern = (t, c) => Math.exp(-Math.pow((t - c) / sd, 2) / 2);
      const sum = t => xs.reduce((a, c, i) => a + kern(t, c) * (user ? 1 : ramp(u, 15 + i * 0.5, 0.6)), 0);
      let peak = 0; for (let t = 0; t <= 1; t += 0.005) peak = Math.max(peak, xs.reduce((a, c) => a + kern(t, c), 0));
      const sc = (bh - 110) / Math.max(peak, 1.6);
      xs.forEach((c, i) => fade(g, user ? 1 : ramp(u, 15 + i * 0.5, 0.6), () => { g.beginPath(); for (let t = 0; t <= 1.001; t += 0.01) { const y = base - kern(t, c) * sc; if (t) g.lineTo(X(t), y); else g.moveTo(X(t), y); } g.strokeStyle = 'rgba(111,211,242,0.6)'; g.lineWidth = 1.3; g.stroke(); dot(g, X(c), base, 4, COL.text, false); }));
      g.beginPath(); for (let t = 0; t <= 1.001; t += 0.005) { const y = base - sum(t) * sc; if (t) g.lineTo(X(t), y); else g.moveTo(X(t), y); } g.strokeStyle = COL.accent; g.lineWidth = 2.6; g.stroke();
      line(g, [bx + 24, base], [bx + bw - 24, base], COL.line, 1);
      txt(g, '점마다 언덕 하나', bx + 24, by + bh - 18, { size: 13, color: COL.cool }); txt(g, '모두 더한 높이 = 밀도', bx + bw - 24, by + bh - 18, { size: 13, color: COL.accent, align: 'right' });
    });
    if (user) txt(g, `가장 높은 곳: 1,000km²에 ${f2(kd.max)}곳`, x0 + 24, 600, { size: 14, color: COL.muted });
  }

  /* ---------- 08 모인 걸까, 우연일까 ---------- */
  const LONG_KM = 55;
  function sceneRandom(g, u) {
    verifySim();
    const M = mapIn(MB, 8), x0 = 80, e = sim(), user = S.seed != null;
    const seeds = [user ? S.seed : 101, 102, 103];
    drawLand(g, M);
    const linkA = user ? 0 : ramp(u, 28.2, 0.8) * (1 - ramp(u, 34.8, 0.6)), pairA = user ? 0 : ramp(u, 35.4, 0.8);
    fade(g, linkA, () => NN.forEach((o, i) => { const far = o.km >= LONG_KM; line(g, M.of(P[i]), M.of(P[o.j]), far ? COL.no : 'rgba(111,211,242,0.7)', far ? 2.2 : 1.4); }));
    fade(g, pairA, () => { for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) if (G.planar(P[i], P[j]) <= PAIR_R) { const a = M.of(P[i]), b = M.of(P[j]); line(g, a, b, COL.accent, 3); g.beginPath(); g.arc((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 13, 0, Math.PI * 2); g.strokeStyle = COL.text; g.lineWidth = 1.4; g.stroke(); } });
    drawPlaces(g, M, { alpha: () => 0.9, r: 4 });
    fade(g, linkA, () => [['제주 북촌리', 'r'], ['평창 봉평', 'r'], ['춘천 실레마을', 't']].forEach(([n, side]) => { const p = pl(n); tag(g, M.of(p), `${lastWord(p)} ${f0(NN[p.i].km)}km`, side, { size: 13, color: COL.no }); }));
    halo(g, '실제 배경지', MB.x + 16, MB.y + 26, { size: 14, color: COL.accent });
    // 무작위로 뿌린 점
    const dim = user ? 1 : 1 - ramp(u, 41.6, 0.8) * 0.93;
    fade(g, (user ? 1 : ramp(u, 0.8, 0.6)) * dim, () => { if (!user && u < 7) { txt(g, '모인 걸까, 우연일까?', x0, 200, { size: 26, weight: 700, fam: FD }); txt(g, '눈으로 보면 서울과 남쪽에 몰려 있어요.', x0, 240, { size: 17, color: COL.soft }); txt(g, '하지만 사람의 눈은 우연한 무늬에서도 모임을 찾아내요.', x0, 268, { size: 17, color: COL.soft }); } });
    seeds.forEach((sd, k) => fade(g, (user ? 1 : ramp(u, 7.4 + k * 1.8, 0.7)) * dim, () => {
      const box = { x: x0 + k * 196, y: 160, w: 180, h: 200 }, Z = mapIn(box, 4), xy = rset(sd);
      drawLand(g, Z, { lw: 0.5 });
      xy.forEach(q => { const z = Z.pt(q[0], q[1]); g.beginPath(); g.arc(z[0], z[1], 2.6, 0, Math.PI * 2); g.fillStyle = COL.cool; g.fill(); });
      txt(g, user && !k ? `시드 ${sd}` : `무작위 ${k + 1}`, box.x + 6, box.y + 10, { size: 13, weight: 700, color: COL.cool });
      txt(g, `평균 ${f0(G.meanNN(xy))}km · 짝 ${G.pairsWithin(xy, PAIR_R)}쌍`, box.x + box.w / 2, box.y + box.h + 14, { size: 13, color: COL.muted, align: 'center' });
    }));
    fade(g, user ? 0 : ramp(u, 14.4, 0.6) * (1 - ramp(u, 20.8, 0.5)), () => {
      const n = Math.round(SIMS * ramp(u, 14.8, 5));
      txt(g, `${n}번 뿌림`, x0, 432, { size: 26, weight: 700, fam: FB }); rr(g, x0, 456, 560, 8, 4); g.fillStyle = COL.panel2; g.fill(); rr(g, x0, 456, 560 * n / SIMS, 8, 4); g.fillStyle = COL.cool; g.fill();
      txt(g, '번마다 같은 것을 재서, 실제 값이 그 가운데 어디쯤인지 봐요.', x0, 492, { size: 15, color: COL.soft });
    });
    // 막대그래프: 999번의 결과와 실제 값
    const HB = { x: x0, y: 410, w: 580, h: 176 }, bx = HB.x + 24, bw = HB.w - 48, by = HB.y + HB.h - 34, bh = HB.h - 84;
    const histA = user ? 1 : ramp(u, 21.2, 0.7) * (1 - ramp(u, 34.8, 0.6)), histB = user ? 0 : ramp(u, 35.4, 0.7) * dim;
    fade(g, histA, () => {
      panelBox(g, HB.x, HB.y, HB.w, HB.h, COL.panel2);
      txt(g, `가장 가까운 이웃까지의 평균 거리 · 무작위 ${SIMS}번`, bx, HB.y + 24, { size: 14, weight: 700, color: COL.cool });
      const lo = 18, hi = 52, step = 2, n = (hi - lo) / step, bins = new Array(n).fill(0); e.mnn.forEach(v => { const k = Math.floor((v - lo) / step); if (k >= 0 && k < n) bins[k]++; });
      const mx = Math.max.apply(null, bins), X = v => bx + (v - lo) / (hi - lo) * bw, shade = user ? 1 : ramp(u, 28.4, 0.8);
      bins.forEach((c, k) => { const v0 = lo + k * step, hgt = c / mx * bh; g.fillStyle = v0 + step <= e.obsNN + 0.01 && shade > 0.5 ? COL.accent : '#506274'; g.fillRect(X(v0) + 1, by - hgt, bw / n - 2, hgt); });
      [20, 30, 40, 50].forEach(v => txt(g, v, X(v), by + 14, { size: 12, fam: FM, color: COL.muted, align: 'center' })); txt(g, 'km', bx + bw + 4, by + 14, { size: 12, color: COL.muted });
      line(g, [X(e.obsNN), by], [X(e.obsNN), by - bh - 8], COL.accent, 2.4); halo(g, `실제 ${f0(e.obsNN)}km`, X(e.obsNN) - 6, by - bh - 2, { size: 14, color: COL.accent, align: 'right' });
      line(g, [X(e.meanNN), by], [X(e.meanNN), by - bh - 8], COL.cool, 1.6, [4, 4]); halo(g, `무작위 평균 ${f0(e.meanNN)}km`, X(e.meanNN) + 6, by - bh - 2, { size: 14, color: COL.cool });
      fade(g, shade, () => halo(g, `${e.leNN}번은 실제보다 짧음`, bx + bw, by - 22, { size: 14, color: COL.accent, align: 'right' }));
    });
    fade(g, histB, () => {
      panelBox(g, HB.x, HB.y, HB.w, HB.h, COL.panel2);
      txt(g, `${PAIR_R}km 안에 있는 가까운 짝 · 무작위 ${SIMS}번`, bx, HB.y + 24, { size: 14, weight: 700, color: COL.cool });
      const n = 12, bins = new Array(n).fill(0); e.pairs.forEach(v => { if (v < n) bins[v]++; });
      const mx = Math.max.apply(null, bins), cw = bw / n;
      bins.forEach((c, k) => { const hgt = c / mx * bh; g.fillStyle = '#506274'; g.fillRect(bx + k * cw + 3, by - hgt, cw - 6, Math.max(hgt, c ? 1.5 : 0)); txt(g, k, bx + k * cw + cw / 2, by + 14, { size: 12, fam: FM, color: COL.muted, align: 'center' }); });
      txt(g, '쌍', bx + bw + 4, by + 14, { size: 12, color: COL.muted });
      const ox = bx + e.obsPairs * cw + cw / 2; line(g, [ox, by], [ox, by - bh - 8], COL.accent, 2.4); halo(g, `실제 ${e.obsPairs}쌍`, ox + 6, by - bh - 2, { size: 14, color: COL.accent });
      halo(g, `무작위 평균 ${f1(e.meanPairs)}쌍 · 가장 많아도 ${e.maxPairs}쌍`, bx + 2.2 * cw, by - bh + 16, { size: 14, color: COL.cool });
    });
    // 두 잣대의 답
    fade(g, user ? 0 : ramp(u, 42.2, 0.8), () => {
      [['가장 가까운 이웃까지의 평균 거리', `실제 ${f0(e.obsNN)}km · 무작위 평균 ${f0(e.meanNN)}km`, `${SIMS}번 가운데 ${e.leNN}번은 더 짧음`, '뚜렷하지 않음', COL.muted], [`${PAIR_R}km 안에 있는 가까운 짝`, `실제 ${e.obsPairs}쌍 · 무작위 평균 ${f1(e.meanPairs)}쌍`, `${SIMS}번 가운데 ${e.gePairs}번`, '뚜렷이 모임', COL.accent]].forEach(([a, b, c, d, col], k) => {
        const y = 160 + k * 106;
        panelBox(g, x0, y, 580, 92, 'rgba(23,32,42,0.97)');
        txt(g, a, x0 + 22, y + 26, { size: 16, weight: 700 }); txt(g, b, x0 + 22, y + 54, { size: 14, color: COL.soft }); txt(g, c, x0 + 22, y + 76, { size: 13, color: COL.muted });
        txt(g, d, x0 + 558, y + 46, { size: 20, weight: 700, color: col, align: 'right' });
      });
    });
  }

  /* ---------- 09 이웃은 닮는다 ---------- */
  function gridDraw(g, x, y, cell, vals, o = {}) {
    for (let k = 0; k < vals.length; k++) {
      const i = k % GN, j = Math.floor(k / GN), px = x + i * cell, py = y + j * cell;
      rr(g, px + 2, py + 2, cell - 4, cell - 4, 6); g.fillStyle = vals[k] ? seq(0.92) : '#22303D'; g.fill();
      if (o.hit) HITS.push({ x: px, y: py, w: cell, h: cell, kind: 'cell', k });
    }
  }
  function sceneMoran(g, u) {
    const user = !!S.cells, cell = 48, gy = 204, gx = [100, 496, 892];
    const pats = [[user ? S.cells : PAT_CLUSTER, user ? '내 무늬 (칸을 눌러 바꿔요)' : '끼리끼리 모인 무늬', 0], [PAT_RANDOM, '아무렇게나 섞은 무늬', 21.4], [PAT_CHECK, '바둑판 무늬', 23.6]];
    // 토블러의 말
    fade(g, user ? 0 : ramp(u, 0.6, 0.8) * (1 - ramp(u, 6.6, 0.6)), () => {
      panelBox(g, 140, 210, 1000, 220);
      txt(g, '“모든 것은 서로 관련되어 있지만,', 640, 280, { size: 31, weight: 700, fam: FD, align: 'center' });
      txt(g, '가까운 것끼리 더 깊이 관련되어 있다.”', 640, 330, { size: 31, weight: 700, fam: FD, align: 'center', color: COL.accent });
      txt(g, '월도 토블러 (Waldo Tobler, 1970) · ‘지리학 제1법칙’으로 불려요', 640, 392, { size: 15, color: COL.muted, align: 'center' });
    });
    const gA = user ? 1 : ramp(u, 7.2, 0.8);
    pats.forEach(([vals, title, t0], k) => fade(g, k ? (user ? 1 : ramp(u, t0, 0.7)) : gA, () => {
      const I = G.moran(vals, NB), on = vals.filter(Boolean).length;
      txt(g, title, gx[k], gy - 22, { size: 16, weight: 700, color: k || !user ? COL.soft : COL.cool });
      gridDraw(g, gx[k], gy, cell, vals, { hit: k === 0 });
      fade(g, user || k ? 1 : ramp(u, 14.6, 0.6), () => {
        txt(g, '모란 지수', gx[k], gy + GN * cell + 34, { size: 14, color: COL.muted });
        txt(g, f2(I), gx[k] + GN * cell, gy + GN * cell + 34, { size: 30, weight: 700, fam: FM, color: COL.accent, align: 'right' });
      });
      fade(g, user ? 1 : ramp(u, 28.4, 0.6), () => txt(g, `진한 칸 ${on} · 옅은 칸 ${vals.length - on}`, gx[k], gy + GN * cell + 68, { size: 13, color: COL.muted }));
    }));
    // 이웃이란: 변이 닿은 칸
    fade(g, user ? 0 : ramp(u, 7.8, 0.7) * (1 - ramp(u, 20.8, 0.6)), () => {
      const f = 2 * GN + 3, fx = gx[0] + 3 * cell, fy = gy + 2 * cell;
      fade(g, 1 - ramp(u, 13.6, 0.6), () => {
        NB[f].forEach(nk => { const i = nk % GN, j = Math.floor(nk / GN); rr(g, gx[0] + i * cell + 2, gy + j * cell + 2, cell - 4, cell - 4, 6); g.strokeStyle = COL.cool; g.lineWidth = 3; g.stroke(); });
        rr(g, fx + 2, fy + 2, cell - 4, cell - 4, 6); g.strokeStyle = COL.text; g.lineWidth = 3; g.stroke();
      });
      txt(g, '이웃 = 변이 맞닿은 칸', 470, 250, { size: 22, weight: 700 });
      txt(g, '흰 테두리 칸의 이웃은 파란 테두리 네 칸이에요.', 470, 290, { size: 16, color: COL.soft });
      txt(g, '모든 칸에서 “내 값과 이웃의 값이 닮았나”를 물어 평균을 내요.', 470, 318, { size: 16, color: COL.soft });
      [['1에 가까움', '이웃끼리 닮음'], ['0 근처', '자리와 값이 무관함'], ['−1에 가까움', '이웃끼리 반대']].forEach(([a, b], r) => { txt(g, a, 470, 376 + r * 34, { size: 17, fam: FB, weight: 700, color: COL.accent }); txt(g, b, 620, 376 + r * 34, { size: 16, color: COL.soft }); });
    });
    fade(g, user ? 0 : ramp(u, 35.2, 0.7), () => {
      txt(g, '이웃끼리 닮는 현상', 1200, 82, { size: 14, weight: 700, color: COL.accent, align: 'right' });
      let x = 1200; ['전염병', '선거 결과', '방언 지도'].forEach(s => { const w = tw(g, s, 17, 600) + 28; x -= w; chip(g, s, x, 112, { size: 17 }); x -= 8; });
    });
  }

  /* ---------- 10 조심할 점 ---------- */
  function quadMap(g, box, q, title, o = {}) {
    const M = mapIn(box, 6), c = q.cell * 1000, sz = c * M.s, top = Math.max.apply(null, Array.from(q.n));
    drawLand(g, M, { lw: 0.6 });
    for (let j = 0; j < q.ny; j++) for (let i = 0; i < q.nx; i++) {
      const k = j * q.nx + i; if (!q.land[k]) continue;
      const z = M.pt(q.x0 + i * c, q.y0 + (j + 1) * c), n = q.n[k];
      if (n) { g.fillStyle = seq(0.25 + 0.75 * n / (o.max || 10)); g.globalAlpha *= 0.82; g.fillRect(z[0], z[1], sz, sz); g.globalAlpha /= 0.82; }
      g.strokeStyle = n === top ? COL.text : 'rgba(238,242,245,0.2)'; g.lineWidth = n === top ? 2.2 : 0.8; g.strokeRect(z[0], z[1], sz, sz);
      if (n && sz >= 22) halo(g, n, z[0] + sz / 2, z[1] + sz / 2, { size: sz >= 40 ? 15 : 12, fam: FM, align: 'center', weight: 700 });
    }
    P.forEach(p => { const z = M.of(p); g.beginPath(); g.arc(z[0], z[1], 1.8, 0, Math.PI * 2); g.fillStyle = 'rgba(238,242,245,0.75)'; g.fill(); });
    txt(g, title, box.x + 4, box.y - 4, { size: 15, weight: 700, color: COL.accent });
  }
  function sceneCaution(g, u) {
    const user = S.cell != null || S.ox != null, cell = S.cell || 100, ox = S.ox == null ? 50 : S.ox;
    const A = quad(100, 0), B = user ? quad(cell, ox) : quad(100, 50), gridA = user ? 1 : 1 - ramp(u, 20.6, 0.8);
    fade(g, gridA, () => {
      quadMap(g, LB, A, '100km 격자');
      fade(g, user ? 1 : ramp(u, 7.4, 0.9), () => quadMap(g, RB, B, user ? `${cell}km 격자 · 옆으로 ${ox}km` : '같은 격자를 옆으로 50km', { max: Math.max(10, B.top[0]) }));
      const x = 976;
      txt(g, '가장 진한 두 칸', x, 176, { size: 14, weight: 700, color: COL.accent });
      txt(g, '왼쪽', x, 214, { size: 15, color: COL.muted }); txt(g, `${A.top[0]}곳 · ${A.top[1]}곳`, x + 224, 214, { size: 20, weight: 700, fam: FB, align: 'right' });
      fade(g, user ? 1 : ramp(u, 8.4, 0.6), () => { txt(g, '오른쪽', x, 254, { size: 15, color: COL.muted }); txt(g, `${B.top[0]}곳 · ${B.top[1]}곳`, x + 224, 254, { size: 20, weight: 700, fam: FB, align: 'right', color: COL.accent }); txt(g, `점은 똑같이 ${P.length}곳`, x, 290, { size: 14, color: COL.soft }); });
      fade(g, user ? 1 : ramp(u, 14.4, 0.7), () => { panelBox(g, x - 12, 330, 248, 118, COL.panel2); txt(g, '공간 단위 문제', x, 358, { size: 19, weight: 700 }); txt(g, 'MAUP', x, 386, { size: 15, fam: FM, color: COL.accent }); txt(g, '칸의 크기와 놓는 자리에', x, 410, { size: 13, color: COL.soft }); txt(g, '따라 결과가 달라져요', x, 430, { size: 13, color: COL.soft }); });
    });
    if (user) return;
    const M = mapIn(MB, 8), x0 = 80, part2 = ramp(u, 21.2, 0.8);
    fade(g, part2, () => {
      const merge = 1 - ramp(u, 27.6, 0.6), pick = ramp(u, 28.2, 0.6) * (1 - ramp(u, 34.6, 0.6)), noPlace = ramp(u, 35.2, 0.7);
      drawLand(g, M, { fill: i => i === JG && merge > 0.05 ? '#3A5266' : COL.land });
      drawPlaces(g, M, { alpha: () => 0.85, r: 3.8, hl: (i, p) => (merge > 0.5 && p === GJ) || (noPlace > 0.5 && p === PS) });
      fade(g, merge, () => { tag(g, M.of(GJ), '광주', 'l', { size: 14 }); halo(g, '전남광주', M.cen(JG)[0] - 8, M.cen(JG)[1] + 34, { size: 14, color: COL.soft, align: 'center' }); });
      // 행정 구역이 바뀌면
      fade(g, merge, () => {
        panelBox(g, x0, 160, 560, 214);
        txt(g, '행정 구역이 바뀌면 센 값도 바뀌어요', x0 + 24, 190, { size: 16, weight: 700, color: COL.accent });
        txt(g, '2026년 6월까지', x0 + 24, 234, { size: 15, color: COL.muted }); txt(g, `광주 1곳 · 전남 ${COUNTS[JG] - 1}곳`, x0 + 536, 234, { size: 20, weight: 600, align: 'right' });
        txt(g, '2026년 7월부터', x0 + 24, 278, { size: 15, color: COL.muted }); txt(g, `전남광주 ${COUNTS[JG]}곳`, x0 + 536, 278, { size: 20, weight: 700, align: 'right', color: COL.accent });
        txt(g, `시도는 17개에서 ${SIDO.length}개로`, x0 + 24, 322, { size: 15, color: COL.soft }); txt(g, '옛 자료에는 그때의 경계를', x0 + 536, 322, { size: 15, color: COL.soft, align: 'right' });
        txt(g, '이 페이지의 경계: 2026년 10월 기준', x0 + 24, 352, { size: 13, color: COL.muted });
      });
      // 고른 목록
      fade(g, pick, () => {
        panelBox(g, x0, 160, 560, 330);
        txt(g, '지도는 데이터가 모인 방식도 보여 줘요', x0 + 24, 190, { size: 16, weight: 700, color: COL.accent });
        const rnd = G.rng(5), cols = 28, rows = 9; let shown = 0;
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const on = rnd() < 0.13 && shown < P.length; if (on) shown++; rr(g, x0 + 24 + c * 18.4, 214 + r * 18.4, 14, 14, 3); g.fillStyle = on ? COL.accent : '#2A3644'; g.fill(); }
        txt(g, `주황색: 이 목록에 고른 ${shown}편`, x0 + 24, 408, { size: 16, weight: 600, color: COL.accent });
        txt(g, '회색: 고르지 않은 수많은 소설 (칸 수는 설명용)', x0 + 24, 436, { size: 15, color: COL.soft });
        txt(g, '널리 알려진 작품, 배경이 뚜렷한 작품이 뽑히기 쉬워요.', x0 + 24, 466, { size: 14, color: COL.muted });
      });
      // 지도에 없는 곳, 한 점이 아닌 곳
      fade(g, noPlace, () => {
        panelBox(g, x0, 160, 560, 250);
        txt(g, '장소가 한 점이 아닐 때', x0 + 24, 190, { size: 16, weight: 700, color: COL.accent });
        txt(g, '「무진기행」의 무진', x0 + 24, 236, { size: 19, weight: 600 }); txt(g, '지어낸 곳 → 좌표가 없음', x0 + 536, 236, { size: 16, color: COL.soft, align: 'right' });
        txt(g, '『토지』의 무대', x0 + 24, 286, { size: 19, weight: 600 }); txt(g, '평사리 → 간도 → …', x0 + 536, 286, { size: 16, color: COL.soft, align: 'right' });
        txt(g, '여러 곳이면 점 여러 개나 선으로, 어림한 곳은 그렇다고 적어요.', x0 + 24, 340, { size: 15, color: COL.soft });
        txt(g, '이 목록은 작품마다 주 배경 한 곳만 골랐어요.', x0 + 24, 372, { size: 14, color: COL.muted });
        const a = M.of(PS); arrow(g, a[0], a[1], a[0] + 40, MB.y + 26, COL.cool, 2, 10, [6, 5]); halo(g, '간도로', a[0] + 50, MB.y + 34, { size: 14, color: COL.cool }); tag(g, a, '평사리', 'r', { size: 14 });
      });
    });
  }

  /* ---------- 11 정리 ---------- */
  function sceneOutro(g, u) {
    const steps = [['지명을 좌표로', '지오코딩'], ['좌표계 옮기기', 'EPSG:5179'], ['겹쳐서 세기', '공간 결합 · 버퍼'], ['칠하고 견주기', '단계구분도 · 밀도 · 무작위'], ['출처와 기준 적기', '무엇을 뺐는지도']];
    const bw = 204, gap = 26, x0 = (W - (steps.length * bw + (steps.length - 1) * gap)) / 2, y = 222;
    steps.forEach(([a, b], k) => {
      const x = x0 + k * (bw + gap);
      fade(g, ramp(u, 0.6 + k * 0.7, 0.5), () => {
        rr(g, x, y - 46, bw, 92, 12); g.fillStyle = COL.panel; g.fill();
        txt(g, `${k + 1}`, x + 18, y - 22, { size: 14, fam: FM, color: COL.accent });
        txt(g, a, x + bw / 2, y - 2, { size: 19, weight: 700, align: 'center' });
        txt(g, b, x + bw / 2, y + 26, { size: 13, color: COL.soft, align: 'center' });
        if (k) arrow(g, x - gap + 4, y, x - 5, y, COL.line, 2, 9);
      });
    });
    fade(g, ramp(u, 7.4, 0.8), () => {
      const cx = 140, cy = 300;
      rr(g, cx - 30, cy, 1060, 248, 14); g.fillStyle = '#0A0F15'; g.fill(); g.strokeStyle = COL.faint; g.lineWidth = 1; g.stroke();
      const lines = [
        [['import ', COL.accent], ['geopandas ', COL.text], ['as ', COL.accent], ['gpd', COL.text]],
        [],
        [['pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df.lon, df.lat), crs=4326)', COL.text]],
        [['pts = pts.to_crs(5179)', COL.text], ['                                  # 미터 좌표계로', COL.muted]],
        [['joined = gpd.sjoin(pts, sido.to_crs(5179))', COL.text], ['              # 공간 결합', COL.muted]],
        [['joined.groupby("sido").size()', COL.text], ['                           # 시도별 개수', COL.muted]],
      ];
      lines.forEach((parts, r) => { let x = cx; parts.forEach(([s, c]) => { x += txt(g, s, x, cy + 38 + r * 34, { size: 17, fam: FM, color: c }); }); });
    });
    fade(g, ramp(u, 21.4, 0.6), () => txt(g, '아래 놀이터에서 내 장소 목록으로 지도를 만들어 보세요 ↓', W / 2, 578, { size: 21, weight: 700, color: COL.accent, align: 'center' }));
  }

  const SCENES = { intro: sceneIntro, coord: sceneCoord, vector: sceneVector, proj: sceneProj, dist: sceneDist, join: sceneJoin, choro: sceneChoro, density: sceneDensity, pattern: sceneRandom, moran: sceneMoran, caution: sceneCaution, outro: sceneOutro };

  // 영상 추출용 자막: 아래쪽 띠에 두 줄까지
  function drawCaption(g, text) {
    if (!text) return;
    const words = [];
    text.split('**').forEach((part, k) => { const bold = k % 2 === 1; part.split(/(\s+)/).forEach(w => w && words.push({ w, bold })); });
    const lines = [[]]; let lw = 0;
    words.forEach(o => {
      o.ww = tw(g, o.w, 28, o.bold ? 700 : 500);
      const blank = /^\s+$/.test(o.w), ln = lines[lines.length - 1];
      if (!blank && ln.length && lw + o.ww > 1080) { lines.push([]); lw = 0; }
      if (blank && !lines[lines.length - 1].length) return;
      lines[lines.length - 1].push(o); lw += o.ww;
    });
    const widthOf = l => l.reduce((s, o) => s + o.ww, 0), lh = 42, h = lines.length * lh + 22, y0 = H - 26 - h;
    const bw = Math.max(...lines.map(widthOf)) + 52;
    rr(g, (W - bw) / 2, y0, bw, h, 12); g.fillStyle = 'rgba(6,9,12,0.86)'; g.fill();
    lines.forEach((l, li) => {
      let x = (W - widthOf(l)) / 2;
      l.forEach(o => { txt(g, o.w, x, y0 + 11 + lh * li + lh / 2, { size: 28, weight: o.bold ? 700 : 500, color: o.bold ? COL.accent : COL.text }); x += o.ww; });
    });
  }

  EV.render = function (g, t, opt = {}) {
    const s = g.canvas.width / W;
    g.setTransform(s, 0, 0, s, 0, 0);
    g.globalAlpha = 1; g.setLineDash([]);
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    g.fillStyle = COL.grid; for (let x = 20; x < W; x += 40) for (let y = 20; y < H; y += 40) g.fillRect(x - 1, y - 1, 2, 2);
    const ch = CHAPTERS[EV.chapterAt(t)], u = t - ch.t, keep = HITS;
    HITS = [];
    g.save(); g.globalAlpha = touched() ? 1 : ramp(u, 0, 0.45);
    heading(g, ch);
    SCENES[ch.id](g, u);
    g.restore();
    if (opt.caption) drawCaption(g, EV.captionAt(t));
    if (opt.dry) HITS = keep;
  };

  // 영상 전체를 훑어 캔버스에 쓰는 글자를 모음 (글꼴 미리 받기용). 조금씩 나눠 그려 화면이 멈추지 않게 함
  const EXTRA = () => CAPTIONS.map(c => c[2]).join('') + P.map(p => p.title + p.author + p.place).join('') + SIDO.map(s => s.name + s.short).join('') + '0123456789.,·()[]→↑↓×÷=≈−+%°‘’“”…?~「」『』시드내무늬칸을눌러바꿔요고른자리두도법사이';
  EV.collectText = function (cb, budget) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 72;
    const g = c.getContext('2d'), set = new Set();
    let t = 0;
    const step = () => {
      const prev = REC; REC = set;
      try { const until = performance.now() + (budget || 1e9); while (t <= END && performance.now() < until) { EV.render(g, t, { caption: true, dry: true }); t += 0.5; } }
      finally { REC = prev; }
      if (t <= END) setTimeout(step, 0); else cb([...set].join('') + EXTRA());
    };
    step();
  };
  EV.baseText = EXTRA;
})();
