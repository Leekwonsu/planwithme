// 카카오 도보·대중교통 응답 정리와 추정 (설계 보고서 3.3, 3.4, 4.3, DEC-19)
import { distanceM, formatDistance } from './geo';
import type { LatLng, LegResult, Segment } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Pt = [number, number];

/** 카카오 points [경도, 위도] → [위도, 경도] */
function toLatLngPoints(points: any): Pt[] {
  if (!Array.isArray(points)) return [];
  return points
    .filter((p: any) => Array.isArray(p) && p.length >= 2)
    .map((p: any) => [Number(p[1]), Number(p[0])] as Pt);
}

const minutesOf = (sec: number) => Math.max(1, Math.round(sec / 60));

export function formatFare(fare: any): string | undefined {
  if (!fare) return undefined;
  const won = (v: number) => `${Number(v).toLocaleString('ko-KR')}원`;
  if (fare.value != null) return Number(fare.value) === 0 ? '무료' : won(fare.value);
  if (fare.min != null && fare.max != null) {
    return fare.min === fare.max ? won(fare.min) : `${won(fare.min)}~${won(fare.max)}`;
  }
  return undefined;
}

/** 도보 응답 → LegResult. 실패하면 null, 너무 멀면 'TOO_FAR' */
export function normalizeWalk(res: any): LegResult | null | 'TOO_FAR' {
  if (res?.status === 'TOO_FAR_AWAY') return 'TOO_FAR';
  if (res?.status !== 'OK' || !res.route) return null;
  const p = res.route.properties ?? {};
  const points: Pt[] = (res.route.legs ?? []).flatMap((l: any) =>
    (l.steps ?? []).flatMap((s: any) => toLatLngPoints(s.path?.points)),
  );
  const minutes = minutesOf(Number(p.totalTime) || 0);
  const distance = Number(p.totalDistance) || 0;
  const guidance: string[] = (res.route.legs ?? [])
    .flatMap((l: any) => (l.steps ?? []).map((s: any) => String(s.properties?.guidance ?? '').trim()))
    .filter(Boolean);
  return {
    mode: 'walk',
    minutes,
    distanceM: distance,
    label: `🚶 도보 ${minutes}분 · ${formatDistance(distance)}`,
    segments: [{ type: 'WALK', names: [], dashed: false, points, minutes } as Segment],
    estimated: false,
    guidance,
    link: typeof p.landingUrl === 'string' ? p.landingUrl : undefined,
  };
}

const isNight = (name: string) => name.includes('(심야)');

/** 대중교통 응답 → 최적 후보 1개를 LegResult로. 출발·도착 장소↔정류장은 점선 직선으로 보완 */
export function normalizeTransit(res: any, from: LatLng, to: LatLng): LegResult | null {
  if (res?.status !== 'OK' || !Array.isArray(res.routes) || res.routes.length === 0) return null;

  const transitSteps = (r: any) => (r.steps ?? []).filter((s: any) => s.properties?.type !== 'WALKING');
  const nightOnly = (r: any) => {
    const ts = transitSteps(r);
    return (
      ts.length > 0 &&
      ts.every((s: any) => {
        const vs = s.properties?.vehicles ?? [];
        return vs.length > 0 && vs.every((v: any) => isNight(String(v.name)));
      })
    );
  };

  const candidates = res.routes.filter((r: any) => !nightOnly(r));
  const pool = candidates.length ? candidates : res.routes;
  const best = [...pool].sort(
    (a: any, b: any) =>
      (a.properties?.totalTime ?? Infinity) - (b.properties?.totalTime ?? Infinity) ||
      (a.properties?.transfers ?? 0) - (b.properties?.transfers ?? 0),
  )[0];

  const segments: Segment[] = (best.steps ?? []).map((s: any) => {
    const pr = s.properties ?? {};
    const t = pr.type === 'SUBWAY' ? 'SUBWAY' : pr.type === 'BUS' ? 'BUS' : 'WALK';
    const names: string[] = [
      ...new Set<string>((pr.vehicles ?? []).map((v: any) => String(v.name)).filter((n: string) => !isNight(n))),
    ];
    const stops = pr.stops ?? [];
    return {
      type: t,
      names,
      from: stops[0]?.name,
      to: stops[stops.length - 1]?.name,
      dashed: t === 'WALK',
      points: toLatLngPoints(s.path?.points),
      minutes: pr.time != null ? minutesOf(Number(pr.time)) : undefined,
      stops: t !== 'WALK' && stops.length > 1 ? stops.length - 1 : undefined,
    } as Segment;
  });

  // 응답에 없는 장소↔정류장 도보 구간을 점선 직선으로 보완
  const first = segments.find((s) => s.points.length)?.points[0];
  const lastSeg = [...segments].reverse().find((s) => s.points.length);
  const last = lastSeg?.points[lastSeg.points.length - 1];
  const connect = (a: LatLng, b: Pt): Segment | null =>
    distanceM(a, { lat: b[0], lng: b[1] }) > 15
      ? { type: 'CONNECT', names: [], dashed: true, points: [[a.lat, a.lng], b] }
      : null;
  const head = first ? connect(from, first) : null;
  const tail = last ? connect(to, last) : null;
  if (tail) tail.points.reverse();
  const allSegments = [head, ...segments, tail].filter(Boolean) as Segment[];

  const bp = best.properties ?? {};
  const minutes = minutesOf(Number(bp.totalTime) || 0);
  const transfers = Number(bp.transfers) || 0;
  const fare = formatFare(bp.fare);

  const rides = segments.filter((s) => s.type === 'SUBWAY' || s.type === 'BUS');
  const rideText = (s: Segment) => {
    const emoji = s.type === 'SUBWAY' ? '🚇' : '🚌';
    const name = s.names.length > 2 ? `${s.names.slice(0, 2).join('·')} 외 ${s.names.length - 2}` : s.names.join('·');
    return `${emoji} ${name || (s.type === 'SUBWAY' ? '지하철' : '버스')}`;
  };
  let head1 = rides.map(rideText).join(' → ');
  if (rides.length === 1 && rides[0].from && rides[0].to) head1 += ` ${rides[0].from}→${rides[0].to}`;
  const parts = [head1 || '🚇 대중교통', `${minutes}분`];
  if (transfers > 0) parts.push(`환승 ${transfers}회`);
  if (fare) parts.push(fare);

  return {
    mode: 'transit',
    minutes,
    distanceM: Number(bp.totalDistance) || 0,
    fare,
    transfers,
    label: parts.join(' · '),
    segments: allSegments,
    estimated: false,
    link: typeof res.properties?.landingURL === 'string' ? res.properties.landingURL : undefined,
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 직선거리 기반 추정: 도보 4km/h, 대중교통 직선×1.3 ÷ 20km/h + 5분 */
export function estimateLeg(from: LatLng, to: LatLng, walkMaxKm: number, note?: string): LegResult {
  const d = distanceM(from, to);
  const km = d / 1000;
  const walk = km <= walkMaxKm;
  const minutes = Math.max(1, Math.round(walk ? (km / 4) * 60 : ((km * 1.3) / 20) * 60 + 5));
  return {
    mode: 'estimate',
    minutes,
    distanceM: d,
    label: `${walk ? '🚶 도보' : '🚇 대중교통'} 약 ${minutes}분 (추정)`,
    segments: [
      { type: 'CONNECT', names: [], dashed: true, points: [[from.lat, from.lng], [to.lat, to.lng]] },
    ],
    estimated: true,
    note,
  };
}
