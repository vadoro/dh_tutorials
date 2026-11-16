/* 공간 분석 튜토리얼 — 진짜 계산
 *
 * 영상, 직접 해 보기, 놀이터, 퀴즈가 모두 이 파일의 함수로 계산합니다. 데이터는 data.js(GEO_DATA)에 있어요.
 * examples/spatial_basics.py가 같은 값을 파이썬(pyproj · geopandas · scikit-learn · esda · pointpats)으로 다시 계산합니다.
 *
 * 1) 좌표계: 위도 · 경도(EPSG:4326) ↔ 미터 좌표(EPSG:5179, GRS80 타원체의 가로 메르카토르 — 크뤼거 급수)
 * 2) 거리: 대원 거리(하버사인, 지구 반지름 6371.0088km)와 미터 좌표에서의 평면 거리
 * 3) 점이 면 안에 있나(반직선과 경계가 만나는 횟수) → 공간 결합, 버퍼(반지름 안의 점)
 * 4) 넓이(신발끈 공식), 단계 나누기(등간격 · 분위수)
 * 5) 점 패턴: 평균 중심, 표준 거리, 커널 밀도 추정(가우스 커널), 최근린 지수(Clark & Evans, 1954), 무작위 점과 견주기
 * 6) 공간 자기상관: 모란 지수(Moran's I, 이웃 가중치를 줄마다 합이 1이 되게)와 순열 검정
 *
 * 난수는 시드를 고정한 mulberry32라서 같은 설정이면 언제나 같은 값이 나옵니다.
 */
(function () {
  'use strict';
  var G = (window.GEO = window.GEO || {});
  var DATA = window.GEO_DATA;
  var RAD = Math.PI / 180;

  G.fmt = function (x, d) { var s = (+x).toFixed(d == null ? 2 : d); return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s.replace('-', '−'); };
  G.rng = function (seed) {            // mulberry32
    var a = seed >>> 0;
    return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };

  /* ---------- 1. 좌표계 ---------- */
  // EPSG:5179 (Korea 2000 / Unified CS): GRS80, 중앙 자오선 127.5°E, 원점 위도 38°N, 축척 계수 0.9996, 가산값 1,000,000m / 2,000,000m
  var TM = { a: 6378137, f: 1 / 298.257222101, lat0: 38, lon0: 127.5, k0: 0.9996, fe: 1000000, fn: 2000000 };
  (function () {
    var n = TM.f / (2 - TM.f), n2 = n * n, n3 = n2 * n;
    TM.n = n;
    TM.A = TM.a / (1 + n) * (1 + n2 / 4 + n2 * n2 / 64);
    TM.al = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16, 13 * n2 / 48 - 3 * n3 / 5, 61 * n3 / 240];
    TM.be = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96, n2 / 48 + n3 / 15, 17 * n3 / 480];
    TM.de = [2 * n - 2 * n2 / 3 - 2 * n3, 7 * n2 / 3 - 8 * n3 / 5, 56 * n3 / 15];
    TM.c = 2 * Math.sqrt(n) / (1 + n);
    var s = Math.sin(TM.lat0 * RAD), t = Math.sinh(Math.atanh(s) - TM.c * Math.atanh(TM.c * s)), xi = Math.atan(t), m = xi;
    for (var j = 0; j < 3; j++) m += TM.al[j] * Math.sin(2 * (j + 1) * xi);
    TM.M0 = TM.A * m;
  })();
  // 경도 · 위도(도) → [동쪽 E, 북쪽 N] (미터)
  G.project = function (lon, lat) {
    var s = Math.sin(lat * RAD), dl = (lon - TM.lon0) * RAD;
    var t = Math.sinh(Math.atanh(s) - TM.c * Math.atanh(TM.c * s));
    var xi = Math.atan2(t, Math.cos(dl)), eta = Math.atanh(Math.sin(dl) / Math.sqrt(1 + t * t));
    var x = eta, y = xi;
    for (var j = 0; j < 3; j++) { var k = 2 * (j + 1); x += TM.al[j] * Math.cos(k * xi) * Math.sinh(k * eta); y += TM.al[j] * Math.sin(k * xi) * Math.cosh(k * eta); }
    return [TM.fe + TM.k0 * TM.A * x, TM.fn + TM.k0 * (TM.A * y - TM.M0)];
  };
  // [E, N] (미터) → [경도, 위도] (도)
  G.unproject = function (E, N) {
    var xi = (N - TM.fn + TM.k0 * TM.M0) / (TM.k0 * TM.A), eta = (E - TM.fe) / (TM.k0 * TM.A);
    var xp = xi, ep = eta;
    for (var j = 0; j < 3; j++) { var k = 2 * (j + 1); xp -= TM.be[j] * Math.sin(k * xi) * Math.cosh(k * eta); ep -= TM.be[j] * Math.cos(k * xi) * Math.sinh(k * eta); }
    var chi = Math.asin(Math.sin(xp) / Math.cosh(ep)), lat = chi;
    for (j = 0; j < 3; j++) lat += TM.de[j] * Math.sin(2 * (j + 1) * chi);
    return [TM.lon0 + Math.atan2(Math.sinh(ep), Math.cos(xp)) / RAD, lat / RAD];
  };
  G.TM = TM;
  // 메르카토르의 세로 좌표(라디안 단위)와, 그 위도에서 길이가 늘어나는 배율 1/cos(위도)
  G.mercY = function (lat) { return Math.log(Math.tan(Math.PI / 4 + lat * RAD / 2)); };
  G.mercScale = function (lat) { return 1 / Math.cos(lat * RAD); };
  // 경도 1도 · 위도 1도의 길이(km) — 공 모양 지구(반지름 6371.0088km)에서
  G.R = 6371.0088;
  G.lonKm = function (lat) { return G.R * RAD * Math.cos(lat * RAD); };
  G.latKm = function () { return G.R * RAD; };

  /* ---------- 2. 거리 ---------- */
  // 대원 거리(하버사인 공식), km. 점은 { lat, lon }
  G.haversine = function (a, b) {
    var dp = (b.lat - a.lat) * RAD, dl = (b.lon - a.lon) * RAD;
    var h = Math.pow(Math.sin(dp / 2), 2) + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.pow(Math.sin(dl / 2), 2);
    return 2 * G.R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  // 미터 좌표계로 옮겨 잰 평면 거리, km
  G.xy = function (p) { return p.xy || (p.xy = G.project(p.lon, p.lat)); };
  G.planar = function (a, b) { var p = G.xy(a), q = G.xy(b); return Math.hypot(p[0] - q[0], p[1] - q[1]) / 1000; };
  // 잘못된 방법: 위도 · 경도 차이를 그대로 피타고라스에 넣고 1도 = 111km로 바꾼 값
  G.naive = function (a, b) { return Math.hypot(a.lat - b.lat, a.lon - b.lon) * 111; };

  /* ---------- 3. 면 ---------- */
  // 반직선 검사: 점에서 오른쪽으로 그은 선이 고리(ring, [x0, y0, x1, y1, …])와 만나는 횟수가 홀수면 안
  function inRing(x, y, r) {
    var c = false, n = r.length;
    for (var i = 0, j = n - 2; i < n; j = i, i += 2) {
      var yi = r[i + 1], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < (r[j] - r[i]) * (y - yi) / (yj - yi) + r[i]) c = !c;
    }
    return c;
  }
  G.crossings = function (x, y, r) {   // 설명용: 만나는 점의 x좌표 목록
    var out = [], n = r.length;
    for (var i = 0, j = n - 2; i < n; j = i, i += 2) {
      var yi = r[i + 1], yj = r[j + 1];
      if ((yi > y) !== (yj > y)) { var cx = (r[j] - r[i]) * (y - yi) / (yj - yi) + r[i]; if (cx > x) out.push(cx); }
    }
    return out.sort(function (a, b) { return a - b; });
  };
  // 다각형 묶음(polys: [[바깥 고리, 구멍…], …]) 안에 있나
  function inPolys(x, y, polys) {
    for (var k = 0; k < polys.length; k++) {
      var p = polys[k];
      if (!inRing(x, y, p[0])) continue;
      var hole = false;
      for (var h = 1; h < p.length; h++) if (inRing(x, y, p[h])) { hole = true; break; }
      if (!hole) return true;
    }
    return false;
  }
  G.inRing = inRing; G.inPolys = inPolys;
  function ringArea(r) { var a = 0, n = r.length; for (var i = 0, j = n - 2; i < n; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1]; return a / 2; }
  function ringBox(r) { var b = [Infinity, Infinity, -Infinity, -Infinity]; for (var i = 0; i < r.length; i += 2) { if (r[i] < b[0]) b[0] = r[i]; if (r[i] > b[2]) b[2] = r[i]; if (r[i + 1] < b[1]) b[1] = r[i + 1]; if (r[i + 1] > b[3]) b[3] = r[i + 1]; } return b; }
  function segDist(px, py, ax, ay, bx, by) {
    var dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? ((px - ax) * dx + (py - ay) * dy) / L : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  // 시도: 경도 · 위도 고리(ll)와 미터 좌표 고리(xy), 넓이(km²), 테두리 상자
  // data.js의 고리는 [경도×1000, 위도×1000]을 앞 점과의 차이로 적은 정수 목록
  function decode(d) { var out = new Array(d.length), x = 0, y = 0; for (var i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; out[i] = x / 1000; out[i + 1] = y / 1000; } return out; }
  function projRing(r) { var out = new Array(r.length); for (var i = 0; i < r.length; i += 2) { var p = G.project(r[i], r[i + 1]); out[i] = p[0]; out[i + 1] = p[1]; } return out; }
  G.SIDO = DATA.sido.map(function (s, idx) {
    var ll = s.polys.map(function (p) { return p.map(decode); });
    var xy = ll.map(function (p) { return p.map(projRing); });
    var area = 0, box = [Infinity, Infinity, -Infinity, -Infinity];
    xy.forEach(function (p) {
      p.forEach(function (r, k) { area += (k ? -1 : 1) * Math.abs(ringArea(r)); });
      var b = ringBox(p[0]); box = [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
    });
    // 이름표 자리: 가장 큰 조각의 무게중심
    var big = xy.reduce(function (m, p) { return Math.abs(ringArea(p[0])) > Math.abs(ringArea(m[0])) ? p : m; }, xy[0])[0];
    var A = ringArea(big), cx = 0, cy = 0;
    for (var i = 0, j = big.length - 2; i < big.length; j = i, i += 2) { var f = big[j] * big[i + 1] - big[i] * big[j + 1]; cx += (big[j] + big[i]) * f; cy += (big[j + 1] + big[i + 1]) * f; }
    // area: 단순화하기 전 경계에서 잰 넓이(data.js), areaDrawn: 이 페이지가 단순화한 경계에서 신발끈 공식으로 잰 넓이
    return { idx: idx, code: s.code, name: s.name, short: s.short, ll: ll, xy: xy, area: s.area, areaDrawn: area / 1e6, box: box, cen: [cx / (6 * A), cy / (6 * A)] };
  });
  G.LAND_AREA = G.SIDO.reduce(function (a, s) { return a + s.areaDrawn; }, 0);   // 무작위 점을 뿌리는 땅(그린 경계)의 넓이
  G.BOX = G.SIDO.reduce(function (b, s) { return [Math.min(b[0], s.box[0]), Math.min(b[1], s.box[1]), Math.max(b[2], s.box[2]), Math.max(b[3], s.box[3])]; }, [Infinity, Infinity, -Infinity, -Infinity]);
  // 미터 좌표의 점이 들어 있는 시도 번호(없으면 -1)
  G.sidoAtXY = function (x, y) {
    for (var i = 0; i < G.SIDO.length; i++) { var s = G.SIDO[i], b = s.box; if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue; if (inPolys(x, y, s.xy)) return i; }
    return -1;
  };
  // 가장 가까운 시도와 그 경계까지의 거리(km) — 바닷가 · 작은 섬의 점이 단순화한 경계 밖에 떨어졌을 때 씀
  G.nearestSido = function (x, y) {
    var best = -1, bd = Infinity;
    G.SIDO.forEach(function (s, i) {
      var b = s.box, lower = Math.max(b[0] - x, x - b[2], b[1] - y, y - b[3], 0);
      if (lower >= bd) return;
      s.xy.forEach(function (p) { var r = p[0]; for (var k = 0, j = r.length - 2; k < r.length; j = k, k += 2) { var d = segDist(x, y, r[j], r[j + 1], r[k], r[k + 1]); if (d < bd) { bd = d; best = i; } } });
    });
    return { idx: best, km: bd / 1000 };
  };
  G.SNAP_KM = 3;      // 경계 밖이라도 이 거리 안이면 가장 가까운 시도로 봄
  // 공간 결합: 점 → { idx: 시도 번호(-1이면 밖), snapped: 경계 밖이라 가까운 시도로 붙였나 }
  G.locate = function (p) {
    var q = G.xy(p), i = G.sidoAtXY(q[0], q[1]);
    if (i >= 0) return { idx: i, snapped: false };
    var n = G.nearestSido(q[0], q[1]);
    return n.km <= G.SNAP_KM ? { idx: n.idx, snapped: true, km: n.km } : { idx: -1, snapped: false, km: n.km };
  };
  G.join = function (pts) {            // 시도별 개수와 점마다의 시도
    var of = pts.map(G.locate), counts = G.SIDO.map(function () { return 0; });
    of.forEach(function (o) { if (o.idx >= 0) counts[o.idx]++; });
    return { of: of, counts: counts, outside: of.filter(function (o) { return o.idx < 0; }).length };
  };
  // 버퍼: 가운데 점에서 반지름 r(km) 안의 점 (미터 좌표의 평면 거리)
  G.within = function (pts, c, r) {
    return pts.map(function (p, i) { return { i: i, km: G.planar(c, p) }; }).filter(function (o) { return o.km <= r && pts[o.i] !== c; }).sort(function (a, b) { return a.km - b.km; });
  };

  /* ---------- 4. 단계 나누기 ---------- */
  // 값 목록을 k단계로 나누는 경계(k−1개). method: 'equal'(등간격) | 'quantile'(분위수)
  G.breaks = function (values, k, method) {
    var v = values.slice().sort(function (a, b) { return a - b; }), lo = v[0], hi = v[v.length - 1], out = [];
    for (var i = 1; i < k; i++) {
      if (method === 'quantile') { var pos = (v.length - 1) * i / k, f = Math.floor(pos); out.push(v[f] + (v[Math.min(v.length - 1, f + 1)] - v[f]) * (pos - f)); }
      else out.push(lo + (hi - lo) * i / k);
    }
    return out;
  };
  G.classOf = function (x, br) { var c = 0; while (c < br.length && x > br[c]) c++; return c; };

  /* ---------- 5. 점 패턴 ---------- */
  G.meanCenter = function (pts) {
    var x = 0, y = 0; pts.forEach(function (p) { var q = G.xy(p); x += q[0]; y += q[1]; });
    x /= pts.length; y /= pts.length;
    var ll = G.unproject(x, y), sd = 0;
    pts.forEach(function (p) { var q = G.xy(p); sd += Math.pow(q[0] - x, 2) + Math.pow(q[1] - y, 2); });
    return { x: x, y: y, lon: ll[0], lat: ll[1], sd: Math.sqrt(sd / pts.length) / 1000 };   // sd: 표준 거리(km)
  };
  // 점마다 가장 가까운 이웃: [{ j, km }]
  G.nearest = function (xy) {
    return xy.map(function (p, i) {
      var bj = -1, bd = Infinity;
      for (var j = 0; j < xy.length; j++) { if (j === i) continue; var d = Math.hypot(p[0] - xy[j][0], p[1] - xy[j][1]); if (d < bd) { bd = d; bj = j; } }
      return { j: bj, km: bd / 1000 };
    });
  };
  G.meanNN = function (xy) { var nn = G.nearest(xy); return nn.reduce(function (a, o) { return a + o.km; }, 0) / nn.length; };
  // 최근린 지수(Clark & Evans, 1954): R = 실제 평균 ÷ 무작위일 때 기대 평균(0.5 ÷ √(n ÷ 넓이)), z = (실제 − 기대) ÷ (0.26136 ÷ √(n² ÷ 넓이))
  G.nni = function (xy, areaKm2) {
    var n = xy.length, obs = G.meanNN(xy), exp = 0.5 / Math.sqrt(n / areaKm2), se = 0.26136 / Math.sqrt(n * n / areaKm2);
    return { n: n, obs: obs, exp: exp, R: obs / exp, z: (obs - exp) / se };
  };
  // 땅 위의 무작위 점 n개 (미터 좌표). 테두리 상자 안에 고르게 뿌리고 땅 밖은 버림
  G.randomXY = function (n, rnd) {
    var b = G.BOX, out = [];
    while (out.length < n) { var x = b[0] + rnd() * (b[2] - b[0]), y = b[1] + rnd() * (b[3] - b[1]); if (G.sidoAtXY(x, y) >= 0) out.push([x, y]); }
    return out;
  };
  // 무작위로 sims번 뿌려 본 평균 최근린 거리(작은 순서) — 실제 값이 그 가운데 어디쯤인지 봄
  G.simulate = function (n, sims, seed) {
    var rnd = G.rng(seed), out = [];
    for (var s = 0; s < sims; s++) out.push(G.meanNN(G.randomXY(n, rnd)));
    return out.sort(function (a, b) { return a - b; });
  };
  // 서로 r(km) 안에 있는 짝의 수 — 거리마다 이렇게 세어 무작위와 견주는 것이 리플리의 K 함수의 생각이에요
  G.pairsWithin = function (xy, r) {
    var c = 0, rm = r * 1000;
    for (var i = 0; i < xy.length; i++) for (var j = i + 1; j < xy.length; j++) if (Math.hypot(xy[i][0] - xy[j][0], xy[i][1] - xy[j][1]) <= rm) c++;
    return c;
  };
  // 무작위 실험: 점 n개를 sims번 뿌려, 번마다 평균 최근린 거리와 r(km) 안의 짝 수를 적음
  G.experiment = function (n, sims, seed, r) {
    var rnd = G.rng(seed), mnn = [], pairs = [];
    for (var s = 0; s < sims; s++) { var xy = G.randomXY(n, rnd); mnn.push(G.meanNN(xy)); pairs.push(G.pairsWithin(xy, r)); }
    return { n: n, sims: sims, seed: seed, r: r, mnn: mnn, pairs: pairs };
  };
  G.mean = function (a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; };
  G.pseudoP = function (sorted, obs) { var c = 0; while (c < sorted.length && sorted[c] <= obs) c++; return (c + 1) / (sorted.length + 1); };

  // 커널 밀도 추정(가우스 커널, 대역폭 h km): 격자 칸 가운데의 밀도(1,000km²에 몇 곳). 그릴 때는 땅인 칸(grid.land)만 칠해요
  var MASKS = {};
  G.grid = function (cell) {           // 테두리 상자를 cell(km) 칸으로 나눈 격자와 땅 가림막
    if (MASKS[cell]) return MASKS[cell];
    var b = G.BOX, c = cell * 1000, nx = Math.ceil((b[2] - b[0]) / c), ny = Math.ceil((b[3] - b[1]) / c), land = new Uint8Array(nx * ny);
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) land[j * nx + i] = G.sidoAtXY(b[0] + (i + 0.5) * c, b[1] + (j + 0.5) * c) >= 0 ? 1 : 0;
    return (MASKS[cell] = { cell: cell, x0: b[0], y0: b[1], nx: nx, ny: ny, land: land });
  };
  G.kdeAt = function (xy, h, x, y) {   // (x, y)의 밀도, 1km²당
    var s = 0, hm = h * 1000;
    for (var k = 0; k < xy.length; k++) { var dx = x - xy[k][0], dy = y - xy[k][1]; s += Math.exp(-(dx * dx + dy * dy) / (2 * hm * hm)); }
    return s / (xy.length * 2 * Math.PI * h * h);
  };
  G.kde = function (xy, h, cell) {
    var g = G.grid(cell || 8), c = g.cell * 1000, v = new Float32Array(g.nx * g.ny), max = 0, at = -1;
    for (var j = 0; j < g.ny; j++) for (var i = 0; i < g.nx; i++) {
      var k = j * g.nx + i;
      v[k] = G.kdeAt(xy, h, g.x0 + (i + 0.5) * c, g.y0 + (j + 0.5) * c) * xy.length * 1000;   // 1,000km²에 몇 곳
      if (v[k] > max) { max = v[k]; at = k; }
    }
    return { grid: g, v: v, max: max, at: at };
  };
  // 밀도 지도의 봉우리: 둘레 여덟 칸보다 높은 칸 (높은 순서)
  G.peaks = function (kd, minShare) {
    var g = kd.grid, out = [];
    for (var j = 0; j < g.ny; j++) for (var i = 0; i < g.nx; i++) {
      var v = kd.v[j * g.nx + i]; if (!(v >= kd.max * (minShare || 0.25))) continue;
      var top = true;
      for (var dj = -1; dj <= 1 && top; dj++) for (var di = -1; di <= 1; di++) {
        if (!di && !dj) continue; var a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= g.nx || b >= g.ny) continue;
        var w = kd.v[b * g.nx + a]; if (w > v || (w === v && (dj < 0 || (dj === 0 && di < 0)))) { top = false; break; }
      }
      if (top) out.push({ i: i, j: j, v: v, x: g.x0 + (i + 0.5) * g.cell * 1000, y: g.y0 + (j + 0.5) * g.cell * 1000 });
    }
    return out.sort(function (p, q) { return q.v - p.v; });
  };
  // 격자로 세기: cell(km) 칸마다 점의 수. (ox, oy)는 격자를 밀어 놓는 거리(km). 땅에 걸친 칸만 남김
  G.quadrat = function (xy, cell, ox, oy) {
    var b = G.BOX, c = cell * 1000, x0 = b[0] - (ox || 0) * 1000, y0 = b[1] - (oy || 0) * 1000;
    var nx = Math.ceil((b[2] - x0) / c), ny = Math.ceil((b[3] - y0) / c), n = new Uint16Array(nx * ny), land = new Uint8Array(nx * ny);
    var sub = 4;
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) {
      var hit = 0;
      for (var a = 0; a < sub && !hit; a++) for (var d = 0; d < sub; d++) if (G.sidoAtXY(x0 + (i + (a + 0.5) / sub) * c, y0 + (j + (d + 0.5) / sub) * c) >= 0) { hit = 1; break; }
      land[j * nx + i] = hit;
    }
    xy.forEach(function (p) { var i = Math.floor((p[0] - x0) / c), j = Math.floor((p[1] - y0) / c); if (i >= 0 && j >= 0 && i < nx && j < ny) { n[j * nx + i]++; land[j * nx + i] = 1; } });
    var max = 0, at = -1; for (var k = 0; k < n.length; k++) if (n[k] > max) { max = n[k]; at = k; }
    return { cell: cell, x0: x0, y0: y0, nx: nx, ny: ny, n: n, land: land, max: max, at: at };
  };

  /* ---------- 6. 공간 자기상관 ---------- */
  // 격자의 이웃: 'rook'(변이 닿는 칸) | 'queen'(꼭짓점만 닿아도)
  G.gridNeighbors = function (nx, ny, kind) {
    var out = [];
    for (var j = 0; j < ny; j++) for (var i = 0; i < nx; i++) {
      var nb = [];
      for (var dj = -1; dj <= 1; dj++) for (var di = -1; di <= 1; di++) {
        if ((!di && !dj) || (kind !== 'queen' && di && dj)) continue;
        var a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < nx && b < ny) nb.push(b * nx + a);
      }
      out.push(nb);
    }
    return out;
  };
  // 모란 지수: 이웃 가중치는 줄마다 합이 1(이웃 평균). I = Σ zᵢ·(이웃 z의 평균) ÷ Σ zᵢ²
  G.moran = function (values, nbrs) {
    var n = values.length, m = 0; for (var i = 0; i < n; i++) m += values[i]; m /= n;
    var num = 0, den = 0, used = 0;
    for (i = 0; i < n; i++) {
      var z = values[i] - m; den += z * z;
      if (!nbrs[i].length) continue;
      var lag = 0; for (var k = 0; k < nbrs[i].length; k++) lag += values[nbrs[i][k]] - m;
      num += z * lag / nbrs[i].length; used++;
    }
    return den ? (n / used) * num / den : 0;
  };
  // 순열 검정: 값을 sims번 섞어 본 I 가운데 실제 I 이상인 비율 (한쪽 검정)
  G.moranTest = function (values, nbrs, sims, seed) {
    var I = G.moran(values, nbrs), rnd = G.rng(seed), v = values.slice(), ge = 0, sum = 0;
    for (var s = 0; s < sims; s++) {
      for (var i = v.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = v[i]; v[i] = v[j]; v[j] = t; }
      var x = G.moran(v, nbrs); sum += x; if (x >= I) ge++;
    }
    return { I: I, p: (ge + 1) / (sims + 1), mean: sum / sims, expected: -1 / (values.length - 1) };
  };
  G.shuffle = function (values, seed) {
    var rnd = G.rng(seed), v = values.slice();
    for (var i = v.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)), t = v[i]; v[i] = v[j]; v[j] = t; }
    return v;
  };

  /* ---------- 7. 데이터: 배경지 서른 곳 ---------- */
  G.PLACES = DATA.places.map(function (r, i) {
    var p = { i: i, title: r[0], author: r[1], year: r[2], place: r[3], lat: r[4], lon: r[5], long: !!r[6] };
    p.xy = G.project(p.lon, p.lat);
    return p;
  });
  G.XY = G.PLACES.map(function (p) { return p.xy; });
  G.JOIN = G.join(G.PLACES);
  G.PLACES.forEach(function (p, i) { p.sido = G.JOIN.of[i].idx; });
  G.byPlace = function (name) { return G.PLACES.filter(function (p) { return p.place === name; })[0]; };
  G.byTitle = function (t) { return G.PLACES.filter(function (p) { return p.title === t; })[0]; };
  G.sidoIdx = function (short) { for (var i = 0; i < G.SIDO.length; i++) if (G.SIDO[i].short === short) return i; return -1; };
  G.WORLD = DATA.world.map(function (d) { var out = new Array(d.length), x = 0, y = 0; for (var i = 0; i < d.length; i += 2) { x += d[i]; y += d[i + 1]; out[i] = x / 10; out[i + 1] = y / 10; } return out; });
  // 글 쪽지에 쓰는 제목 표기: 장편은 『』, 단편은 「」
  G.cite = function (p) { return (p.long ? '『' : '「') + p.title + (p.long ? '』' : '」'); };
})();
