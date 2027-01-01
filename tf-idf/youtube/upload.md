<!-- tools/youtube-video.cjs가 video.json으로 만든 글. 고칠 때는 video.json을 고치고 다시 만드세요. -->

## 제목

```
TF-IDF 쉽게 이해하기: 글마다 독특한 단어를 찾고 닮은 글을 잇는 법 (코사인 유사도)
```

## 설명

```
글마다 독특한 단어를 골라내고, 닮은 글끼리 잇는 과정을 그림으로 설명합니다.
춘향전과 가장 닮은 고전 소설은 무엇일까요? 소설 여섯 편의 줄거리에서 단어를 세고, 점수를 매기고, 거리를 재어 봅니다.

▶ 직접 해 보기 (놀이터 · 퀴즈 · 용어집): https://dhtutorials.vercel.app/tf-idf/

단어 가방에서 시작해 TF, DF, IDF, TF-IDF, 벡터, 유클리드 거리, 코사인 유사도, L2 정규화까지 차례로 다룹니다. 수학이나 코딩을 몰라도 볼 수 있습니다.
영상 속 점수와 거리는 모두 실제로 계산한 값입니다. 줄거리는 설명을 위해 짧게 쓴 요약이고, 명사는 손으로 골랐습니다(실제 연구에서는 형태소 분석기를 씁니다).

[차례]
0:00 들어가며
0:21 단어 가방
0:49 TF · 단어 빈도
1:17 DF와 IDF
1:57 TF-IDF
2:40 벡터로 바꾸기
3:12 유클리드 거리
3:44 코사인 유사도
4:28 길이를 1로
4:56 문서 사이의 관계
5:38 정리
5:53 직접 해 보기

[더 알아보기]
Spärck Jones, K. (1972). A statistical interpretation of term specificity and its application in retrieval. Journal of Documentation, 28(1).
Manning, Raghavan, Schütze, Introduction to Information Retrieval, 6장: https://nlp.stanford.edu/IR-book/html/htmledition/tf-idf-weighting-1.html
scikit-learn 문서: https://scikit-learn.org/stable/modules/feature_extraction.html#tfidf-term-weighting

[만든 사람]
김용수 (한림대학교) · 전체 튜토리얼 https://dhtutorials.vercel.app/
음성은 합성 음성입니다 (VoiceStudio, OmniVoice 모델 CC BY-NC).

#TFIDF #텍스트마이닝 #디지털인문학
```

## 태그

```
TF-IDF, 코사인 유사도, 유클리드 거리, 문서 유사도, 특징어, 키워드 추출, 텍스트 마이닝, 텍스트 분석, 단어 가방, 벡터화, scikit-learn, 자연어 처리, 디지털 인문학, 디지털 리터러시, 인문학 데이터 분석, cosine similarity, digital humanities
```

## 고정 댓글

```
내 문서를 한 줄에 하나씩 붙여 넣으면 글마다 독특한 단어와 가장 닮은 짝을 바로 계산해 볼 수 있습니다. IDF 공식 세 가지도 비교할 수 있고, 퀴즈 10문제도 있습니다.
https://dhtutorials.vercel.app/tf-idf/
```
