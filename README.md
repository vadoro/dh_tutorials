# DH 튜토리얼

디지털 인문학 연구에 쓰는 데이터 분석 방법을 **짧은 인터랙티브 모션그래픽 영상**으로 설명하는 튜토리얼 모음입니다.
영상은 아무 때나 멈추고 화면 속 데이터를 직접 바꿔 볼 수 있고, 영상 아래에는 놀이터·퀴즈·용어집이 이어집니다.

![BERTopic 토픽 지도의 한 장면](bertopic/docs/poster.jpg)

## 튜토리얼

| 튜토리얼 | 분야 | 길이 | 내용 |
| --- | --- | --- | --- |
| [점과 선의 과학](network-analysis/) | 네트워크 분석 | 6:57 · 13장면 | 노드와 링크, 방향·가중치, 엣지 리스트와 인접 행렬, 연결정도, 경로와 거리, 밀도, 네 가지 중심성, 군집 계수, 커뮤니티, 세 가지 네트워크 모델, 분석 흐름 |
| [BERTopic 토픽 지도](bertopic/) | 토픽 모델링 | 3:46 · 9장면 | 문장 임베딩, UMAP 차원 축소, HDBSCAN 군집화, c-TF-IDF 토픽 이름, 결과 읽기, 부품 바꿔 끼우기 |
| [단어의 무게, 문서의 거리](tf-idf/) | TF-IDF · 문서 유사도 | 5:56 · 11장면 | 단어 가방과 문서-단어 행렬, TF, DF와 IDF, TF-IDF 특징어, 벡터, 유클리드 거리, 코사인 유사도, L2 정규화, 유사도 표와 네트워크 |
| [글에 담긴 마음](sentiment-analysis/) | 감정분석 | 5:26 · 10장면 | 긍정·부정과 점수, 감성 사전, 부정·강조·대조 규칙, 사전의 한계, 나이브 베이즈와 라플라스 스무딩, 시험 데이터와 정확도, 언어 모델, 감정 곡선과 이동 평균 |
| [단어를 지도 위에](word-embedding/) | 워드 임베딩 | 6:14 · 11장면 | 원-핫 인코딩, 분포 가설, 창과 동시 출현 행렬, word2vec 스킵그램과 네거티브 샘플링, 학습 과정, 가까운 단어와 유추, 다의어·편향·시드, 뜻의 변화와 문맥 임베딩 |
| [이야기에는 주소가 있다](spatial-analysis/) | 공간 · 지리정보 분석 | 7:35 · 12장면 | 위도와 경도, 점 · 선 · 면, 투영과 좌표계, 대원 거리, 공간 결합과 버퍼, 단계구분도와 정규화, 평균 중심과 커널 밀도, 무작위와 견주기, 모란 지수, 공간 단위 문제 |

모든 튜토리얼에 자막과 음성 해설(VoiceStudio로 미리 만든 한국어 음성), 장면별 '직접 해 보기', 놀이터, 퀴즈, 용어집이 있습니다.

## 보는 방법

- **웹 주소**: 저장소 **Settings → Pages**에서 *Deploy from a branch* → `main` / `(root)`를 고르면 `https://vadoro.github.io/dh_tutorials/` 에서 열립니다.
- **내 컴퓨터에서**: 저장소를 내려받아 맨 위의 `index.html`을 더블클릭하세요. 설치할 것이 없고, 인터넷이 없으면 글꼴만 기본 한글 글꼴로 바뀝니다.

## 구조

```
index.html              사이트 첫 화면 (튜토리얼 카드 목록)
assets/catalog.js       튜토리얼 목록 — 새 튜토리얼은 여기에 한 항목 추가
assets/site-bar.js      각 튜토리얼 위에 붙는 공통 상단 바
assets/stats.js         방문자 통계 (구글 애널리틱스 GA4 — catalog.js의 site.stats.ga에 적은 사이트 주소에서만 셈)
assets/to-top.js        모든 페이지 오른쪽 아래의 ‘맨 위로’ 단추
assets/site.css         사이트 페이지 디자인
shared/                 튜토리얼이 함께 쓰는 부품: 음성 해설, 퀴즈, 퀴즈·용어집 모양
_template/              새 튜토리얼의 출발점 (복사해서 씀, 사이트 목록에는 안 나옴)
tools/render-video.cjs  어느 튜토리얼이든 MP4·자막 원고·미리보기 그림으로 내보내기
tools/voicestudio-*.py  음성 해설을 VoiceStudio 한국어 음성으로 미리 만들기 (narration-pieces.cjs가 읽을 글 목록을 만듦)
network-analysis/       점과 선의 과학 (네트워크 분석)
bertopic/               BERTopic 토픽 지도 (토픽 모델링)
tf-idf/                 단어의 무게, 문서의 거리 (TF-IDF · 문서 유사도)
sentiment-analysis/     글에 담긴 마음 (감정분석)
word-embedding/         단어를 지도 위에 (워드 임베딩)
spatial-analysis/       이야기에는 주소가 있다 (공간 · 지리정보 분석)
CLAUDE.md               새 튜토리얼을 만들 때 지킬 규칙과 확인 목록
```

튜토리얼마다 폴더 안에서 완결되고, 사이트 공통 파일(`assets/`, `shared/`)만 `../`로 불러옵니다. 각 폴더의 README에 장면 구성, 조작법, 영상 다시 만드는 법이 있어요.

## 튜토리얼 추가하기

1. 템플릿을 복사합니다: `cp -r _template word-embedding`. 템플릿은 34초짜리 예시 영상(단어 세기)과 직접 해 보기, 놀이터, 퀴즈, 용어집이 모두 동작하는 한 파일짜리 튜토리얼이에요. 브라우저로 `_template/index.html`을 열어 먼저 살펴보세요.
2. 새 폴더의 `index.html`에서 상단 바의 `data-slug`, 장면(`CHAPTERS`, `CAPTIONS`, `SCENES`), 놀이터, 퀴즈, 용어집을 내용에 맞게 바꿉니다.
3. 영상과 미리보기 그림을 만듭니다(Node.js, ffmpeg 필요. 처음 한 번 `npm install --no-save playwright && npx playwright install chromium`).
   ```bash
   node tools/render-video.cjs word-embedding               # → word-embedding/video/word-embedding.mp4 + .srt
   node tools/render-video.cjs word-embedding --poster 26   # → word-embedding/docs/poster.jpg
   ```
4. MP4는 공개하지 않습니다. 첫 화면과 README에는 ‘인터랙티브로 보기’만 둬요. 직접 쓰려고 보관할 때는 [`.github/workflows/keep-videos.yml`](.github/workflows/keep-videos.yml) 맨 위를 보세요.
5. `assets/catalog.js`에 항목을 추가하면 첫 화면에 카드가 생깁니다. 이 README의 표에도 한 줄을 추가합니다.

자세한 규칙(장면 형식, 음성 해설 동작, 퀴즈·용어집 형식, 영상 렌더링, 확인 목록)은 [CLAUDE.md](CLAUDE.md)에 있습니다.

## 기록

`network-analysis/`와 `bertopic/`은 원래 `vadoro/network_tutorial`, `vadoro/bertopic_tutorial` 저장소였습니다. `git subtree`로 옮겨서 예전 커밋 기록이 그대로 남아 있습니다.
