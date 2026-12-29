# VideoStudioOM 코드 리뷰

- **리뷰 일자:** 2026-12-30
- **기준 브랜치/커밋:** `feature/editor-timeline` (`0e6789f` + 작업 트리의 미커밋 변경 포함)
- **검토 범위:** `server/`, `shared/`, `src/` (특히 최근 추가·수정된 `reference.mjs`, `database.mjs`, `sync.mjs`, `BoardPage.tsx`, `DesignSheet.tsx`, `ReferenceLibrary.tsx`, `routes.mjs`, `jobs.mjs`, `engine/comfy.mjs`, `engine/tools.mjs`)
- **검증 결과:**
  - `npm test`: **279 / 279 통과** (`51.99s`)
  - `npx tsc --noEmit`: **통과** (exit code 0)
- **참고:** 기존 `codereview.md`는 변경하지 않았습니다.

---

## 요약

전반적으로 로컬 단일 사용자 앱의 기본 방어 장치(`guard.mjs`의 Host/Origin/Sec-Fetch-Site/토큰 검증, `paths.mjs`의 `resolveInside` 경로·심볼릭 링크 탈출 방지, `spawn` 인자 배열 사용, 원자적 파일 쓰기, 279개 테스트 통과)는 탄탄합니다. 이전 리뷰(`codereview.md`)의 여러 지적 사항(ComfyUI 결과 스트리밍 다운로드, `resumedFromBatch` 보존, `withPromptLog` 충돌 재시도, `jobs.mjs` 경고 로그)도 이미 반영되어 있습니다.

이번 리뷰에서는 **즉시 동작 장애를 일으키는 버그 1건**, **작업 큐 동시성·GPU 충돌 리스크 3건**, **파일 처리·동시성·성능 관련 Medium/Low 이슈**를 확인했습니다.

| 심각도 | 건수 |
|--------|------|
| Critical | 1 |
| High | 3 |
| Medium | 6 |
| Low | 5 |

---

## Findings

### [Critical]

#### 1. `POST /api/database/<source>/import`가 항상 실패함 (반환 객체 오사용)
- **위치:** `server/routes.mjs:663-670` (호출부: `src/pages/DatabasePage.tsx:143`)
- **근거:**
  ```js
  const file = await sourceFile(source, url.searchParams.get("rel") ?? "");
  await projects.ensureHidden("_images", "이미지 보관함");
  const video = /\.(mp4|webm|mov|mkv)$/i.test(file);
  sendJson(res, 200, { path: await (video ? projects.importVideo("_images", file) : projects.importImage("_images", file)) });
  ```
  `sourceFile()`은 문자열이 아니라 `{ target, size, mime }` 객체를 반환합니다(`server/database.mjs:200`).
- **영향:**
  - 정규식 테스트 대상이 `"[object Object]"`가 되어 `video`가 항상 `false`입니다.
  - `projects.importImage("_images", file)` 내부에서 `typeof from !== "string"` 검증(`server/projects.mjs:180`)에 걸려 **모든 DataBase/Reference 가져오기 요청이 HTTP 400으로 실패**합니다.
- **권장 수정:** `file.target`을 사용하도록 수정하고, `test/api.test.mjs`에 회귀 테스트를 추가합니다.
  ```js
  const { target } = await sourceFile(source, url.searchParams.get("rel") ?? "");
  const video = /\.(mp4|webm|mov|mkv)$/i.test(target);
  sendJson(res, 200, { path: await (video ? projects.importVideo("_images", target) : projects.importImage("_images", target)) });
  ```

---

### [High]

#### 2. `startBatch()`가 실행 중인 배치의 대기열(`pending`)을 덮어쓰고 삭제할 수 있음
- **위치:** `server/jobs.mjs:210-225`
- **근거:** `startBatch()`는 `await ready()`를 호출하지 않고, `current`나 `pending`이 비어 있는지 확인하기 전에 `pending = tagged.slice(1)`로 덮어씁니다. 이어서 `start(tagged[0])`가 409(`다른 작업이 진행 중입니다`)로 거부되면 `catch` 블록이 `pending = []`를 실행합니다.
- **영향:** 배치 실행 중 두 번째 배치 요청이 들어오면 **진행 중이던 기존 배치의 남은 대기 작업이 조용히 전부 유실**됩니다.
- **권장 수정:** `await ready()` 호출 후 `if (current || pending.length > 0) throw new HttpError(409, ...)`로 먼저 차단하고, `start(tagged[0])` 실패 시에는 기존 `pending`을 덮어쓰지 않도록 합니다.

#### 3. `COMFY_TOOLS`에서 `image_upscale`, `video_upscale`가 누락되어 GPU 작업 충돌 가능
- **위치:** `server/jobs.mjs:13` (대조: `server/job-inputs.mjs:7`, `server/engine/tools.mjs:328,557`)
- **근거:** `image_upscale`과 `video_upscale`은 `ALLOWED_TOOLS`에 포함되어 있고 실제로 `comfy.options()`, `comfy.upload()`, `comfy.generate()`로 ComfyUI(8188)를 사용하지만, `COMFY_TOOLS` 집합에 빠져 있습니다.
- **영향:** 사용자가 ComfyUI를 직접 사용 중일 때 `image_upscale`·`video_upscale` 작업이 `comfy.busy()` 차단을 우회해 같은 GPU에서 동시에 실행될 수 있습니다.
- **권장 수정:** `COMFY_TOOLS`에 `"image_upscale"`, `"video_upscale"`을 추가합니다. (가능하면 도구 메타데이터에서 단일 출처로 파생하도록 정리.)

#### 4. `jobs.mjs` 비동기 완료 처리의 예외 미처리 및 배치 전환 구간 레이스 컨디션
- **위치:** `server/jobs.mjs:172-190`
- **근거:**
  - `finished.then(async (result) => ...)`에 `.catch()`가 없습니다. 테스트 더블이나 예기치 않은 예외로 `run()`이 reject되면 unhandled rejection이 발생하고 `current`가 영구적으로 `"running"`에 고정됩니다.
  - `current = null`(184행)이 `await afterJob(job, result)`(187행)보다 먼저 실행됩니다. `afterJob`이 `onFinished`를 기다리는 동안 외부에서 새 작업 요청이 들어오면 배치의 다음 작업(`pending.shift()`)보다 먼저 끼어들 수 있습니다.
- **영향:** 예기치 않은 도구 오류 시 서버 재시작 전까지 모든 작업이 409로 막히거나, 배치 작업 순서/레코드 저장이 꼬일 수 있습니다.
- **권장 수정:** `finished.then(...).catch(...)`로 안전하게 실패 상태로 전환하고, 배치 다음 작업 시작 여부 결정 전까지 큐 점유 상태를 유지(또는 전환용 mutex 사용)합니다.

---

### [Medium]

#### 5. `server/database.mjs`의 PNG 파서(`promptChunk`)가 손상된 파일에서 과도한 메모리 할당/오류에 취약
- **위치:** `server/database.mjs:32-60`
- **근거:**
  - `readSync(fd, head, 0, 8, at)`의 반환 바이트 수를 확인하지 않고 `length = head.readUInt32BE(0)`로 바로 `Buffer.alloc(length)`를 호출합니다.
  - `at + 12 + length <= size` 검증이 없습니다.
  - `zTXt` 해제 시 `zlib.inflateSync(data.subarray(zero + 2))`에 `maxOutputLength` 제한이 없습니다.
- **영향:** 깨지거나 조작된 PNG가 선반 폴더에 있으면 수 GB 할당 시도 또는 메모리 고갈로 프로세스가 중단될 수 있습니다.
- **권장 수정:** `readSync` 반환값 및 청크 범위 검증, 단일 청크 상한(예: 16MB), `inflateSync(..., { maxOutputLength: 16 * 1024 * 1024 })`를 적용합니다.

#### 6. `thumbFile()` 동시 요청 시 동일 `.part.jpg` 파일 충돌
- **위치:** `server/database.mjs:221-240`
- **근거:** 동일 파일의 썸네일이 아직 없을 때 두 요청이 동시에 들어오면 둘 다 `!made` 분기로 진입해 같은 `part = ${target}.part.jpg`에 동시에 쓰고 `fs.rename(part, target)`를 경쟁합니다.
- **영향:** 먼저 rename한 요청은 성공하고, 뒤따른 요청은 `ENOENT`로 실패할 수 있습니다.
- **권장 수정:** `key` 기준 in-flight Promise 맵으로 중복 생성을 합치거나, 임시 파일명에 고유 접미사(PID/랜덤)를 붙입니다.

#### 7. `sourceFile()` 경로 검증의 Windows 대소문자·심볼릭 링크·절대경로 처리 불일치
- **위치:** `server/database.mjs:193-211, 223`, `server/reference.mjs:16-26`
- **근거:**
  - `sourceFile()`은 `server/paths.mjs`의 `resolveInside()`를 쓰지 않고 `target.startsWith(path.resolve(source.root) + path.sep)`로만 대소문자 구분 비교를 하며 `realpath`로 junction/symlink 탈출 여부를 확인하지 않습니다.
  - `rel`이 `source.root` 내부의 **절대경로**(`G:\input\Reference\...`)여도 통과합니다. 그 결과 `thumbFile()`의 `path.join(dataDir, "db-thumbs", id, `${rel}.jpg`)`, `useReference()`의 `assets/refs/${rel.replace(/[\\/]+/g, "-")}`(콜론 `:` 포함, Windows 금지 문자), `trashFile()`의 `rel.split("/")`가 비정상 경로를 만듭니다.
- **권장 수정:** `server/paths.mjs`의 `resolveInside(source.root, rel)`를 재사용해 상대경로 강제·예약 문자·대소문자·심볼릭 링크 검증을 일원화합니다.

#### 8. `server/sync.mjs` 다운로드 중단 시 `.part` 잔여물 및 `day` 경로 미검증
- **위치:** `server/sync.mjs:40-52, 146-158, 237`
- **근거:**
  - `download()`에서 `pipeline(...)`이 네트워크 오류·타임아웃으로 예외를 던지면 `${dest}.part`를 삭제하지 않습니다(크기 불일치 시에만 삭제).
  - `runRunninghub()`의 `day = at.slice(0, 10) || "unknown"`은 `runGallery()`와 달리 `DAY` 정규식으로 검증하지 않고 `path.join(root, day)`에 사용합니다.
  - `runSource()`의 `catch` 블록(237행)에서 실패했는데도 `failed: 0, ok: false`로 기록해 통계 일관성이 떨어집니다.
- **권장 수정:** `try/catch`에서 `.part` 정리, `DAY.test(day)` 검증(실패 시 `"unknown"` 폴백), 실패 원인과 `failed` 카운트 의미를 명확히 분리합니다.

#### 9. `describePictures()`의 JSON 파싱 미보호 및 동시성 충돌 전파
- **위치:** `server/describe.mjs:10-30`
- **근거:**
  - `JSON.parse(stored.content ?? "{}")`가 `try/catch` 밖에 있어 `studio/descriptions.json`이 손상되면 `/api/prompt` 전체가 500으로 실패합니다.
  - `writeText(..., stored.mtimeMs)`가 동시에 갱신된 경우 409 충돌이 그대로 전파되어 주석 의도("설명 실패가 프롬프트 생성을 막지 않음")와 어긋납니다.
- **권장 수정:** 손상된 캐시는 빈 객체로 복구하고, 저장 시 충돌하면 1~2회 재읽기-병합 후 실패 시 로그만 남깁니다.

#### 10. `BoardPage.tsx`의 참조 그림 복사 요청이 중복·직렬로 전송됨
- **위치:** `src/pages/BoardPage.tsx:185-214`
- **근거:** `make()`가 각 셀을 순회하고, `itemOf()`가 각 슬롯마다 `POST /api/reference/use`를 직렬로 호출합니다. X·Y 조합판 특성상 같은 초상/포즈/의상이 최대 25개 셀에 반복 등장하므로 불필요한 중복 HTTP 요청이 최대 수십~100회 이상 발생합니다.
- **권장 수정:** `Map<string, string>`(또는 `Map<string, Promise<string>>`)으로 `rel`별 복사 결과를 메모이제이션해 고유 파일당 1회만 요청합니다.

---

### [Low]

#### 11. `job.warning`이 프론트엔드에 타입·표시 모두 누락됨
- **위치:** `server/jobs.mjs:105`, `src/api.ts:64-77`
- **근거:** 백엔드는 레코드 저장 실패 시 `job.warning`을 세팅하지만, `src/api.ts`의 `Job` 인터페이스와 UI 어디에서도 이를 읽거나 표시하지 않습니다.
- **권장 수정:** `Job` 타입에 `warning?: string`을 추가하고 완료 토스트/작업 이력에 표시합니다.

#### 12. `server/database.mjs`의 캐시/조회 효율 문제
- **위치:** `server/database.mjs:80, 82-95, 178-190`
- **근거:**
  - `pngCache`가 상한 없이 누적됩니다(파일 변경·삭제 시 이전 키 잔류).
  - `listDf()`가 PNG 헤더를 동기 I/O(`openSync`/`readSync`/`closeSync`)로 읽어 첫 콜드 스캔(~1900장) 동안 이벤트 루프를 오래 블로킹합니다.
  - `styleOf()`가 단건 조회를 위해 매번 `listSource(id)` 전체를 다시 스캔합니다.
- **권장 수정:** `pngCache` 크기 상한 또는 경로 단위 덮어쓰기, `styleOf()`의 단건 `prompts.json` 조회, 점진적 비동기 파일 읽기를 고려합니다.

#### 13. `server/routes.mjs` 소소한 버그·리소스 항목
- **위치:**
  - `server/routes.mjs:82-103`: `videoThumb()` 캐시가 개수(300)만 제한되고 바이트 상한 및 동시 생성 중복 제거(in-flight 맵)가 없습니다.
  - `server/routes.mjs:138`: `streamMedia()`의 `.catch(() => {})`가 클라이언트 연결 종료 외에 디스크 읽기 오류도 무시합니다.
  - `server/routes.mjs:191-224`: `postProduce()`에서 `resolveSettings(await settings.get(), await projects.getSettings(id))`를 3번 중복 호출합니다.
  - `server/routes.mjs:245`: `importPicture()` 버전 파일명이 `Date.now().toString(36)`만 사용해 같은 밀리초 내 2회 호출 시 충돌할 수 있습니다.
  - `server/routes.mjs:742-746`: `/api/prompt-library/<id>`에서 `rest`를 `decodeURIComponent`하지 않습니다.
  - `server/routes.mjs:779-821`: `/api/fs`, `/api/fs/image`, `/api/fs/text`, `/api/fs/thumb`는 여전히 임의 절대경로를 허용합니다(로컬 단일 사용자 파일 브라우저 설계로 의도된 사항이며, 위협 모델 문서화 권장 — 기존 `codereview.md` #1·#7 유지).
- **참고:** `routes.mjs` 파일 분할은 사용자 결정에 따라 수행하지 않습니다(`memory-bank/active-context.md`).

#### 14. `collectorSource()`의 `String.prototype.replace` 치환 특수문자 위험
- **위치:** `server/browser-collect.mjs:26`
- **근거:** `source.replace(pattern, \`const ${name} = ${JSON.stringify(value)};\`)`에서 `value`에 `$&`, `$'`, `` $` `` 같은 문자열이 포함되면 예상치 못한 치환 결과가 만들어질 수 있습니다.
- **권장 수정:** 콜백 형태 `source.replace(pattern, () => \`const ${name} = ${JSON.stringify(value)};\`)`로 변경합니다.

#### 15. `comfy.upload()` 대용량 파일 전체 메모리 적재 및 `BoardPage.tsx` 타입 우회
- **위치:** `server/engine/comfy.mjs:107`, `src/pages/BoardPage.tsx:120`
- **근거:**
  - `comfy.upload()`가 `readFile(file)`로 파일 전체를 메모리에 올려 참조 영상이 클 때 메모리 사용량이 급증할 수 있습니다.
  - `BoardPage.tsx:120`이 `resolveSize`에 `as Parameters<typeof resolveSize>[0]` 캐스팅으로 불완전한 설정 객체를 넘깁니다.
- **권장 수정:** 가능하면 스트림/파일 핸들 기반 업로드 검토(Node `openAsBlob`), `BoardPage.tsx`는 `resolveSize`에 필요한 최소 타입을 분리해 안전하게 호출합니다.

---

## 이전 리뷰(`codereview.md`) 반영 확인

- ✅ ComfyUI 결과 다운로드 스트리밍 파이프라인 전환 (`server/engine/comfy.mjs:196`)
- ✅ `jobs.resume()` 시 `resumedFromBatch` 보존 (`server/jobs.mjs:235`)
- ✅ `withPromptLog()` 충돌 시 3회 재읽기-병합 재시도 (`server/routes.mjs:60-71`)
- ✅ `jobs.mjs` 큐/히스토리 저장 실패 및 `onFinished` 실패 경고 로그·`job.warning` 추가 (`server/jobs.mjs:44,55,104-105`)
- ℹ️ `routes.mjs` 분할: 사용자가 유지하기로 결정 (`memory-bank/active-context.md`)
- ⏳ 로컬 파일 브라우저 절대경로 접근 및 보안 경계 문서화: 여전히 미반영 (`server/routes.mjs:779-821`)

---

## 긍정적인 점

- `server/guard.mjs`: `Host`, `Origin`, `Sec-Fetch-Site`, `timingSafeEqual` 기반 토큰 검증이 깔끔하고 테스트가 탄탄합니다.
- `server/paths.mjs`: Windows 예약 이름, 끝 점/공백, ADS(`:`), junction/symlink까지 `resolveInside()`로 일관되게 차단합니다.
- `server/projects.mjs`, `server/versions.mjs`, `server/trash.mjs`: 뮤텍스·원자적 쓰기·휴지통 복구 메타데이터가 잘 설계되어 있습니다.
- `shared/board.mjs`, `shared/characterSheet.mjs`: 신규 조합판·캐릭터 디자인 시트 규칙이 공용 순수 함수로 분리되어 단위 테스트(`test/board.test.mjs`, `test/character-sheet.test.mjs`)로 검증되고 있습니다.
- 전체 테스트(279개)와 TypeScript 타입체크가 모두 통과합니다.

---

## 우선 조치 권장 순서

1. `server/routes.mjs:665-668` — `file` → `file.target` 수정 + `/api/database/:source/import` 테스트 추가
2. `server/jobs.mjs:13,172-190,210-225` — `COMFY_TOOLS` 누락 추가, `startBatch` 대기열 보호, `finished.then` 예외 처리
3. `server/database.mjs` — `promptChunk` 경계/해제 제한, `thumbFile` 동시성 경쟁 해결, `resolveInside` 통일
4. `server/sync.mjs`, `server/describe.mjs` — `.part` 정리, `day` 검증, 캐시 JSON 복구
5. `src/pages/BoardPage.tsx` — `/api/reference/use` 요청 메모이제이션

---

## 처리 결과 (2026-12-30)

| # | 심각도 | 처리 |
|---|--------|------|
| 1 | Critical | 고침. `test/database-import.test.mjs` 추가 |
| 2 | High | 고침. 배치 설정을 한 번에 하나만 하고, 실행 중이면 409. 테스트 추가 |
| 3 | High | 고침 |
| 4 | High | 고침. 예외 처리, 배치 전환 중 끼어들기 차단. 테스트 추가 |
| 5 | Medium | 고침 |
| 6 | Medium | 고침 |
| 7 | Medium | 고침. `resolveInside()` 사용 |
| 8 | Medium | `.part` 정리와 `day` 검증은 고침. `failed` 집계 방식은 그대로 |
| 9 | Medium | 고침 (저장 충돌은 재시도 없이 기록만) |
| 10 | Medium | 고침 |
| 11 | Low | 고침. 작업 목록에 경고 표시 |
| 12 | Low | 그대로. 성능 개선이며 지금 오류는 없음 |
| 13 | Low | 그대로. 영향이 작음 |
| 14 | Low | 고침 |
| 15 | Low | 그대로. 영향이 작음 |

리뷰에 없던 것 1건도 고침: `start()`가 엔진 상태를 묻는 동안 다른 요청이 들어오면 작업 두 개가 동시에 시작될 수 있었음.

확인: `npm test` 284개 통과, `npm run build` 통과.
