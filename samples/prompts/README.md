# 프롬프트 샘플

`data/`는 git에 올리지 않으므로(사용자 데이터), 실제 프롬프트 모음은 올라가지 않습니다. 이 폴더는 형식을 보여 주는 작은 샘플입니다.

- `image-pools.sample.json`: 랜덤 카테고리마다 문구 20개 안팎(짧은 것부터 긴 것까지 고르게). 프롬프트 관리 ▸ 랜덤 카테고리와 같은 형식입니다.
- `wildcards/scene.sample.txt`: `scene` 와일드카드의 한 줄 문단 예시 10줄.

다시 만들기: `node scripts/extract-prompts/make-samples.mjs data/prompts samples/prompts 20`
(노출·속옷·미성년 관련 문구는 샘플에서 뺍니다.)
