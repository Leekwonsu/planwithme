// TourAPI 응답 정규화와 상위 n개 선정 (설계 보고서 3.2, 4.1, 4.2)
import type { Category, Spot } from './types';

/** 축제·행사(15), 여행코스(25)는 제외 */
const EXCLUDED_TYPES = new Set(['15', '25']);

/* eslint-disable @typescript-eslint/no-explicit-any */
export function categorize(item: any): Category {
  const t = String(item.contenttypeid ?? '');
  if (t === '39') {
    const isCafe = item.lclsSystm2 === 'FD05' || item.cat3 === 'A05020900';
    return isCafe ? 'cafe' : 'food';
  }
  switch (t) {
    case '32':
      return 'stay';
    case '12':
      return 'tour';
    case '14':
      return 'culture';
    case '38':
      return 'shopping';
    case '28':
      return 'leports';
    default:
      return 'etc';
  }
}

export function toHttps(url: unknown): string | null {
  if (typeof url !== 'string' || url.trim() === '') return null;
  return url.trim().replace(/^http:\/\//i, 'https://');
}

/** TourAPI 원본 JSON → Spot[] (items가 빈 문자열이거나 item이 단일 객체인 경우 처리) */
export function normalizeTourItems(raw: any): Spot[] {
  const items = raw?.response?.body?.items;
  if (!items || typeof items !== 'object') return [];
  let list = items.item;
  if (!list) return [];
  if (!Array.isArray(list)) list = [list];

  const out: Spot[] = [];
  for (const it of list) {
    if (EXCLUDED_TYPES.has(String(it.contenttypeid))) continue;
    const lat = parseFloat(it.mapy);
    const lng = parseFloat(it.mapx);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const image = toHttps(it.firstimage);
    out.push({
      contentid: String(it.contentid),
      title: String(it.title ?? '').trim(),
      lat,
      lng,
      category: categorize(it),
      contenttypeid: String(it.contenttypeid),
      image,
      thumb: toHttps(it.firstimage2) ?? image,
      copyright: String(it.cpyrhtDivCd ?? ''),
      dist: parseFloat(it.dist) || 0,
      addr: [it.addr1, it.addr2].filter(Boolean).join(' '),
    });
  }
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export function tourTotalCount(raw: unknown): number {
  const n = Number((raw as { response?: { body?: { totalCount?: unknown } } })?.response?.body?.totalCount);
  return Number.isFinite(n) ? n : 0;
}

/** n = clamp(ceil(k·πr²), 5, 40) */
export function spotCount(radiusM: number, k = 3): number {
  const areaKm2 = Math.PI * (radiusM / 1000) ** 2;
  return Math.min(40, Math.max(5, Math.ceil(k * areaKm2)));
}

/**
 * 정렬값 = dist × (사진 있음 ? 1 : penalty), 작은 순.
 * 대분류마다 1위를 먼저 뽑고 남은 자리를 정렬 순서대로 채운다.
 */
export function rankSpots(spots: Spot[], n: number, penalty = 1.5): Spot[] {
  const unique = new Map<string, Spot>();
  for (const s of spots) if (!unique.has(s.contentid)) unique.set(s.contentid, s);

  const scored = [...unique.values()]
    .map((s) => ({ s, score: s.dist * (s.image ? 1 : penalty) }))
    .sort((a, b) => a.score - b.score);

  const picked: typeof scored = [];
  const used = new Set<string>();
  const seenCategory = new Set<Category>();

  for (const x of scored) {
    if (picked.length >= n) break;
    if (seenCategory.has(x.s.category)) continue;
    seenCategory.add(x.s.category);
    picked.push(x);
    used.add(x.s.contentid);
  }
  for (const x of scored) {
    if (picked.length >= n) break;
    if (used.has(x.s.contentid)) continue;
    picked.push(x);
    used.add(x.s.contentid);
  }
  return picked.sort((a, b) => a.score - b.score).map((x) => x.s);
}
