# State

## Current Wave

- **Wave:** 9
- **Status:** Ready
- **Cache Status:** CLEAN
- **Last Checkpoint:** (없음)

## Wave History

| Wave | 작업 내용 | 상태 |
|------|-----------|------|
| 0 | 프로젝트 초기화, 설계서(docs/design.md), 이름 변경(VideoStudioOM), E: 이동, 구현 계획(docs/plan.md) | Done |
| 1 | 스파이크: 에이전트 CLI 비대화형 검증(Claude만, docs/spike-agent.md) → 에이전트 방식 비채택, LLM 텍스트 호출로 계획 개정 | Done |
| 2 | P1 골격(접근 보호, 설정, 프로젝트 저장소, SSE, 미디어 Range, UI 틀, 프로젝트 목록). 테스트 29개, 브라우저 확인 | Done |
| 3 | P2 설정과 도구 브릿지, 미디어 화면(전체 만들기/이어 붙이기/다시 만들기/지우기), 외부 워크플로 설정 | Done |
| 4 | Installed Flagship Scene UI Native Full 2026-10-19 in ComfyUI Rev0; audited docs and VideoStudioOM integration candidates | Done |
| 5 | Added ComfyUI-Flagship-Face-Adapters from GitHub commit b66fb8a and verified full ComfyUI CPU quick-test | Done |
| 6 | 장면 중심 흐름 정리, 그림 설명(QwenVL 4B)을 영상 프롬프트에 사용, 참조 영상 선택, 이어붙이기 방식 설정(모션 이어받기: R2V/I2V/S2V), CACHE flush | Done |
| 7 | 편집기 타임라인(버전 연결·전체 비교·재생 연동), R2V 참조 영상=캐릭터 바꾸기(장면 구간 조각, 배경/소품 역할), S2V 대사 오디오 배치, 이음새(멈춤 규칙 해제, 모션 이어받기 기본), 코드 리뷰 반영 | Done |
| 8 | 모든 방식 모션 이어붙이기 확인(클립 기록 `continueMode`), 인물 바꾸기도 앞 클립 이어받기, 자세 문장 삭제(프롬프트 최종 정리), 참조 영상 컷 위치 안내, CACHE flush, 문서 정리 | Done |
| 9 | 참조 라이브러리(Pose·의상·초상·캐릭터 카드, CharaDB, `my` 폴더 자동 반영), X·Y 조합판, 캐릭터 디자인 시트, 참조 폴더 정리, 코드 리뷰 11건 수정. 테스트 284개 | Done |

## Session Notes

- 2026-10-19: 프로젝트를 E:\Claude\VideoStudioOM 으로 이동. /startpjt로 초기화. 엔진은 OpenMontage(E:\Claude\OpenMontage), 음악은 SongYUE2(4311).
