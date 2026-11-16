/* 공간 분석 튜토리얼 — 플레이어, 직접 해 보기, 놀이터, 퀴즈, 영상 추출
 * 계산은 geo.js(GEO), 그림은 scenes.js(EV)가 맡습니다.
 */
(() => {
'use strict';
const EXPORT = location.hash === '#export';                // 영상 추출 모드 (../tools/render-video.cjs가 엶)
if (EXPORT) document.body.classList.add('export');
const $ = id => document.getElementById(id);
const G = window.GEO, EV = window.EV, S = EV.S, P = G.PLACES, SIDO = G.SIDO, C = EV.calc;
const { CHAPTERS, CAPTIONS, END, POSTER } = EV;
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const fmtT = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f0 = x => G.fmt(x, 0), f1 = x => G.fmt(x, 1), f2 = x => G.fmt(x, 2);
const comma = x => Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const cv = $('cv'), ctx = cv.getContext('2d');

/* =========================================================
   1. 글꼴 — 캔버스에 쓰는 글자를 모두 미리 받음
   ========================================================= */
const F = EV.fonts;
const FONT_SET = [[700, F.FD], [800, F.FD], [400, F.FB], [500, F.FB], [600, F.FB], [700, F.FB], [400, F.FM], [500, F.FM], [600, F.FM], [700, F.FM]];
const loadFonts = text => Promise.race([
  Promise.all(FONT_SET.map(([w, f]) => document.fonts.load(`${w} 20px ${f}`, text).catch(() => null))),
  new Promise(r => setTimeout(r, 15000)),
]).then(() => document.fonts.ready);

/* =========================================================
   2. 영상 추출 — 사이트 공통 렌더러가 쓰는 약속
   ========================================================= */
if (EXPORT) {
  cv.width = 1920; cv.height = 1080;
  const ready = new Promise(res => EV.collectText(res)).then(loadFonts);
  window.DH_EXPORT = {
    title: '이야기에는 주소가 있다 — 공간 · 지리정보 분석의 기본',
    duration: END,
    chapters: CHAPTERS.map(c => ({ id: c.id, title: c.title, start: c.t })),
    captions: CAPTIONS.map(([start, end, text]) => ({ start, end, text })),
    ready: () => ready,
    frame(t, fps, q) { EV.render(ctx, t, { caption: true }); return cv.toDataURL('image/jpeg', q || 0.95); },
  };
  return;
}

/* =========================================================
   3. 플레이어
   ========================================================= */
let T = 0, playing = false, started = false, speed = 1, dirty = true, lastTs = 0, ccOn = true;
const playBtn = $('playBtn'), bigPlay = $('bigPlay'), seekEl = $('seek'), timeLbl = $('timeLbl'), capBox = $('cap'), capText = $('capText');
const ICON = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>',
  replay: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/></svg>',
};
let lastBtn = '', lastCap = null, lastChap = -1;
function syncUI() {
  // 단추 아이콘은 상태가 바뀔 때만 교체 (매 프레임 바꾸면 누르는 사이에 클릭이 사라짐)
  const btn = playing ? 'pause' : T >= END - 0.01 ? 'replay' : 'play';
  if (btn !== lastBtn) { lastBtn = btn; playBtn.innerHTML = ICON[btn]; playBtn.setAttribute('aria-label', btn === 'pause' ? '일시정지 (스페이스)' : btn === 'replay' ? '처음부터 다시 (스페이스)' : '재생 (스페이스)'); }
  seekEl.value = T;
  timeLbl.textContent = `${fmtT(T)} / ${fmtT(END)}`;
  const cap = started ? EV.captionAt(T) : '재생 단추를 누르면 시작해요. 아무 때나 멈추고 지도의 점을 눌러 보세요.';
  if (cap !== lastCap) { lastCap = cap; capText.innerHTML = esc(cap).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') || '&nbsp;'; }
  const ci = EV.chapterAt(T);
  if (ci !== lastChap) { lastChap = ci; document.querySelectorAll('.chap').forEach((b, i) => b.setAttribute('aria-current', String(i === ci))); buildLab(); }
}
function play() {
  if (T >= END - 0.01) T = 0;
  const had = Object.keys(S).some(k => k !== 'sel' && k !== 'center' && S[k] != null) || S.center === false;
  EV.resetS();                                          // 재생하면 화면은 다시 영상 흐름대로
  playing = true; started = true; bigPlay.hidden = true; NARR.reset(); syncUI(); dirty = true;
  if (had) buildLab();
}
function pause() { playing = false; NARR.reset(); syncUI(); dirty = true; }
function seek(t) { T = clamp(t, 0, END); started = true; bigPlay.hidden = true; NARR.reset(); syncUI(); dirty = true; }
function loop(ts) {
  const dt = lastTs ? Math.min(0.1, (ts - lastTs) / 1000) : 0; lastTs = ts;
  if (playing) {
    T = NARR.hold(T, T + dt * speed);                    // 음성 해설이 읽는 중이면 자막 끝에서 기다림
    if (T >= END) { T = END; playing = false; NARR.reset(); }
    syncUI(); NARR.sync(T, playing); dirty = true;
  }
  if (dirty) { dirty = false; EV.render(ctx, started ? T : POSTER); }
  requestAnimationFrame(loop);
}
function resize() {
  const r = $('screen').getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
  cv.width = Math.max(1, Math.round(r.width * d)); cv.height = Math.max(1, Math.round(r.height * d)); dirty = true;
}
// '직접 해 보기'로 상태를 바꾸면 영상은 멈추고 바뀐 그림을 보여 줌
function changed(rebuild) {
  if (playing) pause();
  if (!started) { started = true; bigPlay.hidden = true; T = Math.max(T, CHAPTERS[1].t - 0.1); syncUI(); }   // 재생 전에 만지면 첫 장면의 지도부터
  dirty = true; if (rebuild) buildLab(rebuild === true ? null : rebuild);
}

/* =========================================================
   4. 음성 해설 — 사이트 공통 부품(../shared/narration.js)
   ========================================================= */
const NARR = (window.DH && DH.narration) ? DH.narration({
  captions: CAPTIONS.map(([start, end, text]) => ({ start, end, text })),
  // 이 튜토리얼의 읽기 규칙 (→, ×, ÷ 같은 기호와 괄호 속 영어 이름은 공통 부품이 처리)
  read: [
    [/[「」『』]/g, ''], [/\(MAUP\)/g, ''], [/GIS/g, '지아이에스'], [/EPSG 5179/g, '이피에스지 오일칠구'],
    [/1,000제곱킬로미터/g, '천 제곱킬로미터'], [/−1/g, '마이너스 1'],
    // 세는 말은 우리말 수로 읽어요
    [/10곳/g, '열 곳'], [/5곳/g, '다섯 곳'], [/4곳/g, '네 곳'], [/6곳/g, '여섯 곳'], [/7곳/g, '일곱 곳'],
    [/10쌍/g, '열 쌍'], [/7쌍/g, '일곱 쌍'], [/1\.3쌍/g, '일 점 삼 쌍'], [/78번/g, '일흔여덟 번'], [/999번/g, '구백구십구 번'],
    [/18개/g, '열여덟 개'], [/2배/g, '두 배'], [/4배/g, '네 배'],
  ],
  rate: () => speed,
  holdBefore: 0.05,
}) : { supported: false, reset() {}, hold: (T, next) => next, sync() {} };

/* =========================================================
   5. 자주 쓰는 조각
   ========================================================= */
const BP = G.byPlace('평창 봉평'), SL = G.byPlace('춘천 실레마을'), PS = G.byPlace('하동 평사리');
const placeSelect = (id, val, label) => `<select class="sel" id="${id}" aria-label="${esc(label)}">${P.map(p => `<option value="${p.i}"${p.i === val ? ' selected' : ''}>${esc(p.place)} · ${esc(p.title)}</option>`).join('')}</select>`;
const flowBtn = '<div class="row"><button class="btn ghost" type="button" data-flow>영상 흐름으로</button></div>';
const kv = rows => `<dl class="kv">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
const blist = rows => `<div class="blist">${rows.map(([a, b]) => `<div class="r"><span>${a}</span><span class="x">${b}</span></div>`).join('')}</div>`;
const nearestPlace = q => P.map(p => ({ p, km: G.haversine(q, p) })).sort((a, b) => a.km - b.km)[0];
const cur = () => P[S.sel == null ? BP.i : S.sel];

/* =========================================================
   6. 장면별 '직접 해 보기' — 장이 바뀌거나 직접 고를 때만 다시 만듦
   ========================================================= */
const LABS = {
  intro: () => {
    const p = cur(), nn = C.NN[p.i];
    return `<h2>직접 해 보기</h2><h3>배경지 하나 들여다보기</h3>
      <div class="row"><label for="labSel">배경지</label>${placeSelect('labSel', p.i, '배경지')}</div>
      ${kv([['작품', `${esc(G.cite(p))} (${esc(p.author)}${p.year ? ', ' + p.year : ''})`], ['위도, 경도', `${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}`], ['시도', esc(SIDO[p.sido].name)], ['가장 가까운 배경지', `${esc(P[nn.j].place)} · ${f1(nn.km)}km`]])}
      <p class="note">화면의 점을 눌러도 골라져요. 좌표는 마을이나 거리 가운데쯤의 어림값이에요.</p>`;
  },
  coord: () => {
    const lat = S.lat == null ? BP.lat : S.lat, lon = S.lon == null ? BP.lon : S.lon;
    return `<h2>직접 해 보기</h2><h3>좌표를 움직여 보기</h3>
      <div class="row"><label for="labLat">위도</label><input type="range" id="labLat" min="33.1" max="38.6" step="0.01" value="${lat}"><output id="labLatOut">${lat.toFixed(2)}°</output></div>
      <div class="row"><label for="labLon">경도</label><input type="range" id="labLon" min="124.8" max="130.9" step="0.01" value="${lon}"><output id="labLonOut">${lon.toFixed(2)}°</output></div>
      <div id="labCoordOut"></div>${flowBtn}
      <p class="note">막대를 움직이면 지도의 십자선이 따라 움직여요. 위도는 남북, 경도는 동서예요.</p>`;
  },
  vector: () => {
    const L = S.layers || { poly: true, line: true, point: true }, p = cur();
    return `<h2>직접 해 보기</h2><h3>레이어 켜고 끄기</h3>
      <div class="row">${[['point', '점 · 배경지'], ['line', '선 · 길'], ['poly', '면 · 시도']].map(([k, s]) => `<label class="chk"><input type="checkbox" data-layer="${k}"${L[k] ? ' checked' : ''}> ${s}</label>`).join('')}</div>
      <div class="row"><label for="labSel">점 하나의 속성</label>${placeSelect('labSel', p.i, '배경지')}</div>
      ${kv([['작품', esc(G.cite(p))], ['작가', esc(p.author)], ['발표 연도', p.year || '알 수 없음'], ['위도', p.lat.toFixed(4)], ['경도', p.lon.toFixed(4)]])}
      <p class="note">도형(어디에)과 속성(무엇이)이 한 줄로 묶여 있어요.</p>`;
  },
  proj: () => {
    const mix = S.mix == null ? 100 : Math.round(S.mix * 100), lat = S.plat == null ? 60 : S.plat;
    return `<h2>직접 해 보기</h2><h3>두 도법 사이를 오가기</h3>
      <div class="row"><label for="labMix">그대로</label><input type="range" id="labMix" min="0" max="100" value="${mix}" aria-label="플레이트 카레 도법에서 메르카토르 도법으로"><span>메르카토르</span></div>
      <div class="row"><label for="labPlat">위도</label><input type="range" id="labPlat" min="0" max="80" step="1" value="${lat}"><output id="labPlatOut">${lat}°</output></div>
      <div id="labProjOut"></div>${flowBtn}
      <p class="note">주황색 원은 지구 위에서 모두 반지름 600km예요. 지도에서 크기나 모양이 달라 보이면 그만큼 왜곡된 거예요.</p>`;
  },
  dist: () => {
    const a = P[S.da == null ? SL.i : S.da], b = P[S.db == null ? PS.i : S.db];
    return `<h2>직접 해 보기</h2><h3>두 곳 사이의 거리</h3>
      <div class="row">${placeSelect('labDa', a.i, '첫째 곳')}</div><div class="row">${placeSelect('labDb', b.i, '둘째 곳')}</div>
      ${a === b ? '<p class="note">서로 다른 두 곳을 골라 주세요.</p>' : kv([['대원 거리 (하버사인)', `<span class="hl">${f1(G.haversine(a, b))}km</span>`], ['평면 거리 (EPSG:5179)', `${f1(G.planar(a, b))}km`], ['각도 차이 × 111', `${f1(G.naive(a, b))}km`]])}
      <p class="note">동서로 멀수록 ‘각도 차이 × 111’이 크게 틀려요. 화면의 점을 누르면 둘째 곳이 바뀌어요.</p>`;
  },
  join: () => {
    const br = S.buf == null ? 50 : S.buf, bc = P[S.bufc == null ? PS.i : S.bufc], inside = G.within(P, bc, br);
    const list = S.sido == null ? [] : P.filter(p => p.sido === S.sido);
    return `<h2>직접 해 보기</h2><h3>시도 안의 점, 버퍼 안의 점</h3>
      <div class="row"><label for="labSido">시도</label><select class="sel" id="labSido"><option value="">고르지 않음</option>${SIDO.map((s, i) => `<option value="${i}"${S.sido === i ? ' selected' : ''}>${esc(s.name)} (${C.COUNTS[i]})</option>`).join('')}</select></div>
      ${S.sido == null ? '' : list.length ? blist(list.map(p => [esc(G.cite(p)), esc(p.place)])) : '<p class="note">이 목록에는 한 곳도 없어요.</p>'}
      <div class="row"><label for="labBufc">버퍼의 가운데</label>${placeSelect('labBufc', bc.i, '버퍼의 가운데')}</div>
      <div class="row"><label for="labBuf">반지름</label><input type="range" id="labBuf" min="10" max="150" step="5" value="${br}"><output id="labBufOut">${br}km</output></div>
      <p class="note" id="labBufNote">${esc(bc.place)}에서 ${br}km 안에 ${inside.length}곳</p>${flowBtn}`;
  },
  choro: () => {
    const metric = S.metric || 'dens', method = S.method || 'quantile', k = S.k || 4, vals = metric === 'count' ? C.COUNTS : C.DENS, cl = EV.classer(vals, k, method);
    const order = SIDO.map((s, i) => i).sort((a, b) => vals[b] - vals[a] || a - b);
    return `<h2>직접 해 보기</h2><h3>무엇을, 어떻게 칠할까</h3>
      <div class="set"><label>칠할 값<select class="sel" id="labMetric"><option value="dens"${metric === 'dens' ? ' selected' : ''}>넓이로 나눈 값</option><option value="count"${metric === 'count' ? ' selected' : ''}>개수</option></select></label>
      <label>단계 나누기<select class="sel" id="labMethod"><option value="quantile"${method === 'quantile' ? ' selected' : ''}>분위수</option><option value="equal"${method === 'equal' ? ' selected' : ''}>등간격</option></select></label>
      <label>단계 수<select class="sel" id="labK">${[2, 3, 4, 5].map(n => `<option${n === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <div class="tscroll" style="max-height:240px;margin-top:8px"><table class="tw"><thead><tr><th>시도</th><th>개수</th><th>넓이(km²)</th><th>1,000km²에</th><th>단계</th></tr></thead><tbody>
      ${order.map(i => `<tr><td>${esc(SIDO[i].short)}</td><td class="num">${C.COUNTS[i]}</td><td class="num">${comma(SIDO[i].area)}</td><td class="num">${f2(C.DENS[i])}</td><td class="num">${vals[i] > 0 ? cl.of(vals[i]) + 1 : '–'}</td></tr>`).join('')}</tbody></table></div>
      <p class="note">고른 설정은 오른쪽 지도에 그려져요. 0인 곳은 단계에서 빼고 따로 두었어요.</p>${flowBtn}`;
  },
  density: () => {
    const h = S.h == null ? 30 : S.h;
    return `<h2>직접 해 보기</h2><h3>대역폭 바꾸기</h3>
      <div class="row"><label for="labH">대역폭</label><input type="range" id="labH" min="5" max="100" step="1" value="${h}"><output id="labHOut">${h}km</output></div>
      <div class="row"><label class="chk"><input type="checkbox" id="labCenter"${S.center ? ' checked' : ''}> 평균 중심과 표준 거리</label></div>
      <div id="labDenOut"></div>${flowBtn}
      <p class="note">너비를 좁히면 점 하나하나가, 넓히면 큰 흐름만 보여요. 정답인 너비는 없어요. 무엇을 보고 싶은지에 달렸어요.</p>`;
  },
  pattern: () => {
    const e = EV.sim(), seed = S.seed == null ? 101 : S.seed, xy = G.randomXY(P.length, G.rng(seed)), nni = G.nni(G.XY, G.LAND_AREA);
    return `<h2>직접 해 보기</h2><h3>무작위로 다시 뿌려 보기</h3>
      <div class="row"><button class="btn" type="button" id="labSeedNext">다시 뿌리기</button><span class="note">시드 ${seed} · 화면 왼쪽 첫 지도</span></div>
      <div class="tscroll" style="margin-top:8px"><table class="tw"><thead><tr><th></th><th>이웃까지 평균</th><th>10km 안의 짝</th></tr></thead><tbody>
      <tr><td>이번에 뿌린 점</td><td class="num">${f1(G.meanNN(xy))}km</td><td class="num">${G.pairsWithin(xy, e.r)}쌍</td></tr>
      <tr><td>무작위 ${e.sims}번 평균</td><td class="num">${f1(e.meanNN)}km</td><td class="num">${f1(e.meanPairs)}쌍</td></tr>
      <tr class="on"><td>실제 배경지</td><td class="num">${f1(e.obsNN)}km</td><td class="num">${e.obsPairs}쌍</td></tr>
      <tr><td>실제만큼 치우친 횟수</td><td class="num">${e.leNN}번</td><td class="num">${e.gePairs}번</td></tr></tbody></table></div>
      <p class="note">공식으로 구한 최근린 지수는 ${f2(nni.R)}(1보다 작으면 모임)이에요. 이 공식은 땅의 가장자리를 고려하지 않아 기대 거리를 짧게 잡아요. 그래서 무작위 실험과 함께 봐요.</p>${flowBtn}`;
  },
  moran: () => {
    const cells = S.cells || EV.PAT.cluster, t = G.moranTest(cells, EV.PAT.nb, 999, 7), on = cells.filter(Boolean).length;
    return `<h2>직접 해 보기</h2><h3>내 무늬의 모란 지수</h3>
      <div class="gridpad" role="group" aria-label="칸 36개. 누르면 진한 칸과 옅은 칸이 바뀜">${cells.map((v, k) => `<button type="button" data-cell="${k}" aria-pressed="${v ? 'true' : 'false'}" aria-label="${Math.floor(k / 6) + 1}줄 ${k % 6 + 1}칸"></button>`).join('')}</div>
      <div class="row"><button class="btn ghost" type="button" data-pat="cluster">끼리끼리</button><button class="btn ghost" type="button" data-pat="shuffle">섞기</button><button class="btn ghost" type="button" data-pat="check">바둑판</button><button class="btn ghost" type="button" data-pat="stripe">줄무늬</button></div>
      ${on === 0 || on === cells.length ? '<p class="note">진한 칸과 옅은 칸이 둘 다 있어야 계산할 수 있어요.</p>' : kv([['모란 지수', `<span class="big">${f2(t.I)}</span>`], ['진한 칸 · 옅은 칸', `${on} · ${cells.length - on}`], ['999번 섞었을 때 이 값 이상인 비율', t.p.toFixed(3)]])}
      <p class="note">칸을 누르면 화면 왼쪽 무늬가 함께 바뀌어요. 배경지 서른 곳을 50km 격자로 세어 같은 계산을 하면 ${f2(G.moran(...quadVals()))}이에요.</p>${flowBtn}`;
  },
  caution: () => {
    const cell = S.cell || 100, ox = S.ox == null ? 50 : Math.min(S.ox, cell - 25), q = EV.quad(cell, ox);
    let n = 0; for (let k = 0; k < q.land.length; k++) n += q.land[k];
    return `<h2>직접 해 보기</h2><h3>격자를 바꿔 세기</h3>
      <div class="row"><label for="labCell">칸의 크기</label><input type="range" id="labCell" min="25" max="150" step="25" value="${cell}"><output>${cell}km</output></div>
      <div class="row"><label for="labOx">옆으로 밀기</label><input type="range" id="labOx" min="0" max="${cell - 25}" step="25" value="${ox}"><output>${ox}km</output></div>
      ${kv([['땅에 걸친 칸', `${n}칸`], ['가장 진한 두 칸', `<span class="hl">${q.top[0]}곳 · ${q.top[1]}곳</span>`], ['점의 수', `${P.length}곳 (그대로)`]])}
      <p class="note">고른 격자는 오른쪽 지도에 그려져요. 칸이 작아질수록 빈칸이 늘고, 커질수록 차이가 뭉개져요.</p>${flowBtn}`;
  },
  outro: () => `<h2>직접 해 보기</h2><h3>내 연구에 쓴다면</h3>
      ${kv([['좌표 얻기', '지오코딩 · 지명 사전 · 지도에서 직접'], ['좌표계', '저장은 EPSG:4326, 계산은 EPSG:5179'], ['시도 경계', '자료의 시대에 맞는 경계'], ['견주기', '무작위 실험 · 다른 격자로 다시'], ['적어 둘 것', '출처 · 고른 기준 · 좌표의 정밀도']])}
      <p><a href="#playground">놀이터</a>에서 이 페이지와 같은 계산을 내 장소 목록으로 해 보고, 같은 일을 하는 geopandas 코드를 받아 가세요.</p>`,
};
function quadVals() {            // 50km 격자로 센 값과 이웃(변이 닿은 땅 칸)
  const q = EV.quad(50, 0), idx = {}, vals = [], nb = [];
  for (let k = 0; k < q.n.length; k++) if (q.land[k]) { idx[k] = vals.length; vals.push(q.n[k]); }
  for (let k = 0; k < q.n.length; k++) if (q.land[k]) {
    const i = k % q.nx, j = Math.floor(k / q.nx), l = [];
    [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([a, b]) => { const x = i + a, y = j + b; if (x >= 0 && y >= 0 && x < q.nx && y < q.ny && q.land[y * q.nx + x]) l.push(idx[y * q.nx + x]); });
    nb.push(l);
  }
  return [vals, nb];
}
const lab = $('lab');
function buildLab(focusId) {
  const id = CHAPTERS[lastChap < 0 ? 0 : lastChap].id;
  lab.innerHTML = LABS[id]();
  if (id === 'coord') labCoord();
  if (id === 'proj') labProj();
  if (id === 'density') labDen();
  if (focusId) { const el = $(focusId) || lab.querySelector(focusId); if (el) el.focus(); }
}
function labCoord() {
  const lat = S.lat == null ? BP.lat : S.lat, lon = S.lon == null ? BP.lon : S.lon, q = { lat, lon }, loc = G.locate(q), nn = nearestPlace(q), xy = G.project(lon, lat);
  $('labCoordOut').innerHTML = kv([['시도', loc.idx < 0 ? '바다이거나 한국 밖' : esc(SIDO[loc.idx].name) + (loc.snapped ? ' (경계 바로 밖)' : '')], ['가장 가까운 배경지', `${esc(nn.p.place)} · ${f1(nn.km)}km`], ['EPSG:5179 좌표', `${comma(xy[0])}m, ${comma(xy[1])}m`]]);
}
function labProj() {
  const lat = S.plat == null ? 60 : S.plat, k = G.mercScale(lat);
  $('labProjOut').innerHTML = kv([['이 위도에서 경도 1°', `${f1(G.lonKm(lat))}km`], ['메르카토르의 길이', `${f2(k)}배`], ['메르카토르의 넓이', `<span class="hl">${f2(k * k)}배</span>`]]);
}
function labDen() {
  const h = S.h == null ? 30 : S.h, kd = C.kde(h), pk = G.peaks(kd, 0.3);
  $('labDenOut').innerHTML = kv([['가장 높은 곳', `1,000km²에 ${f2(kd.max)}곳`], ['봉우리', `${pk.length}개 (가장 높은 곳의 30% 이상)`], ['가장 높은 봉우리', esc((SIDO[G.sidoAtXY(pk[0].x, pk[0].y)] || { name: '바다' }).name)]]);
}
const stripe = () => EV.PAT.cluster.map((v, k) => k % 2);
let shuffleSeed = 20;
lab.addEventListener('click', e => {
  const t = e.target, cell = t.closest('[data-cell]'), pat = t.closest('[data-pat]');
  if (t.closest('[data-flow]')) { EV.resetS(); changed(true); }
  else if (cell) { const c = (S.cells || EV.PAT.cluster).slice(); c[+cell.dataset.cell] = c[+cell.dataset.cell] ? 0 : 1; S.cells = c; changed(`[data-cell="${cell.dataset.cell}"]`); }
  else if (pat) { const k = pat.dataset.pat; S.cells = k === 'cluster' ? EV.PAT.cluster.slice() : k === 'check' ? EV.PAT.check.slice() : k === 'stripe' ? stripe() : G.shuffle(S.cells || EV.PAT.cluster, ++shuffleSeed); changed(`[data-pat="${k}"]`); }
  else if (t.id === 'labSeedNext') { S.seed = (S.seed == null ? 101 : S.seed) + 1; changed('labSeedNext'); }
});
lab.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'labSel') { S.sel = +t.value; changed('labSel'); }
  else if (t.dataset.layer) { const L = Object.assign({ poly: true, line: true, point: true }, S.layers); L[t.dataset.layer] = t.checked; S.layers = L; changed(`[data-layer="${t.dataset.layer}"]`); }
  else if (t.id === 'labDa' || t.id === 'labDb') { S.da = +$('labDa').value; S.db = +$('labDb').value; changed(t.id); }
  else if (t.id === 'labSido') { S.sido = t.value === '' ? null : +t.value; S.buf = S.bufc = null; changed('labSido'); }
  else if (t.id === 'labBufc') { S.bufc = +t.value; S.sido = null; if (S.buf == null) S.buf = 50; changed('labBufc'); }
  else if (t.id === 'labMetric' || t.id === 'labMethod' || t.id === 'labK') { S.metric = $('labMetric').value; S.method = $('labMethod').value; S.k = +$('labK').value; changed(t.id); }
  else if (t.id === 'labCenter') { S.center = t.checked; changed('labCenter'); }
  else if (t.id === 'labCell') { S.cell = +t.value; S.ox = Math.min(S.ox == null ? 50 : S.ox, S.cell - 25); changed('labCell'); }
  else if (t.id === 'labOx') { S.ox = +t.value; if (S.cell == null) S.cell = 100; changed('labOx'); }
  else if (t.id === 'labBuf') changed('labBuf');
});
lab.addEventListener('input', e => {
  const t = e.target;
  if (t.id === 'labLat' || t.id === 'labLon') { S.lat = +$('labLat').value; S.lon = +$('labLon').value; $('labLatOut').textContent = S.lat.toFixed(2) + '°'; $('labLonOut').textContent = S.lon.toFixed(2) + '°'; labCoord(); changed(false); }
  else if (t.id === 'labMix') { S.mix = +t.value / 100; changed(false); }
  else if (t.id === 'labPlat') { S.plat = +t.value; $('labPlatOut').textContent = t.value + '°'; labProj(); if (S.mix == null) S.mix = 1; changed(false); }
  else if (t.id === 'labBuf') { S.buf = +t.value; S.sido = null; if (S.bufc == null) S.bufc = PS.i; $('labBufOut').textContent = t.value + 'km'; $('labBufNote').textContent = `${P[S.bufc].place}에서 ${t.value}km 안에 ${G.within(P, P[S.bufc], S.buf).length}곳`; changed(false); }
  else if (t.id === 'labH') { S.h = +t.value; $('labHOut').textContent = t.value + 'km'; labDen(); changed(false); }
});

/* =========================================================
   7. 놀이터 — 목록과 설정을 바꾸면 바로 다시 계산
   ========================================================= */
const DEFAULT_LIST = P.map(p => `${p.place}, ${p.lat}, ${p.lon}`).join('\n');
const PG = { pts: [], join: null, sido: null, sim: null };
// 지도(SVG): 시도 경계는 한 번만 만들고, 색과 점만 바꿈
const VW = 460, VH = 500, VS = Math.min((VW - 16) / (G.BOX[2] - G.BOX[0]), (VH - 16) / (G.BOX[3] - G.BOX[1]));
const vx = x => VW / 2 + (x - (G.BOX[0] + G.BOX[2]) / 2) * VS, vy = y => VH / 2 - (y - (G.BOX[1] + G.BOX[3]) / 2) * VS;
$('pgMap').innerHTML = `<svg class="map" viewBox="0 0 ${VW} ${VH}" role="img" aria-label="시도 경계와 장소를 그린 한국 지도">${SIDO.map((s, i) => `<path class="sd" data-sido="${i}" fill-rule="evenodd" d="${s.xy.map(poly => poly.map(r => { let d = ''; for (let k = 0; k < r.length; k += 2) d += (k ? 'L' : 'M') + vx(r[k]).toFixed(1) + ' ' + vy(r[k + 1]).toFixed(1); return d + 'Z'; }).join('')).join('')}"><title>${esc(s.name)}</title></path>`).join('')}<g id="pgDyn"></g></svg>`;
const sdPaths = Array.from(document.querySelectorAll('#pgMap path.sd')), pgDyn = $('pgDyn');
function pgParse() {
  const pts = []; let bad = 0, swapped = 0;
  $('pgData').value.split(/\n/).forEach(line => {
    if (!line.trim()) return;
    const parts = line.split(/[,\t]/).map(s => s.trim());
    let lat = parseFloat(parts[parts.length - 2]), lon = parseFloat(parts[parts.length - 1]);
    const name = parts.slice(0, -2).join(', ');
    if (parts.length < 3 || !name || !isFinite(lat) || !isFinite(lon)) { bad++; return; }
    if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) { const t = lat; lat = lon; lon = t; swapped++; }   // 위도 · 경도를 바꿔 적은 줄
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) { bad++; return; }
    const p = { i: pts.length, name, lat, lon }; p.xy = G.project(lon, lat); pts.push(p);
  });
  PG.pts = pts.slice(0, 500);
  PG.join = G.join(PG.pts);
  PG.pts.forEach((p, i) => { p.sido = PG.join.of[i].idx; });
  PG.sim = null;
  const fill = (id, def) => { const el = $(id), old = el.value; el.innerHTML = PG.pts.map(p => `<option value="${p.i}">${esc(p.name)}</option>`).join(''); el.value = old !== '' && PG.pts[+old] ? old : String(Math.min(def, Math.max(0, PG.pts.length - 1))); };
  fill('pgA', SL.i); fill('pgB', PS.i); fill('pgC', PS.i);
  if ($('pgA').value === $('pgB').value && PG.pts.length > 1) $('pgA').value = $('pgB').value === '0' ? '1' : '0';   // 두 곳이 같아지지 않게
  $('pgStat').textContent = `${PG.pts.length}곳${pts.length > 500 ? ' (앞의 500곳만)' : ''}${bad ? ` · 읽지 못한 줄 ${bad}개` : ''}${swapped ? ` · 위도와 경도가 바뀐 듯한 줄 ${swapped}개를 바로잡음` : ''}`;
  $('pgSimOut').innerHTML = '<p class="note">같은 수의 점을 한국 땅에 999번 아무렇게나 뿌려, 실제 값이 그 가운데 어디쯤인지 봐요.</p>';
  pgAll();
}
const pgPt = id => PG.pts[+$(id).value];
function pgVals() {
  const counts = PG.join.counts, fill = $('pgFill').value;
  return { counts, dens: SIDO.map((s, i) => counts[i] / s.area * 1000), fill, vals: fill === 'count' ? counts : SIDO.map((s, i) => counts[i] / s.area * 1000) };
}
function pgMap() {
  const { fill, vals } = pgVals(), k = +$('pgK').value, any = vals.some(v => v > 0);
  const cl = any ? EV.classer(vals, k, $('pgMethod').value) : null, pct = c => Math.round(24 + 76 * (k === 1 ? 1 : c / (k - 1)));
  const col = v => fill === 'none' || !cl || !(v > 0) ? '' : `color-mix(in srgb, var(--accent) ${pct(cl.of(v))}%, var(--land))`;
  sdPaths.forEach((el, i) => { el.style.fill = col(vals[i]); el.classList.toggle('on', PG.sido === i); });
  const a = pgPt('pgA'), b = pgPt('pgB'), c = pgPt('pgC'), r = +$('pgR').value, bufOn = $('pgBufOn').checked && c;
  const inside = bufOn ? new Set(G.within(PG.pts, c, r).map(o => o.i)) : new Set();
  let h = '';
  if (bufOn) h += `<circle class="buf" cx="${vx(c.xy[0]).toFixed(1)}" cy="${vy(c.xy[1]).toFixed(1)}" r="${(r * 1000 * VS).toFixed(1)}"/>`;
  if ($('pgCenter').checked && PG.pts.length > 1) { const m = G.meanCenter(PG.pts), x = vx(m.x), y = vy(m.y); h += `<circle class="sdc" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(m.sd * 1000 * VS).toFixed(1)}"/><path class="mc" d="M${(x - 8).toFixed(1)} ${y.toFixed(1)}h16M${x.toFixed(1)} ${(y - 8).toFixed(1)}v16"/>`; }
  if (a && b && a !== b) h += `<line class="seg" x1="${vx(a.xy[0]).toFixed(1)}" y1="${vy(a.xy[1]).toFixed(1)}" x2="${vx(b.xy[0]).toFixed(1)}" y2="${vy(b.xy[1]).toFixed(1)}"/>`;
  h += PG.pts.map(p => { const x = vx(p.xy[0]).toFixed(1), y = vy(p.xy[1]).toFixed(1); return `<circle class="p${bufOn && p === c ? ' c' : inside.has(p.i) ? ' in' : ''}" cx="${x}" cy="${y}" r="${bufOn && p === c ? 6 : 4.5}"/><circle class="hit" data-pt="${p.i}" cx="${x}" cy="${y}" r="11" tabindex="0" role="button" aria-label="${esc(p.name)}"><title>${esc(p.name)}</title></circle>`; }).join('');
  const labels = []; [a, b, bufOn ? c : null].forEach(p => { if (p && labels.indexOf(p) < 0) labels.push(p); });
  h += labels.map(p => { const x = vx(p.xy[0]), right = x < VW * 0.62; return `<text x="${(x + (right ? 9 : -9)).toFixed(1)}" y="${(vy(p.xy[1]) + 4.5).toFixed(1)}" text-anchor="${right ? 'start' : 'end'}">${esc(p.name)}</text>`; }).join('');
  pgDyn.innerHTML = h;
  // 범례
  const fm = fill === 'count' ? f0 : f2;
  if (fill === 'none' || !cl) $('pgLegend').innerHTML = '<span>점: 목록의 장소</span><span>십자: 평균 중심 · 점선 원: 표준 거리</span>';
  else { const edges = [cl.lo].concat(cl.br, [cl.hi]); $('pgLegend').innerHTML = `<span><i style="background:var(--land)"></i>0</span>` + Array.from({ length: k }, (_, c) => `<span><i style="background:color-mix(in srgb, var(--accent) ${pct(c)}%, var(--land))"></i>${c ? '' : fm(edges[0])}~${fm(edges[c + 1])}</span>`).join('') + `<span>${fill === 'count' ? '개수' : '1,000km²에 몇 곳'}</span>`; }
}
function pgJoin() {
  const { counts, dens, fill, vals } = pgVals(), k = +$('pgK').value, cl = vals.some(v => v > 0) ? EV.classer(vals, k, $('pgMethod').value) : null, pct = c => Math.round(24 + 76 * (k === 1 ? 1 : c / (k - 1)));
  $('pgJoin').innerHTML = `<thead><tr><th></th><th>시도</th><th>개수</th><th>넓이(km²)</th><th>1,000km²에</th></tr></thead><tbody>${SIDO.map((s, i) => `<tr data-sido="${i}"${PG.sido === i ? ' class="on"' : ''}><td class="sw"><i style="background:${fill !== 'none' && cl && vals[i] > 0 ? `color-mix(in srgb, var(--accent) ${pct(cl.of(vals[i]))}%, var(--land))` : 'var(--land)'}"></i></td><td>${esc(s.name)}</td><td class="num">${counts[i]}</td><td class="num">${comma(s.area)}</td><td class="num">${f2(dens[i])}</td></tr>`).join('')}</tbody>`;
  const snapped = PG.join.of.filter(o => o.snapped).length, names = PG.sido == null ? '' : PG.pts.filter(p => p.sido === PG.sido).map(p => p.name).join(', ');
  $('pgJoinNote').textContent = (PG.sido == null ? '줄이나 지도의 시도를 누르면 그 안의 곳을 보여 줘요.' : `${SIDO[PG.sido].name}: ${names || '한 곳도 없어요'}.`) + (PG.join.outside ? ` 어느 시도에도 들지 않은 곳 ${PG.join.outside}곳.` : '') + (snapped ? ` 경계 바로 밖(${G.SNAP_KM}km 안)이라 가까운 시도로 센 곳 ${snapped}곳.` : '');
}
function pgDist() {
  const a = pgPt('pgA'), b = pgPt('pgB');
  $('pgDist').innerHTML = !a || !b ? '<p class="note">장소가 두 곳 이상 필요해요.</p>' : a === b ? '<p class="note">서로 다른 두 곳을 골라 주세요.</p>'
    : kv([['대원 거리 (하버사인)', `<span class="big">${f1(G.haversine(a, b))}km</span>`], ['평면 거리 (EPSG:5179)', `${f1(G.planar(a, b))}km`], ['각도 차이 × 111 (틀린 방법)', `${f1(G.naive(a, b))}km`]]);
}
function pgBuf() {
  const c = pgPt('pgC'), r = +$('pgR').value;
  if (!c) { $('pgBuf').innerHTML = ''; return; }
  const list = G.within(PG.pts, c, r);
  $('pgBuf').innerHTML = `<p class="note">${esc(c.name)}에서 ${r}km 안에 <b class="hl">${list.length}곳</b></p>` + blist(list.slice(0, 12).map(o => [esc(PG.pts[o.i].name), f1(o.km) + 'km'])) + (list.length > 12 ? `<p class="note">… 그 밖에 ${list.length - 12}곳</p>` : '');
}
function pgShape() {
  const n = PG.pts.length;
  if (n < 3) { $('pgShape').innerHTML = '<p class="note">장소가 세 곳 이상 필요해요.</p>'; return; }
  const xy = PG.pts.map(p => p.xy), m = G.meanCenter(PG.pts), si = G.sidoAtXY(m.x, m.y), nni = G.nni(xy, G.LAND_AREA), r = +$('pgPairR').value;
  $('pgShape').innerHTML = kv([['평균 중심', `${f2(m.lat)}, ${f2(m.lon)} (${si < 0 ? '바다' : esc(SIDO[si].short)})`], ['표준 거리', `${f1(m.sd)}km`], ['가장 가까운 이웃까지 평균', `<span class="hl">${f1(nni.obs)}km</span>`],
    ['무작위일 때 기대 거리 (공식)', `${f1(nni.exp)}km`], ['최근린 지수 R · z', `${f2(nni.R)} · ${f2(nni.z)}`], [`${r}km 안에 있는 짝`, `<span class="hl">${G.pairsWithin(xy, r)}쌍</span>`]]);
}
function pgSim() {
  const n = PG.pts.length; if (n < 3) return;
  const xy = PG.pts.map(p => p.xy), r = +$('pgPairR').value, seed = Math.max(0, Math.floor(+$('pgSeed').value || 0)), sims = n > 200 ? 199 : 999;
  const t0 = performance.now(), e = G.experiment(n, sims, seed, r), obsNN = G.meanNN(xy), obsP = G.pairsWithin(xy, r);
  const le = e.mnn.filter(v => v <= obsNN).length, ge = e.pairs.filter(v => v >= obsP).length;
  PG.sim = { sims, seed, r };
  $('pgSimOut').innerHTML = `<div class="tscroll"><table class="tw"><thead><tr><th></th><th>이웃까지 평균</th><th>${r}km 안의 짝</th></tr></thead><tbody>
    <tr class="on"><td>내 목록</td><td class="num">${f1(obsNN)}km</td><td class="num">${obsP}쌍</td></tr>
    <tr><td>무작위 ${sims}번 평균</td><td class="num">${f1(G.mean(e.mnn))}km</td><td class="num">${f1(G.mean(e.pairs))}쌍</td></tr>
    <tr><td>무작위에서 가장 치우친 값</td><td class="num">${f1(Math.min.apply(null, e.mnn))}km</td><td class="num">${Math.max.apply(null, e.pairs)}쌍</td></tr>
    <tr><td>내 목록만큼 치우친 횟수</td><td class="num">${le}번</td><td class="num">${ge}번</td></tr>
    <tr><td>비율 (p)</td><td class="num">${((le + 1) / (sims + 1)).toFixed(3)}</td><td class="num">${((ge + 1) / (sims + 1)).toFixed(3)}</td></tr></tbody></table></div>
    <p class="note">비율이 0.05보다 작으면 우연이라고 보기 어려울 만큼 모여 있다고 흔히 말해요. 무작위 점은 한국 땅(그린 경계) 안에만 뿌려요. ${Math.round(performance.now() - t0)}ms</p>`;
}
const pyStr = s => JSON.stringify(s);
function pgCode() {
  const MAX = 40, pts = PG.pts, a = pgPt('pgA'), b = pgPt('pgB'), c = pgPt('pgC'), r = +$('pgR').value, fill = $('pgFill').value, k = +$('pgK').value, pr = +$('pgPairR').value;
  const rows = pts.slice(0, MAX).map(p => `    (${pyStr(p.name)}, ${p.lat}, ${p.lon}),`).join('\n') + (pts.length > MAX ? `\n    # … 나머지 ${pts.length - MAX}곳` : '');
  $('pgCode').textContent = `# pip install geopandas mapclassify matplotlib scikit-learn
import pandas as pd
import geopandas as gpd

df = pd.DataFrame([
${rows}
], columns=["name", "lat", "lon"])

# 위도 · 경도(EPSG:4326)로 점을 만들고, 미터 좌표계(EPSG:5179)로 옮겨요
pts = gpd.GeoDataFrame(df, geometry=gpd.points_from_xy(df.lon, df.lat), crs=4326).to_crs(5179)
sido = gpd.read_file("sido.geojson").to_crs(5179)      # 시도 경계 (이 튜토리얼의 examples/sido.geojson)

# 공간 결합: 점마다 시도 이름을 붙이고 세요
joined = gpd.sjoin(pts, sido[["name", "geometry"]].rename(columns={"name": "sido"}), how="left", predicate="within")
sido["count"] = sido["name"].map(joined.groupby("sido").size()).fillna(0)
sido["per_1000km2"] = sido["count"] / sido["area_km2"] * 1000      # 넓이로 나누기(정규화)
print(sido[["name", "count", "per_1000km2"]])
${fill === 'none' ? '' : `
# 단계구분도
ax = sido.plot(${pyStr(fill === 'count' ? 'count' : 'per_1000km2')}, scheme=${pyStr($('pgMethod').value === 'equal' ? 'equal_interval' : 'quantiles')}, k=${k}, legend=True, edgecolor="white")
pts.plot(ax=ax, color="black", markersize=8)
`}
# 거리(km): 미터 좌표계에서는 그냥 distance()
a = pts.geometry[${a ? a.i : 0}]      # ${a ? a.name : ''}
b = pts.geometry[${b ? b.i : 1}]      # ${b ? b.name : ''}
print(a.distance(b) / 1000)

# 버퍼: ${c ? c.name : ''}에서 ${r}km 안
center = pts.geometry[${c ? c.i : 0}]
print(pts[pts.distance(center) <= ${r}_000]["name"].tolist())

# 평균 중심과 가장 가까운 이웃
print(pts.geometry.x.mean(), pts.geometry.y.mean())
from sklearn.neighbors import NearestNeighbors
xy = list(zip(pts.geometry.x, pts.geometry.y))
d, _ = NearestNeighbors(n_neighbors=2).fit(xy).kneighbors(xy)
print(d[:, 1].mean() / 1000)             # 가장 가까운 이웃까지의 평균 거리(km)
from scipy.spatial.distance import pdist
print((pdist(xy) <= ${pr}_000).sum())    # ${pr}km 안에 있는 짝의 수

# 이 페이지와 똑같은 숫자(무작위 999번, 모란 지수 포함)는 examples/spatial_basics.py로 다시 계산할 수 있어요.`;
}
function pgAll() { pgMap(); pgJoin(); pgDist(); pgBuf(); pgShape(); pgCode(); }
let pgTimer = 0;
$('pgData').value = DEFAULT_LIST;
$('pgData').addEventListener('input', () => { clearTimeout(pgTimer); pgTimer = setTimeout(pgParse, 450); });
$('pgReset').addEventListener('click', () => { $('pgData').value = DEFAULT_LIST; PG.sido = null; pgParse(); });
['pgFill', 'pgMethod', 'pgCenter', 'pgBufOn'].forEach(id => $(id).addEventListener('change', () => { pgMap(); pgJoin(); pgCode(); }));
$('pgK').addEventListener('input', () => { $('pgKOut').textContent = $('pgK').value; pgMap(); pgJoin(); pgCode(); });
['pgA', 'pgB'].forEach(id => $(id).addEventListener('change', () => { pgMap(); pgDist(); pgCode(); }));
$('pgC').addEventListener('change', () => { pgMap(); pgBuf(); pgCode(); });
$('pgR').addEventListener('input', () => { $('pgROut').textContent = $('pgR').value + 'km'; pgMap(); pgBuf(); pgCode(); });
$('pgPairR').addEventListener('input', () => { $('pgPairROut').textContent = $('pgPairR').value + 'km'; pgShape(); pgCode(); });
$('pgSim').addEventListener('click', pgSim);
const pickPt = i => { $('pgB').value = $('pgA').value === String(i) ? $('pgB').value : $('pgA').value; $('pgA').value = String(i); $('pgC').value = String(i); pgMap(); pgDist(); pgBuf(); pgCode(); };
const pickSido = i => { PG.sido = PG.sido === i ? null : i; pgMap(); pgJoin(); };
$('pgMap').addEventListener('click', e => { const pt = e.target.closest('[data-pt]'), sd = e.target.closest('[data-sido]'); if (pt) pickPt(+pt.dataset.pt); else if (sd) pickSido(+sd.dataset.sido); });
$('pgMap').addEventListener('keydown', e => { const pt = e.target.closest && e.target.closest('[data-pt]'); if (pt && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickPt(+pt.dataset.pt); } });
$('pgJoin').addEventListener('click', e => { const tr = e.target.closest('tr[data-sido]'); if (tr) pickSido(+tr.dataset.sido); });
pgParse();

/* =========================================================
   8. 퀴즈 — 사이트 공통 부품(../shared/quiz.js). 답은 이 페이지의 계산으로 정함
   ========================================================= */
const QC = { bg: '#0E141B', panel: '#202B37', text: '#EEF2F5', muted: '#94A1AE', ok: '#7BE0A6', no: '#FF8E8E', key: '#FFB45E', cool: '#6FD3F2' };
const qfnt = (px, w = 600) => `${w} ${px}px ${F.FB}, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
// 6번: 면 안에 있는 점 (반직선이 경계와 만나는 횟수로)
const Q6R = [60, 30, 150, 30, 150, 120, 250, 120, 250, 30, 340, 30, 340, 170, 60, 170];
const Q6P = [[200, 72], [105, 96], [372, 104], [30, 62]];
const Q6X = Q6P.map(p => G.crossings(p[0], p[1], Q6R)), Q6IN = Q6P.map(p => G.inRing(p[0], p[1], Q6R)), Q6A = Q6IN.indexOf(true);
const Q6FIG = {
  width: 400, height: 200, label: '가운데 위가 파인 모양의 면과 점 네 개. A는 파인 곳에, B는 면의 왼쪽 부분에, C는 면의 오른쪽 바깥에, D는 왼쪽 바깥에 있음',
  pick: (x, y) => { let best = -1, bd = 24; Q6P.forEach((p, k) => { const d = Math.hypot(p[0] - x, p[1] - y); if (d < bd) { bd = d; best = k; } }); return best; },
  draw(g, st) {
    g.fillStyle = QC.bg; g.fillRect(0, 0, 400, 200);
    g.beginPath(); for (let k = 0; k < Q6R.length; k += 2) { if (k) g.lineTo(Q6R[k], Q6R[k + 1]); else g.moveTo(Q6R[k], Q6R[k + 1]); } g.closePath();
    g.fillStyle = '#2E4558'; g.fill(); g.strokeStyle = 'rgba(238,242,245,0.5)'; g.lineWidth = 1.5; g.stroke();
    Q6P.forEach((p, k) => {
      const on = st.done && k === st.answer, bad = st.done && k === st.pick && k !== st.answer;
      if (st.done) {
        g.setLineDash([5, 4]); g.strokeStyle = QC.cool; g.lineWidth = 1.2; g.beginPath(); g.moveTo(p[0], p[1]); g.lineTo(398, p[1]); g.stroke(); g.setLineDash([]);
        Q6X[k].forEach(x => { g.beginPath(); g.arc(x, p[1], 4, 0, Math.PI * 2); g.fillStyle = QC.cool; g.fill(); });
      }
      g.beginPath(); g.arc(p[0], p[1], 8, 0, Math.PI * 2); g.fillStyle = QC.key; g.fill();
      g.strokeStyle = on ? QC.ok : bad ? QC.no : st.hover === k ? QC.text : QC.bg; g.lineWidth = on || bad ? 3 : 2; g.stroke();
      g.font = qfnt(14, 700); g.fillStyle = QC.text; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round'; g.lineWidth = 4; g.strokeStyle = 'rgba(14,20,27,0.9)'; g.strokeText('ABCD'[k], p[0], p[1] - 19); g.fillText('ABCD'[k], p[0], p[1] - 19);
      if (st.done) { g.font = qfnt(12, 600); g.strokeText(`${Q6X[k].length}번`, p[0], p[1] + 20); g.fillStyle = QC.cool; g.fillText(`${Q6X[k].length}번`, p[0], p[1] + 20); }
    });
  },
};
// 9번: 모란 지수가 가장 큰 무늬
const Q9PAT = [EV.PAT.random, stripe(), EV.PAT.cluster, EV.PAT.check], Q9I = Q9PAT.map(v => G.moran(v, EV.PAT.nb)), Q9A = Q9I.indexOf(Math.max.apply(null, Q9I));
const Q9FIG = {
  width: 400, height: 136, label: '진한 칸과 옅은 칸으로 된 6×6 무늬 네 개. A는 아무렇게나 섞인 무늬, B는 세로 줄무늬, C는 진한 칸이 왼쪽 위에 몰린 무늬, D는 바둑판 무늬',
  pick: (x, y) => { if (y < 6 || y > 112) return -1; const k = Math.floor((x - 8) / 98); return k >= 0 && k < 4 && (x - 8) % 98 <= 84 ? k : -1; },
  draw(g, st) {
    g.fillStyle = QC.bg; g.fillRect(0, 0, 400, 136);
    Q9PAT.forEach((vals, k) => {
      const x0 = 8 + k * 98, y0 = 8, on = st.done && k === st.answer, bad = st.done && k === st.pick && k !== st.answer;
      vals.forEach((v, c) => { g.fillStyle = v ? '#F4C36A' : '#22303D'; g.fillRect(x0 + (c % 6) * 14 + 1, y0 + Math.floor(c / 6) * 14 + 1, 12, 12); });
      if (on || bad || st.hover === k) { g.strokeStyle = on ? QC.ok : bad ? QC.no : QC.text; g.lineWidth = on || bad ? 3 : 1.5; g.strokeRect(x0 - 2.5, y0 - 2.5, 89, 89); }
      g.font = qfnt(13, 700); g.fillStyle = QC.key; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ABCD'[k], x0 + 42, 106);
      if (st.done) { g.font = `600 12px ${F.FM}, monospace`; g.fillStyle = QC.muted; g.fillText(f2(Q9I[k]), x0 + 42, 124); }
    });
  },
};
const DMAX = C.DENS.indexOf(Math.max.apply(null, C.DENS)), Q7O = ['전남광주', '강원', '서울', '경북'], Q4O = ['2배', '4배', '1배', '8배'], Q2O = ['약 111km', '약 11km', '약 1km', '약 10m'];
const E = EV.sim(), Q5 = { a: G.byPlace('인천 차이나타운'), b: BP };
const QS = [
  { q: '공간 분석이 하는 일로 가장 알맞은 것은?', opts: ['글에 자주 나오는 낱말을 세어 주제를 찾는다', '‘어디에’ 있는지를 숫자로 적어 가까움, 포함, 모임을 따진다', '인물 사이의 관계를 점과 선으로 그린다', '문장의 감정을 점수로 매긴다'], a: 1, why: '공간 분석은 위치를 좌표로 적어 얼마나 가까운지, 어느 지역 안에 있는지, 어떻게 모여 있는지를 따져요. 낱말 세기는 텍스트 분석, 관계는 네트워크 분석, 감정 점수는 감정분석이에요.' },
  { q: '위도를 소수 둘째 자리까지(예: 37.61°) 적으면 어느 정도까지 가려낼 수 있을까요?', opts: Q2O, a: Q2O.indexOf(`약 ${f0(G.latKm() * 0.01)}km`), why: `위도 1°는 약 ${f0(G.latKm())}km예요. 0.01°는 그 100분의 1이라 약 ${f1(G.latKm() * 0.01)}km예요. 마을 하나를 가리키기에는 충분하지만 건물 하나를 가리키려면 자리가 더 필요해요.` },
  { q: '지도의 점 하나에 붙어 있는 ‘작품 이름, 작가, 발표 연도’ 같은 표의 한 줄을 무엇이라고 할까요?', opts: ['속성', '레이어', '투영', '버퍼'], a: 0, why: '도형(어디에)마다 속성(무엇이)이 한 줄씩 붙어 있어요. 레이어는 같은 종류의 도형을 모은 한 장, 투영은 둥근 지구를 평면으로 옮기는 방법, 버퍼는 일정한 거리 안쪽의 영역이에요.' },
  { q: '메르카토르 도법에서 위도 60°의 땅은 넓이가 실제의 몇 배로 그려질까요?', opts: Q4O, a: Q4O.indexOf(`${f0(Math.pow(G.mercScale(60), 2))}배`), why: `메르카토르에서는 길이가 1 ÷ cos(위도)배로 늘어나요. 위도 60°에서 길이는 ${f0(G.mercScale(60))}배, 넓이는 그 제곱인 ${f0(Math.pow(G.mercScale(60), 2))}배예요. 그래서 극지방에 가까운 땅이 실제보다 훨씬 커 보여요.` },
  { q: `인천에서 봉평까지 경도 차이 ${f2(Math.abs(Q5.a.lon - Q5.b.lon))}°에 111km를 곱하면 ${f0(Math.abs(Q5.a.lon - Q5.b.lon) * 111)}km인데, 실제 거리는 ${f0(G.haversine(Q5.a, Q5.b))}km예요. 왜 다를까요?`, opts: ['지도가 오래되어서', '봉평이 산속에 있어서', '위도 1°의 길이가 곳마다 크게 달라서', '경도 1°의 길이는 적도에서 멀수록 짧아져서'], a: 3, why: `경도 1°는 적도에서 약 ${f0(G.lonKm(0))}km지만, 이 위도에서는 약 ${f0(G.lonKm(Q5.a.lat))}km예요. 각도는 길이가 아니라서, 대원 거리를 계산하거나 미터 좌표계로 옮겨서 재야 해요.` },
  { q: '색칠한 면 안에 있는 점은 어느 것일까요? 점을 누르거나 아래 단추를 고르세요.', opts: ['A', 'B', 'C', 'D'], figure: Q6FIG, a: Q6A, why: `점에서 오른쪽으로 선을 그어 경계와 만나는 횟수를 세요. A는 ${Q6X[0].length}번, B는 ${Q6X[1].length}번, C는 ${Q6X[2].length}번, D는 ${Q6X[3].length}번이에요. 홀수 번인 ${'ABCD'[Q6A]}만 안에 있어요. A는 면에 둘러싸여 보이지만 파인 곳이라 밖이에요.` },
  { q: '배경지 수를 시도의 넓이로 나누면(1,000km²에 몇 곳) 가장 진해지는 곳은?', opts: Q7O, a: Q7O.indexOf(SIDO[DMAX].short), why: `개수는 서울과 전남광주가 ${C.COUNTS[DMAX]}곳으로 같지만, 서울은 훨씬 좁아요. 넓이로 나누면 서울은 ${f2(C.DENS[DMAX])}, 전남광주는 ${f2(C.DENS[G.sidoIdx('전남광주')])}이에요. 이렇게 나누는 일이 정규화예요.` },
  { q: `10km 안에 있는 가까운 짝이 실제로는 ${E.obsPairs}쌍인데, 무작위로 ${E.sims}번 뿌렸을 때는 가장 많아도 ${E.maxPairs}쌍이었어요. 알맞은 해석은?`, opts: ['가까운 거리에서는 우연이라고 보기 어려울 만큼 모여 있다', '배경지는 무작위로 흩어져 있다', '무작위 실험이 잘못되었다', '한국 소설은 모두 서울을 배경으로 한다'], a: 0, why: `무작위 ${E.sims}번 가운데 실제 값에 이른 경우가 ${E.gePairs}번이니, 우연히 이렇게 되기는 어려워요. 다만 이것은 ‘이 목록’의 이야기예요. 목록을 고른 방식이 결과에 담겨 있어요.` },
  { q: '진한 칸과 옅은 칸이 18개씩인 네 무늬 가운데 모란 지수가 가장 큰 것은? 무늬를 누르거나 아래 단추를 고르세요.', opts: ['A', 'B', 'C', 'D'], figure: Q9FIG, a: Q9A, why: `이웃한 칸끼리 색이 같을수록 모란 지수가 커요. A ${f2(Q9I[0])}, B ${f2(Q9I[1])}, C ${f2(Q9I[2])}, D ${f2(Q9I[3])}이에요. 칸의 수는 모두 같은데, 놓인 자리만으로 값이 달라져요.` },
  { q: '같은 점을 세는데 격자를 옆으로 조금 밀었더니 가장 진한 칸의 값이 7에서 10으로 바뀌었어요. 이 현상의 이름은?', opts: ['분포 가설', '지오코딩', '공간 단위 문제(MAUP)', '네거티브 샘플링'], a: 2, why: '지역을 나누는 크기와 경계에 따라 결과가 달라지는 문제예요. 행정 구역이 바뀌어도 같은 일이 생겨요. 그래서 나눈 방법을 밝히고, 다른 방법으로도 세어 확인해요.' },
];
if (QS[1].a !== 2 || QS[3].a !== 1 || Q6A !== 1 || QS[6].a !== 2 || Q9A !== 2 || Q6IN.filter(Boolean).length !== 1) console.warn('공간 분석 퀴즈: 계산한 정답이 해설과 다릅니다.');
DH.quiz({
  list: $('quizList'), score: $('quizScore'), reset: $('quizReset'), questions: QS,
  done: (ok, total) => ok === total ? '공간 분석의 기본을 모두 이해했네요!' : ok >= 7 ? '거의 다 왔어요. 틀린 문제의 해설을 읽어 보세요.' : '영상의 해당 장면을 다시 보고 도전해 보세요.',
});

/* =========================================================
   9. 조작
   ========================================================= */
playBtn.addEventListener('click', () => playing ? pause() : play());
bigPlay.addEventListener('click', () => { T = 0; play(); });
seekEl.addEventListener('input', () => seek(parseFloat(seekEl.value)));
$('speed').addEventListener('change', e => { speed = parseFloat(e.target.value); });
$('ccBtn').addEventListener('click', e => { ccOn = !ccOn; e.currentTarget.setAttribute('aria-pressed', String(ccOn)); capBox.classList.toggle('off', !ccOn); });
$('fsBtn').addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  else if ($('player').requestFullscreen) $('player').requestFullscreen().catch(() => {});
});
document.addEventListener('fullscreenchange', () => setTimeout(resize, 60));
if (NARR.supported) DH.narration.bind(NARR, $('ttsBtn'), $('ttsNote'), { onEnable() { if (!started) { T = 0; play(); } } });
else $('ttsBtn').hidden = true;
document.addEventListener('keydown', e => {
  const tg = e.target;
  if (tg.closest && tg.closest('input, select, textarea, #lab, #playground, #quiz, #glossary')) return;   // 직접 해 보기·놀이터·퀴즈에서 누른 키는 영상을 건드리지 않음
  if (tg.closest && tg.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const ci = EV.chapterAt(T);
  if (e.key === ' ' || e.key === 'k') { e.preventDefault(); playing ? pause() : play(); }
  else if (e.key === 'ArrowRight' && e.shiftKey) { e.preventDefault(); if (ci + 1 < CHAPTERS.length) seek(CHAPTERS[ci + 1].t); }
  else if (e.key === 'ArrowLeft' && e.shiftKey) { e.preventDefault(); seek(CHAPTERS[T - CHAPTERS[ci].t < 1.5 && ci > 0 ? ci - 1 : ci].t); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); seek(T + 5); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); seek(T - 5); }
  else if (e.key === 'c') $('ccBtn').click();
  else if (e.key === 'f') $('fsBtn').click();
  else if (e.key === 'v' && !$('ttsBtn').hidden) $('ttsBtn').click();
});
CHAPTERS.forEach((ch, i) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'chap';
  b.innerHTML = `<span class="n">${ch.n}</span><span class="tt">${esc(ch.title)}<small>${esc(ch.sub)}</small></span><span class="tm">${fmtT(ch.t)}</span>`;
  b.addEventListener('click', () => { seek(ch.t + 0.01); if (!playing) play(); });
  $('chapters').appendChild(b);
  if (i) { const t = document.createElement('i'); t.style.left = `calc(${ch.t / END * 100}% - 1px)`; $('ticks').appendChild(t); }
});
seekEl.max = END;
// 화면 누르기: 배경지 점 → 그 곳 고르기, 무늬의 칸 → 칸 바꾸기, 빈 곳 → 재생/일시정지
const toLogical = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * EV.W, (e.clientY - r.top) / r.height * EV.H]; };
const hitAt = (x, y) => {
  if (!started) return null;
  const hs = EV.hits().filter(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
  return hs.sort((a, b) => Math.hypot(a.x + a.w / 2 - x, a.y + a.h / 2 - y) - Math.hypot(b.x + b.w / 2 - x, b.y + b.h / 2 - y))[0] || null;
};
cv.addEventListener('click', e => {
  if (!started) { T = 0; play(); return; }
  const h = hitAt(...toLogical(e)), id = CHAPTERS[EV.chapterAt(T)].id;
  if (h && h.kind === 'place') {
    S.sel = h.i;
    if (id === 'dist') { S.da = S.da == null ? SL.i : S.da; S.db = h.i; }
    else if (id === 'join') { S.bufc = h.i; S.sido = null; if (S.buf == null) S.buf = 50; }
    changed(true);
  } else if (h && h.kind === 'cell') { const c = (S.cells || EV.PAT.cluster).slice(); c[h.k] = c[h.k] ? 0 : 1; S.cells = c; changed(true); }
  else playing ? pause() : play();
});
cv.addEventListener('mousemove', e => { cv.style.cursor = hitAt(...toLogical(e)) ? 'pointer' : 'default'; });
// 주소 끝 #c-장면이름 으로 바로 가기 (예: index.html#c-density)
const deep = CHAPTERS.find(c => location.hash === '#c-' + c.id);
if (deep) { T = deep.t + 0.5; started = true; bigPlay.hidden = true; }

new ResizeObserver(resize).observe($('screen'));
resize(); syncUI();
requestAnimationFrame(loop);
// 글꼴: 먼저 자막·문장 글자를 받고, 영상 전체의 글자는 조금씩 모아 이어서 받음
loadFonts(EV.baseText()).then(() => { dirty = true; });
setTimeout(() => EV.collectText(text => loadFonts(text).then(() => { dirty = true; }), 8), 400);
})();
