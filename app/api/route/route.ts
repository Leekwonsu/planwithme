// POST /api/route — 카카오 도보·대중교통 프록시 (설계 보고서 4.3, 4.4)
// 결과는 저장하지 않는다(카카오 정책).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { distanceM } from '@/lib/geo';
import { takeQuota } from '@/lib/quota';
import { estimateLeg, normalizeTransit, normalizeWalk } from '@/lib/route';
import type { LatLng, LegRequest, LegResult } from '@/lib/types';

const KAKAO = 'https://dapi.kakao.com/v2/routing';
const MAX_LEGS = 30;

type Kind = 'walk' | 'publictraffic';

async function callKakao(kind: Kind, from: LatLng, to: LatLng): Promise<unknown | null> {
  if (process.env.USE_FIXTURES === '1') {
    const file = kind === 'walk' ? 'walk-sample.json' : 'transit-sample.json';
    return JSON.parse(await readFile(path.join(process.cwd(), 'fixtures', file), 'utf8'));
  }
  const key = process.env.KAKAO_REST_KEY;
  if (!key) throw new Error('KAKAO_REST_KEY가 설정되지 않았습니다.');
  if (!takeQuota(kind === 'walk' ? 'walk' : 'transit')) return null;

  const params = new URLSearchParams({
    start_x: String(from.lng),
    start_y: String(from.lat),
    end_x: String(to.lng),
    end_y: String(to.lat),
  });
  try {
    const res = await fetch(`${KAKAO}/${kind}?${params}`, {
      headers: { Authorization: `KakaoAK ${key}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function resolveLeg(leg: LegRequest, walkMaxKm: number): Promise<LegResult> {
  const { from, to } = leg;
  const d = distanceM(from, to);
  if (d < 20) {
    return {
      mode: 'walk',
      minutes: 0,
      distanceM: 0,
      label: '같은 장소',
      segments: [],
      estimated: false,
    };
  }

  const tryWalk = async () => {
    const w = normalizeWalk(await callKakao('walk', from, to));
    return w === 'TOO_FAR' ? null : w;
  };
  const tryTransit = async () => normalizeTransit(await callKakao('publictraffic', from, to), from, to);

  if (d / 1000 <= walkMaxKm) {
    return (await tryWalk()) ?? (await tryTransit()) ?? estimateLeg(from, to, walkMaxKm, '경로 조회 실패');
  }
  return (await tryTransit()) ?? (await tryWalk()) ?? estimateLeg(from, to, walkMaxKm, '경로 조회 실패');
}

function isLatLng(v: unknown): v is LatLng {
  const p = v as LatLng;
  return !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
}

export async function POST(request: Request) {
  let body: { legs?: LegRequest[] };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '잘못된 요청입니다.' }, { status: 400 });
  }
  const legs = (body.legs ?? []).filter((l) => isLatLng(l?.from) && isLatLng(l?.to)).slice(0, MAX_LEGS);
  const walkMaxKm = Number(process.env.WALK_MAX_KM) || 1.2;

  try {
    // 동시 호출 4개로 제한
    const results: LegResult[] = new Array(legs.length);
    let next = 0;
    const worker = async () => {
      while (next < legs.length) {
        const i = next++;
        results[i] = await resolveLeg(legs[i], walkMaxKm);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, legs.length) }, worker));
    return Response.json({ legs: results });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 });
  }
}
