# VideoStudioOM 코드 리뷰

## 범위
- 기준: `server/`, `src/`, `shared/`, 테스트/설정 파일 정적 검토
- 확인: `node --test test/guard.test.mjs` 통과 (6/6)
- 참고: `README.md`/`docs/design.md`상 로컬 단일 사용자 GUI + localhost API(4314) 설계

## 요약
- 전반적으로 로컬 API 방어(Host/Origin/토큰), 경로 탈출 방지(`resolveInside`), `spawn` 인자 배열 사용, 원자적 파일 쓰기 등 기본 안전장치는 잘 되어 있음.
- 주요 리스크는 **로컬 파일시스템 접근 표면이 넓은 API 설계**, **작업 큐/배치 상태 전이의 복구 일관성**, **대형 라우트 핸들러의 유지보수성/검증 일관성**에 집중됨.

## Findings

### 1. [High] 로컬 파일 읽기/탐색 API가 임의 절대경로를 허용함
- 근거: `server/routes.mjs:593-653` (`/api/fs`, `/api/fs/image`, `/api/fs/text`, `/api/fs/thumb`)가 사용자 입력 절대경로를 받아 디렉터리 목록/이미지/텍스트/동영상 썸네일을 제공.
- `listDir()`도 임의 절대경로를 정규화 후 읽음 (`server/engine.mjs:77-105`).
- 영향: 설계상 로컬 앱이지만, 같은 머신의 로컬 프로세스가 `/api/session` 토큰을 얻어(비GET 보호 우회) 파일 브라우저 API를 통해 허용 확장자 파일 내용을 읽을 수 있음. `guard`는 브라우저 CSRF/DNS rebinding에 강하지만 로컬 프로세스 경계 보안은 아님 (`server/guard.mjs:33-56`, `src/api.ts:129-147`).
- 권장: 의도된 기능이면 위협 모델을 문서화. 추가 완화로 허용 루트(프로젝트/입력/사용자 선택 루트) 제한, 텍스트/썸네일 대상 확장자·MIME 재검증 강화, 민감 경로 차단/감사 로그 고려.

### 2. [High] 배치 작업 복구(resume) 시 배치 메타데이터가 사라져 상태 의미가 깨짐
- 근거: 실패/취소 시 중단 항목을 `paused`에 저장 (`server/jobs.mjs:139-170`), 재개 시 `startBatch(items.map(... batch: undefined ...))`로 다시 시작 (`server/jobs.mjs:257-276`).
- 영향: 원래 배치의 `meta.batch`(id/index/total) 정보가 사라져 UI 진행률/히스토리/재시도 맥락이 달라질 수 있음. 중단된 작업을 "새 배치"로 재시작하는 동작이 사용자 기대와 다를 수 있음.
- 권장: paused 항목에 원배치 정보 유지 또는 resume 전용 상태(`resumedFromBatch`)를 명시. 최소한 API 응답/문서에 현재 동작을 고정.

### 3. [Medium] 작업 완료 후 저장 훅/큐 저장 오류가 조용히 무시되어 관찰성 낮음
- 근거: `persistQueue()/persist()`가 예외를 삼킴 (`server/jobs.mjs:45-67`), 완료 후 `onFinished` 실패도 무시 (`server/jobs.mjs:141-150`), idle free도 무시 (`server/jobs.mjs:215`).
- 영향: 디스크 오류/권한 문제 시 재시작 복구 정보나 asset record가 누락돼도 원인 파악이 어려움. 사용자는 결과 파일은 있는데 "다시 만들기/버전 기록"이 비는 상태를 만날 수 있음.
- 권장: 최소 서버 로그(컨텍스트 포함) 남기기. 치명적 저장 실패는 job 이벤트/상태에 warning 플래그 노출 고려.

### 4. [Medium] `routes.mjs` 단일 파일 집중으로 검증/권한/비즈니스 로직 일관성 유지 부담 큼
- 근거: `server/routes.mjs`가 인증 후 거의 모든 API 분기, 파일 접근, ffmpeg/LLM 호출, 프로젝트 변경, 프롬프트 로그를 처리(약 900라인).
- 영향: 신규 엔드포인트 추가 시 검증 누락/예외 처리 불일치 위험. 실제로 일부는 `HttpError`로 명확히 처리되지만, 일부는 빈 `catch`로 폴백(예: 오버레이/트림 JSON 파싱 실패 시 무시, `server/routes.mjs:283-293`, `352-360`).
- 권장: 도메인별 라우터/서비스 분리(파일 브라우저, jobs, story, media, project files). 공통 스키마 검증(zod/valibot 또는 수동 validator 모듈) 도입.

### 5. [Medium] LLM 프롬프트 로그는 낙관적 동시성에 의존하며 충돌 시 로그가 유실될 수 있음
- 근거: `withPromptLog()`가 read-modify-write 후 `writeText(..., mtimeMs)` 사용, 충돌/오류는 콘솔 경고만 남기고 본 작업은 계속 (`server/routes.mjs:41-67`).
- 영향: 동일 프로젝트에서 동시 생성/프롬프트 요청 시 마지막 기록만 남거나 로그가 비어 디버깅 정보가 손실될 수 있음.
- 권장: 프로젝트별 로그 append/머지 락 또는 재시도(충돌 시 재읽기-병합) 적용. 로그 유실 여부를 응답 메타에 표시 가능.

### 6. [Medium] 미디어 산출물 다운로드/썸네일 처리의 메모리 사용량
- 근거: ComfyUI 결과 다운로드가 전체를 `arrayBuffer()`로 읽어 메모리에 적재 후 저장 (`server/engine/comfy.mjs:206-214`). 비디오 썸네일도 ffmpeg stdout 버퍼 전체를 보관 (`server/routes.mjs:85-108`).
- 영향: 큰 비디오/이미지 산출물에서 메모리 사용량 급증 가능. 로컬 단일 사용자라도 긴 클립 처리 시 불안정해질 수 있음.
- 권장: 스트리밍 다운로드/파일 파이프 사용, 썸네일 캐시 크기 상한(개수뿐 아니라 바이트) 및 생성 타임아웃/동시성 제한 유지.

### 7. [Low] 보안 경계가 "브라우저 기준"에 맞춰져 있어 로컬 신뢰 모델을 명확히 해야 함
- 근거: GET은 토큰 없이 허용되고(`/api/session` 포함), 비GET만 토큰 필요 (`server/guard.mjs:33-56`). 토큰은 허용 Host/Origin 페이지에서 읽을 수 있음 (`server/routes.mjs:334-337`, `src/api.ts:129-147`).
- 영향: 의도된 로컬 앱 모델에는 맞지만, "로컬의 다른 프로세스/페이지가 제어 가능"하다는 점을 보안 경계로 오해하면 위험.
- 권장: README/design에 위협 모델(보호 대상: 원격/웹사이트 CSRF, 비보호 대상: 동일 사용자 로컬 프로세스)을 명시.

## 긍정적인 점
- 경로 검증이 일관적임: 프로젝트 ID/상대경로/실경로 탈출 방지 (`server/paths.mjs`), 프로젝트 파일 읽기/쓰기 확장자·루트 제한 (`server/projects.mjs`).
- 명령 실행은 대체로 `spawn` + 인자 배열 사용(`server/proc.mjs`, `server/llm.mjs`, `server/concat.mjs`, `server/engine/comfy.mjs`), 셸 문자열 조합이 거의 없음.
- 작업 큐가 단일 실행/취소/재시작 복구/배치 중단을 고려함 (`server/jobs.mjs`).
- 가드 테스트가 핵심 케이스(Host/Origin/token)를 커버함 (`test/guard.test.mjs`, 실행 통과).

## 테스트/품질 메모
- `package.json`에는 `test`, `build`(tsc+vite)만 확인됨; 린트 스크립트는 없음.
- 이번 리뷰에서는 전체 테스트/빌드를 실행하지 않았고, 가드 테스트만 실행함.
