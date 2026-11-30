// QuotaGuard: 서버 인스턴스 메모리 기준 일일 호출 수 집계(최선 노력).
// Vercel 서버리스는 인스턴스가 여러 개일 수 있어 정확한 합계는 아니다. 한도 근접 시 추정 모드로 전환하는 안전장치다.

type Api = 'tour' | 'walk' | 'transit';

const LIMITS: Record<Api, number> = { tour: 950, walk: 950, transit: 950 };
const counts: Record<Api, number> = { tour: 0, walk: 0, transit: 0 };
let day = todayKst();

function todayKst() {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

function roll() {
  const d = todayKst();
  if (d !== day) {
    day = d;
    counts.tour = counts.walk = counts.transit = 0;
  }
}

/** 호출 가능하면 카운트를 올리고 true */
export function takeQuota(api: Api): boolean {
  roll();
  if (counts[api] >= LIMITS[api]) return false;
  counts[api] += 1;
  return true;
}
