# 플랜윗미 첫 MVP — 적용·실행 안내

설계 보고서(02, 첫 MVP판) F1~F5와 10분 단위 시각 조정을 구현한 코드입니다.

## 1. 내 프로젝트에 넣기

압축을 풀면 나오는 파일을 `planwithme` 프로젝트 루트에 **덮어쓰기**로 복사합니다.

```
app/layout.tsx            (교체)
app/page.tsx              (교체)
app/globals.css           (교체)
app/api/spots/route.ts    (신규) TourAPI 프록시 + 상위 n개 선정
app/api/route/route.ts    (신규) 카카오 도보·대중교통 프록시
components/Planner.tsx     (신규) 상태·저장·API 조정
components/MapView.tsx     (신규) 지도·구역 그리기·마커·경로선
components/SpotPanel.tsx   (신규) 스팟 목록·찜
components/ScheduleBoard.tsx (신규) 10분 단위 일정표
lib/*.ts                   (신규) 타입·정렬·경로 정리·일정 로직
fixtures/*.json            (신규) 실제로 받은 응답 3종
.env.example               (신규)
```

- `app/page.module.css`는 더 이상 쓰지 않으니 지워도 됩니다.
- `.gitignore`의 `.env*` 줄 아래에 `!.env.example`을 한 줄 추가하면 예시 파일이 커밋됩니다.
- `@/` 경로 별칭(create-next-app 기본값)을 사용합니다.

## 2. 실행

```powershell
npm run dev
```

http://localhost:3000 에서 확인합니다. 외부 API를 아끼며 화면만 다듬을 때는 `.env.local`에 `USE_FIXTURES=1`을 넣고 서버를 재시작하세요. 이 모드에서는 저장해 둔 응답을 돌려줍니다. 위치와 맞지 않는 결과가 나오는 것은 정상입니다. 실제 호출로 돌아가려면 `USE_FIXTURES=0`.

배포는 `git add . && git commit -m "MVP" && git push`이면 Vercel이 자동으로 빌드합니다.

## 3. 사용법

1. 상단 **◯ 구역 그리기** → 지도에서 중심을 누른 채 끌어 원을 그리고 손을 뗍니다.
2. 오른쪽 **구역 스팟** 목록에 사진·이름·대분류·거리가 나옵니다. 분류 칩으로 거를 수 있습니다.
3. **♡**로 찜합니다. 찜한 장소는 지도에 분홍 테두리로 표시되고 새로고침해도 남습니다.
4. **＋일정**을 누르거나 목록 항목을 일정표 행으로 끌어다 놓습니다. 끌어 놓으면 놓은 시각에, 버튼으로 넣으면 마지막 카드 뒤(빈 날은 09:00)에 60분 카드가 생깁니다.
5. 일정 카드는 이렇게 조정합니다.
   - 카드를 좌우로 끌면 시작 시각이 10분 단위로 옮겨집니다.
   - 카드 오른쪽 끝을 끌면 길이가 바뀝니다.
   - 카드를 한 번 누르면 아래에 **시작·길이 ±10분** 버튼이 나옵니다. 모바일에서는 이 버튼을 쓰세요.
   - 다른 카드와 겹치는 위치로는 옮겨지지 않습니다.
6. 선택한 날짜 행은 시간 순서대로 구간 동선이 자동 계산됩니다.
   - 카드 아래 초록 칩: 이동수단과 시간. 이동시간이 카드 사이 간격보다 길면 빨간색으로 바뀝니다.
   - 일정표 아래 목록: "🚇 1호선 시청→종로3가 · 13분 · 1,550원" 같은 상세 정보
   - 지도: 카드 색과 같은 경로선. 대중교통은 실선, 장소↔정류장과 환승 도보는 점선입니다.
7. **＋ 날짜 추가**로 일차를 늘리고, 행 이름을 누르면 그 날의 동선이 지도에 그려집니다.

## 4. 설계 보고서 대응

| 설계 | 구현 위치 |
|---|---|
| 4.1 n = clamp(⌈3·πr²⌉, 5, 40), 정렬식 `dist × (사진?1:1.5)`, 분류별 최소 1곳 | `lib/tour.ts` `spotCount`, `rankSpots` |
| 4.2 카페 = 39 + `FD05`(보조 `A05020900`) | `lib/tour.ts` `categorize` |
| 3.2 전체 분류 일괄 조회, 최대 3페이지, 10분 캐시, 키 오류(XML) 처리 | `app/api/spots/route.ts` |
| 4.3 거리 1.2km 기준 도보/대중교통, 최단 `totalTime`, 심야 제외, 노선 중복 제거, 누락 도보 점선, 대체(대중교통→도보→추정) | `lib/route.ts`, `app/api/route/route.ts` |
| OQ-06 일정에 쓰인 스팟은 찜 해제 불가 | `components/Planner.tsx` `toggleSave` |
| OQ-07 카드 겹침 금지, 10분 슬롯 0~143 | `lib/schedule.ts` `canPlace` |
| 4.5 이미지 https 변환, 원본 비율(`object-fit: contain`), 출처 표기 | `lib/tour.ts`, `SpotPanel.tsx`, `globals.css` |
| QuotaGuard(인스턴스별 일 950건) | `lib/quota.ts` |
| 경로 결과는 저장하지 않음(세션 메모리만) | `Planner.tsx` `legMap` |

## 5. 알려진 한계

- 찜·일정은 이 브라우저의 localStorage에만 저장됩니다.
- 대중교통 시간은 조회 시점 기준입니다.
- QuotaGuard는 서버 인스턴스별 집계라 정확한 합계가 아닙니다.
- 목록에서 일정표로 끌어 놓기는 PC 전용입니다. 모바일은 **＋일정** 버튼을 쓰세요.
