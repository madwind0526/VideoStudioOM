# 참조 자료 폴더 변경 기록

대상 폴더: `G:\input\Reference` (VideoStudioOM 라이브러리의 Pose·의상·초상·캐릭터 카드).
PoseStudio(`E:\Claude\PoseStudio`)의 `img/`, `thumbs/`는 이 폴더를 가리키는 링크(junction)이므로 두 프로젝트가 같은 파일을 씁니다.

## 1. 내 그림을 추가할 때

파일을 옮기거나 코드를 고칠 필요가 없습니다. 아래 폴더에 넣으면 목록에 뜨고, 지우면 빠집니다.

| 폴더 | 내용 |
|---|---|
| `my\pose\` | Pose (정면 한 장, depth 없음) |
| `my\costume\` | 의상 |
| `my\portrait\` | 초상 |
| `my\character\` | 캐릭터 카드 |

- 그림 형식: png, jpg, jpeg, webp
- 하위 폴더 이름이 분류가 됩니다.
- 같은 이름의 `.txt`에 영어 설명을 적으면 프롬프트에 들어갑니다.
- 하위 폴더 이름이 `애니` 또는 `anime`로 시작하면 애니 의상으로 취급합니다.
- 이름·폴더·설명에 `교복`, `school`, `serafuku`, `gym uniform`, `gakuran`이 있으면 "교복풍"으로 표시하고 화보·커플 포즈와 함께 쓸 수 없게 합니다.

`img\` 폴더에 직접 넣은 파일은 목록에 뜨지 않습니다.

## 2. 이전 구조와 현재 구조

`thumbs\`는 두 구조 모두 `img\`와 같은 구성입니다. 숫자는 `img\` 안의 파일 수입니다.

### 이전 (2026-12-30 변경 전)

원본 저장소의 구조 그대로였습니다. `my\` 폴더는 없었습니다.

```
G:\input\Reference
├─ catalog.json
├─ img
│  ├─ full_single_*, full_sexy_*, upper80v2_*, pair60_*   Pose 750 (img 바로 아래)
│  ├─ depth           750 (한 폴더)
│  ├─ costume         현대 실사 의상 1068
│  ├─ costumes
│  │  ├─ shisei       중국 시대 의상 227
│  │  └─ charadb      애니 의상 370 + LICENSE.txt
│  ├─ portrait        1499
│  └─ character       1000
└─ thumbs             (img와 같은 구성)
```

### 현재

```
G:\input\Reference
├─ catalog.json          내려받은 자료의 목록 (스크립트가 생성)
├─ img
│  ├─ pose
│  │  ├─ full         365
│  │  ├─ glam         399
│  │  ├─ upper        400
│  │  └─ duo          275
│  ├─ depth
│  │  ├─ full         365
│  │  ├─ glam         399
│  │  ├─ upper        400
│  │  └─ duo          275
│  ├─ costume
│  │  ├─ modern       1407
│  │  ├─ period       227
│  │  └─ anime        440 + LICENSE.txt
│  ├─ portrait        1499 (변경 없음)
│  └─ character       1000 (변경 없음)
├─ thumbs             (img와 같은 구성)
└─ my                 내 그림 (새로 생김)
   ├─ pose
   ├─ costume
   ├─ portrait
   └─ character
```

### 현재 폴더별 내용

| 하위 폴더 | 내용 | 파일 이름 |
|---|---|---|
| `pose\full`, `depth\full` | 전신 | `full_single_…` |
| `pose\glam`, `depth\glam` | 전신 화보·섹시 | `full_sexy_…` |
| `pose\upper`, `depth\upper` | 상반신 (귀여움·가슴 강조·섹시) | `upper80v2_…` |
| `pose\duo`, `depth\duo` | 2인 (커플·성인) | `pair60_…` |
| `costume\modern` | 현대 실사 의상 (란제리 `LNG-`, 섹시 `SXY-` 포함) | `SPR-…` 등 |
| `costume\period` | 중국 시대 의상 (실사) | `costume_C…` |
| `costume\anime` | 애니 의상 (CharaDB, `LICENSE.txt` 참고) | `O…` |

## 3. 2026-12-30에 옮긴 내용

파일 이름은 바꾸지 않고 폴더만 옮겼습니다. `img`와 `thumbs` 양쪽에 같이 적용했습니다.

| 이전 | 이후 |
|---|---|
| `img\full_single_*` | `img\pose\full\` |
| `img\full_sexy_*` | `img\pose\glam\` |
| `img\upper80v2_*` | `img\pose\upper\` |
| `img\pair60_*` | `img\pose\duo\` |
| `img\depth\<접두어>_*` | `img\depth\{full, glam, upper, duo}\` |
| `img\costume\*` | `img\costume\modern\` |
| `img\costumes\shisei\` | `img\costume\period\` |
| `img\costumes\charadb\` | `img\costume\anime\` |

## 4. 다음에 폴더를 또 옮길 때

파일만 옮기면 목록에서 사라집니다. 순서대로 함께 고칩니다.

1. `catalog.json`과 `PoseStudio\data\*.json`을 백업합니다.
2. `img`와 `thumbs`에서 파일을 같은 구성으로 옮깁니다. PoseStudio의 링크 폴더(`PoseStudio\img`, `PoseStudio\thumbs`)를 통해 지우지 않습니다.
3. 경로를 정하는 `placed` 함수를 두 곳에서 똑같이 고칩니다.
   - `VideoStudioOM\scripts\import-pose-gallery.mjs`
   - `PoseStudio\scripts\filter-data.mjs`
4. 위 두 파일에 직접 적힌 애니 의상 경로(`img/costume/anime/…`)도 확인합니다.
5. `catalog.json`을 다시 만듭니다. 원본 저장소(github.com/anhao/ai-pose-gallery-zh)의 복제본이 필요합니다.
   ```
   node scripts/import-pose-gallery.mjs <복제본 폴더>
   ```
6. PoseStudio를 고칩니다.
   - `data\pose-zh.json`, `data\costume-*.json`의 경로
   - `src\lib\recipeImages.ts`: 그림 경로에서 depth 경로를 만드는 규칙
   - `src\services\aiShared.ts`의 `toPublicHttpsUrl`: 공개 사이트 주소로 되돌리는 규칙
   - `src\store\studioStore.tsx`의 `movedAway`: 옮기기 전에 저장한 선택을 버리는 규칙
7. 확인합니다.
   - 항목 수와 ID가 전과 같은지, `catalog.json`과 `data\*.json`이 가리키는 파일이 모두 있는지
   - 두 프로젝트의 테스트: VideoStudioOM `npm test`, PoseStudio `corepack pnpm test`

가져오기 스크립트를 다시 실행하면, 화면이나 탐색기에서 지웠던 내려받은 그림이 복제본에서 다시 복사됩니다.

## 5. 2026-12-30 CharaDB 애니 의상 70장 추가

`img\costume\anime`에 없던 CharaDB 공식 배포본 원본 70장(수영복 35장 `O201`~`O235`, 그 외 35장)을 `O…jpg` 이름 규칙으로 추가해 CharaDB 의상이 **440장 전량** 갖춰졌습니다. `thumbs\costume\anime`에도 같은 구성으로 `O…webp`(420×630) 썸네일 70장을 만들었습니다. 기존 370장은 해시가 동일해 그대로 두었습니다.

- `import-pose-gallery-ko.json`의 `charadb` 한국어 이름 70개와 `charadbCategory`의 `泳装: 수영복`을 추가했습니다.
- `import-pose-gallery.mjs`를 다시 실행해 `catalog.json`을 갱신했습니다. 의상 수는 1,495 → **1,565**(CharaDB 370 → **440**)이며 다른 항목은 바뀌지 않았습니다.
- PoseStudio `scripts/filter-data.mjs`에서 CharaDB를 `img/costume/anime`의 로컬 파일이 있는 항목 전부(440개) 가져오도록 고치고 다시 실행했습니다(`data/costume-anime-zh.json` 370 → **440**). `data/i18n/ko/costumes.json`, `data/i18n/en/costumes.json`과 `scripts/translate-ko.cache.json`에도 빠진 70개 이름을 채웠습니다.
- 주의: 이 중 44개(수영복 35개 포함)는 원본 갤러리의 `敏感` 표시 항목입니다. CharaDB 조건(재배포·전재·판매 금지, 실존 인물·미성년자 묘사 용도 금지)은 `img/costume/anime/LICENSE.txt` 그대로 적용됩니다.

## 6. 2026-12-30 빠진 성인 포즈·의상 전량 추가

원본 복제본(`E:\Claude\temp\ai-pose-gallery-zh`)에는 있으나 G에 없던 자료를 기존 파이프라인 스크립트로 전량 복사하고 목록을 갱신했습니다. 기존 파일은 덮어쓰지 않았습니다.

- **`img`에 1,717개 추가**: 포즈 PNG 689장(`glam` 169 + `upper` 275 + `duo` 245)과 depth WebP 689장, 현대 의상 WebP 339장(`란제리` LNG 199 + `섹시` SXY 140).
- **`thumbs`에도 같은 구성으로 1,717개 추가**: `thumbs/pose/…` 689개, `thumbs/depth/…` 689개, `thumbs/costume/modern/…` 339개.
- **`catalog.json`** (VideoStudioOM `scripts/import-pose-gallery.mjs` 실행): 포즈 150 → **288그룹**(각도 합계 750 → **1,439장**), 의상 1,565 → **1,904**(현대 의상 1,068 → **1,407** + 시대 의상 57 + CharaDB 440), 초상 1,499·캐릭터 카드 1,000은 그대로입니다.
  - 새 포즈의 한국어 이름은 원본 저장소의 `data/i18n/ko/poses.json`에서 가져오고, 분류는 `전신 · 섹시`(34), `상반신 · 가슴 강조`(25), `상반신 · 섹시`(30), `2인 · 성인`(49)입니다. 기존 150개 포즈 그룹의 ID·이름·분류·경로는 그대로 유지했습니다.
  - `import-pose-gallery-ko.json`의 `costumeCategory`에 `ランジェリー: 란제리`, `セクシー: 섹시`를 추가했습니다.
  - 조합판 안전 규칙(`shared/board.mjs` `boardProblems`): `glam_`/`duo_` 포즈뿐 아니라 성인 표시(`adult: true`, 상반신 가슴 강조·섹시 등)가 붙은 포즈도 `교복풍` 캐릭터 시트·의상과 함께 쓸 수 없습니다. 검토된 6개 커플 포즈는 기존 `DUO_POSES` 문장을 쓰고, 나머지 49개 2인 포즈는 원본 영어 설명(`en`)을 `- Action:` 문장에 넣습니다.
- **PoseStudio** (`scripts/filter-data.mjs` 실행 + 코드 수정):
  - `data/pose-zh.json` 1,439개, `data/costume-zh.json` 1,407개가 되었고, Gia 애니 의상 목록(`costume-gia-anime-zh.json`)도 같은 현대 의상 ID를 따라 984 → 1,320개가 되었습니다(이미지는 종전처럼 원작자 사이트 링크). CharaDB는 로컬 440개 그대로입니다.
  - 포즈 `体系` 이름을 원래 이름(`全身单人・性感系`, `双人缠绵`)으로 유지하고, `src/api/gallery.ts`에서 18+ 판별 기준을 원본 방식으로 되돌렸습니다(18+ 포즈 계열 2개 + 상반신 18+ 분류 2개, 란제리·섹시 의상 분류와 `敏感` 표시 의상). 데이터 캐시 갱신을 위해 `DATA_VERSION`을 올렸습니다.
  - `src/store/studioStore.tsx`의 `safeMode`는 원본처럼 `localStorage`에 저장된 값을 사용하며, 처음 접속(저장값 없음)이면 **켜짐(안전모드)** 입니다. 이미 이전 실행으로 `'false'`가 저장된 브라우저는 바로 전체가 보이고, 안전모드에서는 `🔒` 18+ 해제 버튼을 눌러 확인하면 전체가 열립니다.
  - 안전모드에서 가려지는 양: 포즈 190그룹/949장(보이는 것은 98그룹/490장), 의상 719개(란제리·섹시 및 Gia 같은 분류 675개 + `敏感` CharaDB 44개; 보이는 것은 2,505개). 18+ 해제 후에는 전량 보입니다.
  - 한국어·영어 라벨(`data/i18n/{ko,en}/poses.json`, `costumes.json`)과 `scripts/translate-ko.cache.json`에 빠진 항목을 원본 번역으로 채웠습니다(기존 번역은 변경하지 않음).
