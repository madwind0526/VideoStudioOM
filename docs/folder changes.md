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
│  │  ├─ glam         230
│  │  ├─ upper        125
│  │  └─ duo          30
│  ├─ depth
│  │  ├─ full         365
│  │  ├─ glam         230
│  │  ├─ upper        125
│  │  └─ duo          30
│  ├─ costume
│  │  ├─ modern       1068
│  │  ├─ period       227
│  │  └─ anime        370 + LICENSE.txt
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
| `pose\glam`, `depth\glam` | 전신 화보 | `full_sexy_…` |
| `pose\upper`, `depth\upper` | 상반신 | `upper80v2_…` |
| `pose\duo`, `depth\duo` | 2인 | `pair60_…` |
| `costume\modern` | 현대 실사 의상 | `SPR-…` 등 |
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
