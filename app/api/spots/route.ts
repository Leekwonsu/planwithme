// GET /api/spots?lat&lng&radius — TourAPI 프록시 + 상위 n개 선정 (설계 보고서 4.1, 4.4)
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { takeQuota } from '@/lib/quota';
import { normalizeTourItems, rankSpots, spotCount, tourTotalCount } from '@/lib/tour';
import type { Spot, SpotsResponse } from '@/lib/types';

const TOUR_URL = 'https://apis.data.go.kr/B551011/KorService2/locationBasedList2';
const ROWS = 200;
const MAX_PAGES = 3;
const CACHE_MS = 10 * 60 * 1000;

const cache = new Map<string, { at: number; spots: Spot[] }>();

function num(v: string | null) {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

async function fetchTourPage(lat: number, lng: number, radius: number, pageNo: number) {
  const key = process.env.TOURAPI_SERVICE_KEY;
  if (!key) throw new Error('TOURAPI_SERVICE_KEY가 설정되지 않았습니다.');
  if (!takeQuota('tour')) throw new Error('오늘 TourAPI 호출 한도에 가까워 조회를 멈췄습니다.');

  const params = new URLSearchParams({
    serviceKey: key, // Decoding 키 → URLSearchParams가 인코딩
    MobileOS: 'ETC',
    MobileApp: 'PlanWithMe',
    _type: 'json',
    mapX: String(lng),
    mapY: String(lat),
    radius: String(Math.round(radius)),
    numOfRows: String(ROWS),
    pageNo: String(pageNo),
    arrange: 'E',
  });
  const res = await fetch(`${TOUR_URL}?${params}`, { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    // 키 오류 등은 _type=json이어도 XML로 온다
    const msg = text.match(/<returnAuthMsg>(.*?)<\/returnAuthMsg>/)?.[1] ?? text.slice(0, 120);
    throw new Error(`TourAPI 오류: ${msg}`);
  }
  const code = (json as { response?: { header?: { resultCode?: string; resultMsg?: string } } })?.response?.header;
  if (code?.resultCode && code.resultCode !== '0000') throw new Error(`TourAPI 오류: ${code.resultMsg}`);
  return json;
}

async function loadSpots(lat: number, lng: number, radius: number): Promise<Spot[]> {
  if (process.env.USE_FIXTURES === '1') {
    const raw = JSON.parse(await readFile(path.join(process.cwd(), 'fixtures', 'tour-sample.json'), 'utf8'));
    return normalizeTourItems(raw);
  }
  const first = await fetchTourPage(lat, lng, radius, 1);
  const spots = normalizeTourItems(first);
  const pages = Math.min(MAX_PAGES, Math.ceil(tourTotalCount(first) / ROWS));
  for (let p = 2; p <= pages; p++) spots.push(...normalizeTourItems(await fetchTourPage(lat, lng, radius, p)));
  return spots;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lat = num(url.searchParams.get('lat'));
  const lng = num(url.searchParams.get('lng'));
  const radius = num(url.searchParams.get('radius'));

  if (!(lat >= 33 && lat <= 39 && lng >= 124 && lng <= 132)) {
    return Response.json({ error: '국내 좌표만 조회할 수 있습니다.' }, { status: 400 });
  }
  if (!(radius >= 50 && radius <= 20000)) {
    return Response.json({ error: '반경은 50m~20km여야 합니다.' }, { status: 400 });
  }

  const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)},${Math.round(radius)}`;
  try {
    let spots: Spot[];
    const hit = cache.get(cacheKey);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      spots = hit.spots;
    } else {
      spots = await loadSpots(lat, lng, radius);
      cache.set(cacheKey, { at: Date.now(), spots });
      if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    }
    const k = Number(process.env.SPOT_DENSITY_K) || 3;
    const penalty = Number(process.env.SPOT_NO_IMAGE_PENALTY) || 1.5;
    const n = spotCount(radius, k);
    const inZone = spots.filter((s) => s.dist <= radius + 1);
    const body: SpotsResponse = { n, available: inZone.length, spots: rankSpots(inZone, n, penalty) };
    return Response.json(body);
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 503 });
  }
}
