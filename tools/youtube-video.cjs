#!/usr/bin/env node
/* 유튜브용 영상 만들기 — 음성 해설이 들어간 MP4, 썸네일, 설명란 글, 자막 파일
 *
 *   node tools/youtube-video.cjs <폴더>                  모두 만들기
 *   node tools/youtube-video.cjs <폴더> --no-video       영상은 빼고 썸네일 · 설명란 · 자막만 (금방 끝남)
 *   node tools/youtube-video.cjs <폴더> --from 60 --to 75   완성본 시각으로 한 구간만 (확인용)
 *
 * 만드는 것
 *   <폴더>/video/<폴더>-youtube.mp4      2560×1440, 30fps, 음성 포함 (git에는 안 들어감)
 *   <폴더>/youtube/upload.md             제목 · 설명 · 태그 · 고정 댓글 (유튜브 스튜디오에 붙여 넣을 글)
 *   <폴더>/youtube/captions.srt          한국어 자막 (완성본 시각)
 *   <폴더>/youtube/thumbnail.jpg         1280×720
 * 손으로 적는 것
 *   <폴더>/youtube/video.json            제목, 설명, 태그, 끝 화면 글 (아래 cfg 참고)
 *   <폴더>/youtube/thumbnail.html        썸네일 그림 (1280×720 페이지). {{frame:초}}는 그 시각의 장면 그림 주소로 바뀜
 *
 * 원리: 사이트의 음성 해설처럼 자막 하나에 음성 파일 하나(audio/narration/clips.js)를 읽습니다.
 * 말이 자막보다 길면 그 자막 동안만 장면을 천천히 흘려 말과 그림을 맞춥니다(멈춤 없음).
 * 거꾸로 말이 끝나고 오래 조용한 자막은 조금 빠르게 흘립니다.
 * 마지막 자막("이제 놀이터에서…")은 끝 화면 위에서 읽습니다.
 *
 * 옵션: --fps 30  --width 2560  --crf 17  --out 경로.mp4  --jobs 3 (장 단위로 나눠 동시에 그릴 개수)
 * 필요: Node 18+, playwright(Chromium), ffmpeg (tools/render-video.cjs와 같음)
 */
'use strict';
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const slug = args[0] && !args[0].startsWith('--') ? args[0].replace(/\/$/, '') : null;
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const DIR = slug && path.join(ROOT, slug, 'youtube');
if (!slug || !fs.existsSync(path.join(DIR, 'video.json'))) {
  console.error('쓰는 법: node tools/youtube-video.cjs <폴더>   (<폴더>/youtube/video.json이 있어야 해요)');
  process.exit(1);
}
const cfg = JSON.parse(fs.readFileSync(path.join(DIR, 'video.json'), 'utf8'));
const CHANNEL = '인문학자의 디지털 리터러시', SITE = 'dhtutorials.vercel.app';
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const FPS = +opt('fps', 30), WIDTH = +opt('width', 2560), HEIGHT = Math.round(WIDTH * 9 / 16), CRF = opt('crf', '17');
const SR = 48000;
const PART = args.includes('--part');            // 나눠 그리기에서 이 도구가 스스로 부를 때: 그림만, 소리 · 글 · 썸네일 없이
const JOBS = opt('from') || opt('to') ? 1 : Math.max(1, +opt('jobs', Math.min(3, os.cpus().length - 1)));
const LEAD = 0.15, TAIL = 0.35;                 // 자막이 뜨고 말하기까지, 말이 끝나고 다음 자막까지의 숨 (초)
const QUIET = 4.5, FAST = 1.5;                   // 말이 끝나고 이보다 오래(초) 조용하면 그 자막의 장면을 최대 FAST배까지 빠르게
const CARD_FADE = 0.6, CARD_HOLD = cfg.cardHold || 11;   // 끝 화면: 겹쳐 바뀌는 시간, 말이 끝난 뒤 남는 시간

const pad = (n, w = 2) => String(n).padStart(w, '0');
const srtTime = (s) => { const ms = Math.round(s * 1000); return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
const clock = (s) => `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
const plain = (s) => String(s).replace(/\*\*/g, '');

/* ---------- 시간표: 원래 영상의 시각 T ↔ 완성본의 시각 ---------- */
function timeline(caps) {
  const last = caps[caps.length - 1], segs = [];      // segs: 원래 [a, b) → 완성본 [A, B), 안에서는 고른 빠르기
  let t = 0, out = 0;
  const push = (b, len) => { if (b > t) { segs.push({ a: t, b, A: out, B: out + len }); out += len; t = b; } };
  caps.forEach((c) => {
    push(c.start, c.start - t);
    c.out = out;
    if (c !== last) { const d = c.end - c.start; push(c.end, Math.max(LEAD + c.sec + TAIL, Math.min(d, Math.max(d / FAST, LEAD + c.sec + QUIET)))); c.outEnd = out; }
  });
  const cardAt = last.out, total = cardAt + CARD_FADE / 2 + last.sec + CARD_HOLD;
  last.outEnd = cardAt + CARD_FADE / 2 + last.sec + TAIL;
  const toSrc = (o) => { const s = segs.find((x) => o < x.B); return s ? s.a + (o - s.A) * (s.b - s.a) / (s.B - s.A) : last.start - 1e-3; };   // 끝 화면으로 바뀌는 동안 장면은 멈춤
  const toOut = (T) => { const s = segs.find((x) => T < x.b); return s ? s.A + (T - s.a) * (s.B - s.A) / (s.b - s.a) : cardAt + (T - last.start); };
  return { cardAt, total, toSrc, toOut };
}

/* ---------- 소리: 음성 파일을 제자리에 놓고 유튜브 기준(-14 LUFS)으로 크기 맞추기 ---------- */
function makeAudio(caps, tl, tmp) {
  const mix = new Float32Array(Math.ceil(tl.total * SR));
  caps.forEach((c, i) => {
    const r = spawnSync(FFMPEG, ['-v', 'error', '-i', path.join(ROOT, slug, c.file), '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 28 });
    if (r.status !== 0) throw new Error('음성 파일을 읽지 못했어요: ' + c.file + '\n' + r.stderr);
    const pcm = new Float32Array(r.stdout.buffer.slice(r.stdout.byteOffset, r.stdout.byteOffset + (r.stdout.length & ~3)));
    c.voiceAt = c.out + (i === caps.length - 1 ? CARD_FADE / 2 : LEAD);
    const at = Math.round(c.voiceAt * SR);
    for (let k = 0; k < pcm.length && at + k < mix.length; k++) mix[at + k] += pcm[k];
  });
  const raw = path.join(tmp, 'mix.f32'), wav = path.join(tmp, 'voice.wav');
  fs.writeFileSync(raw, Buffer.from(mix.buffer));
  const inp = ['-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', raw], goal = 'loudnorm=I=-14:TP=-1.5:LRA=11';
  const m = spawnSync(FFMPEG, ['-hide_banner', ...inp, '-af', goal + ':print_format=json', '-f', 'null', '-'], { encoding: 'utf8' });
  const j = JSON.parse(m.stderr.slice(m.stderr.lastIndexOf('{'), m.stderr.lastIndexOf('}') + 1));
  const r = spawnSync(FFMPEG, ['-v', 'error', '-y', ...inp, '-af', `${goal}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`, '-ar', String(SR), '-ac', '2', wav], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return wav;
}

/* ---------- 글: 설명란, 자막 ---------- */
function writeTexts(caps, chapters, tl) {
  const marks = chapters.map((c) => ({ t: tl.toOut(c.start), title: c.title })).filter((c) => c.t < tl.cardAt - 1);
  marks.push({ t: tl.cardAt, title: '직접 해 보기' });
  marks.forEach((m, i) => { const end = i + 1 < marks.length ? marks[i + 1].t : tl.total; if (Math.floor(end) - Math.floor(m.t) < 10) console.warn(`주의: '${m.title}' 장이 10초보다 짧아요. 유튜브가 장 표시를 하지 않을 수 있어요.`); });
  const url = `https://${SITE}/${slug}/`;
  const desc = [
    ...cfg.hook, '',
    `▶ 직접 해 보기 (놀이터 · 퀴즈 · 용어집): ${url}`, '',
    ...cfg.about, '',
    '[차례]', ...marks.map((m) => `${clock(m.t)} ${m.title}`), '',
    ...(cfg.refs ? ['[더 알아보기]', ...cfg.refs, ''] : []),
    '[만든 사람]', `김용수 (한림대학교) · 전체 튜토리얼 https://${SITE}/`,
    '음성은 합성 음성입니다 (VoiceStudio, OmniVoice 모델 CC BY-NC).', '',
    cfg.hashtags.map((h) => '#' + h).join(' '),
  ].join('\n');
  const tags = cfg.tags.join(', ');
  if ([...cfg.title].length > 100) throw new Error('제목이 100자를 넘어요');
  if (Buffer.byteLength(desc) > 5000) throw new Error('설명이 5,000바이트를 넘어요');
  if (/[<>]/.test(cfg.title + desc + tags)) throw new Error('유튜브는 제목 · 설명 · 태그에 꺾쇠(< >)를 받지 않아요');
  if (tags.length > 500) throw new Error('태그가 500자를 넘어요');
  fs.writeFileSync(path.join(DIR, 'upload.md'), `<!-- tools/youtube-video.cjs가 video.json으로 만든 글. 고칠 때는 video.json을 고치고 다시 만드세요. -->

## 제목

\`\`\`
${cfg.title}
\`\`\`

## 설명

\`\`\`
${desc}
\`\`\`

## 태그

\`\`\`
${tags}
\`\`\`

## 고정 댓글

\`\`\`
${cfg.comment.join('\n')}
${url}
\`\`\`
`);
  fs.writeFileSync(path.join(DIR, 'captions.srt'), caps.map((c, i) => `${i + 1}\n${srtTime(c.out)} --> ${srtTime(c.outEnd)}\n${plain(c.text)}\n`).join('\n'));
  return marks;
}

(async () => {
  let pw; try { pw = require('playwright'); } catch (e) { console.error('playwright가 필요해요: npm install --no-save playwright && npx playwright install chromium'); process.exit(1); }
  const launch = {};
  if (process.env.HTTPS_PROXY) launch.proxy = { server: process.env.HTTPS_PROXY };
  if (process.env.CHROMIUM_PATH) launch.executablePath = process.env.CHROMIUM_PATH;
  const browser = await pw.chromium.launch(launch);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const cache = new Map();
  await ctx.route(/^https?:\/\//, async (route) => {           // 글꼴만 받고 나머지(방문 통계 등)는 막음
    const url = route.request().url();
    if (!/^https:\/\/fonts\.(googleapis|gstatic)\.com\//.test(url)) return route.abort();
    try {
      if (!cache.has(url)) { const r = await fetch(url, { headers: { 'user-agent': route.request().headers()['user-agent'] || '' } }); cache.set(url, { status: r.status, type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer()) }); }
      const c = cache.get(url);
      await route.fulfill({ status: c.status, headers: { 'content-type': c.type || 'application/octet-stream', 'access-control-allow-origin': '*' }, body: c.body });
    } catch (e) { console.warn('글꼴을 받지 못해 기본 글꼴로 그립니다:', url); await route.abort(); }
  });
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => console.error('페이지 오류:', e.message)); await p.goto(url); return p; };
  const shot = async (html, w, h, scale, file, type) => {      // HTML 한 장을 그림으로
    const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
    await c.route(/^https?:\/\//, async (route) => { const url = route.request().url(); try { const r = await fetch(url, { headers: { 'user-agent': route.request().headers()['user-agent'] || '' } }); await route.fulfill({ status: r.status, headers: { 'content-type': r.headers.get('content-type') || '', 'access-control-allow-origin': '*' }, body: Buffer.from(await r.arrayBuffer()) }); } catch (e) { await route.abort(); } });
    const p = await c.newPage(); await p.setContent(html, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready);
    await p.screenshot(type === 'jpeg' ? { path: file, type, quality: 92 } : { path: file }); await c.close();
  };

  // 자막과 장 (추출 모드), 자막마다 음성 파일 (보통 모드)
  const base = 'file://' + path.join(ROOT, slug, 'index.html');
  await ctx.addInitScript((w) => { window.DH_EXPORT_WIDTH = w; }, WIDTH);
  const page = await open(base + '#export');
  await page.waitForFunction(() => window.DH_EXPORT, null, { timeout: 20000 });
  await page.evaluate(() => window.DH_EXPORT.ready());
  const info = await page.evaluate(() => ({ duration: DH_EXPORT.duration, chapters: DH_EXPORT.chapters, captions: DH_EXPORT.captions }));
  const live = await open(base);
  await live.waitForFunction(() => window.DH && DH.narration && DH.narration.last && window.DH_CLIPS, null, { timeout: 20000 });
  const caps = await live.evaluate((cs) => cs.map((c) => {
    const f = DH_CLIPS.clips[DH.narration.pieceId(DH.narration.last.line(c.text))];
    return Object.assign({}, c, f ? { file: (DH_CLIPS.base || '') + f[0], sec: f[1] } : {});
  }), info.captions);
  await live.close();
  if (cfg.end) Object.assign(caps[caps.length - 1], cfg.end);    // 마지막 말이 유튜브에 맞지 않을 때 { text, file, sec }
  const none = caps.filter((c) => !c.file);
  if (none.length) throw new Error('음성 파일이 없는 자막이 있어요:\n  ' + none.map((c) => c.text).join('\n  '));

  const tl = timeline(caps);
  const marks = PART ? [] : writeTexts(caps, info.chapters, tl);
  if (!PART) {
  const slow = caps.slice(0, -1).map((c) => (c.outEnd - c.out) / (c.end - c.start)).filter((r) => r > 1.001);
  console.log(`길이 ${clock(info.duration)} → ${clock(tl.total)} (음성에 맞춰 늦춘 자막 ${slow.length}개, 가장 많이 늦춘 곳 ${Math.max(1, ...slow).toFixed(2)}배)`);
  let thumb = fs.readFileSync(path.join(DIR, 'thumbnail.html'), 'utf8');      // {{frame:초}} → 그 시각의 실제 장면
  for (const [k, t] of [...thumb.matchAll(/\{\{frame:([\d.]+)\}\}/g)]) thumb = thumb.replace(k, await page.evaluate((t) => window.DH_EXPORT.frame(t, 30, 0.95), +t));
  await shot(thumb, 1280, 720, 1, path.join(DIR, 'thumbnail.jpg'), 'jpeg');
  console.log('저장: ' + ['thumbnail.jpg', 'upload.md', 'captions.srt'].map((f) => path.join(slug, 'youtube', f)).join(', '));
  }
  if (args.includes('--no-video')) { await browser.close(); return; }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dh-youtube-'));
  const OUT = path.resolve(ROOT, opt('out', path.join(slug, 'video', slug + '-youtube.mp4')));
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const t0 = Date.now();
  const finish = () => { fs.rmSync(tmp, { recursive: true, force: true }); if (!PART) console.log(`완료: ${path.relative(ROOT, OUT)} (${(fs.statSync(OUT).size / 1048576).toFixed(1)} MB, ${Math.round((Date.now() - t0) / 1000)}초 걸림) · 장 ${marks.length}개`); };

  // 장이 바뀌는 곳에서 나눠 동시에 그린 뒤 이어 붙이기 (장면 상태는 장마다 새로 시작하므로 그림이 같음)
  if (JOBS > 1) {
    await browser.close();
    const ends = [0, ...info.chapters.slice(1).map((c) => Math.ceil(tl.toOut(c.start) * FPS - 1e-6) / FPS), Math.round(tl.total * FPS) / FPS];
    const todo = ends.slice(1).map((b, i) => ({ i, from: ends[i], to: b, file: path.join(tmp, `part${pad(i)}.mp4`) }));
    const queue = [...todo].sort((a, b) => (b.to - b.from) - (a.to - a.from));
    const run = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const code = await new Promise((res) => spawn(process.execPath, [__filename, slug, '--part', '--from', String(p.from), '--to', String(p.to), '--out', p.file, '--fps', String(FPS), '--width', String(WIDTH), '--crf', CRF], { stdio: ['ignore', 'ignore', 'inherit'] }).on('close', res));
        if (code !== 0) throw new Error(`${clock(p.from)}~${clock(p.to)} 구간을 그리지 못했어요`);
        console.log(`  ${clock(p.from)}~${clock(p.to)} 완료 (남은 구간 ${queue.length}개)`);
      }
    };
    await Promise.all(Array.from({ length: JOBS }, run));
    const wav = makeAudio(caps, tl, tmp), list = path.join(tmp, 'list.txt');
    fs.writeFileSync(list, todo.map((p) => `file '${p.file}'`).join('\n'));
    const r = spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-i', wav, '-map', '0:v', '-map', '1:a', '-metadata', 'title=' + cfg.title, '-metadata', 'artist=' + CHANNEL, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT], { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
    return finish();
  }

  const card = path.join(tmp, 'card.png');
  const fill = Object.assign({ channel: CHANNEL, address: SITE, topic: '', try: '', bg: '#0E1D24', accent: '#FFC24B', font: 'Black Han Sans', weight: 400 }, cfg.card);
  fill.fontUrl = fill.font.replace(/ /g, '+') + ':wght@' + fill.weight;
  await shot(fs.readFileSync(path.join(__dirname, 'youtube-endcard.html'), 'utf8').replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k]), 1920, 1080, WIDTH / 1920, card, 'png');
  const wav = PART ? null : makeAudio(caps, tl, tmp);

  // 장면 캔버스를 키우고(선명하게), 끝 화면 그림을 얹을 준비
  await page.evaluate(async ([w, h, png]) => {
    const cv = document.querySelector('canvas');
    if (cv.width !== w) { cv.width = w; cv.height = h; }      // 추출 크기를 스스로 정하는 페이지는 DH_EXPORT_WIDTH를 이미 따름
    const img = new Image(); img.src = png; await img.decode();
    const o = document.createElement('canvas'); o.width = w; o.height = h; const g = o.getContext('2d');
    window.__yt = (T, fps, a) => {
      if (a >= 1) { g.globalAlpha = 1; g.drawImage(img, 0, 0, w, h); return o.toDataURL('image/jpeg', 0.96); }
      const d = window.DH_EXPORT.frame(T, fps, 0.96);
      if (cv.width !== w) throw new Error('캔버스 크기가 바뀌었어요');
      if (a <= 0) return d;
      g.globalAlpha = 1; g.drawImage(cv, 0, 0); g.globalAlpha = a; g.drawImage(img, 0, 0, w, h);
      return o.toDataURL('image/jpeg', 0.96);
    };
  }, [WIDTH, HEIGHT, 'data:image/png;base64,' + fs.readFileSync(card).toString('base64')]);

  const from = Math.max(0, +opt('from', 0)), to = Math.min(tl.total, +opt('to', tl.total)), frames = Math.round((to - from) * FPS);
  const ff = spawn(FFMPEG, ['-y', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', ...(wav ? ['-ss', String(from), '-t', String(to - from), '-i', wav, '-map', '1:a'] : []),
    '-map', '0:v', '-metadata', 'title=' + cfg.title, '-metadata', 'artist=' + CHANNEL,
    '-vf', 'scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv,format=yuv420p',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', CRF, '-g', String(FPS * 2), '-tune', 'animation',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => { ff.on('error', rej); ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg 종료 코드 ' + c)))); });
  let prev = tl.toSrc(Math.max(0, from - 1 / FPS)), still = null;
  for (let f = 0; f < frames; f++) {
    const o = from + f / FPS, T = tl.toSrc(o), a = (o - tl.cardAt) / CARD_FADE;
    let buf = a >= 1 ? still : null;
    if (!buf) {
      const d = await page.evaluate(([T, fps, a]) => window.__yt(T, fps, a), [T, 1 / Math.max(1e-3, T - prev || 1 / FPS), a]);
      buf = Buffer.from(d.split(',')[1], 'base64');
      if (a >= 1) still = buf;
    }
    prev = T;
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (f % (FPS * 20) === 0) { const el = (Date.now() - t0) / 1000; console.log(`  ${clock(o)}  ${(f / frames * 100).toFixed(0)}%  남은 시간 약 ${Math.round(f ? el / f * (frames - f) : 0)}초`); }
  }
  ff.stdin.end(); await done; await browser.close();
  finish();
})().catch((e) => { console.error(e); process.exit(1); });
