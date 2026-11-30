'use client';
// 플랜윗미 MVP 메인 화면: 상태·저장·API 호출 조정
import { useCallback, useEffect, useMemo, useState } from 'react';
import { legKey } from '@/lib/geo';
import { estimateLeg } from '@/lib/route';
import { canPlace, DEFAULT_LENGTH, findFreeSlot, initialSchedule, newId, sortedCards, usedSpotIds } from '@/lib/schedule';
import { SLOTS_PER_DAY, type LatLng, type LegResult, type Schedule, type Spot, type SpotsResponse, type Zone } from '@/lib/types';
import { useStored } from '@/lib/useStored';
import MapView, { type RouteLine } from './MapView';
import ScheduleBoard, { colorAt, type LegState } from './ScheduleBoard';
import SpotPanel from './SpotPanel';

function parseCenter(v: string | undefined): LatLng {
  const [lat, lng] = (v ?? '').split(',').map(Number);
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : { lat: 37.5826, lng: 126.9817 };
}
const DEFAULT_CENTER = parseCenter(process.env.NEXT_PUBLIC_DEFAULT_CENTER);
const WALK_MAX_KM = 1.2; // 클라이언트 추정용(서버 WALK_MAX_KM과 같은 기본값)

export default function Planner() {
  const [zone, setZone] = useStored<Zone | null>('pwm.zone', null);
  const [zoneResult, setZoneResult] = useStored<SpotsResponse | null>('pwm.zoneResult', null);
  const [saved, setSaved] = useStored<Spot[]>('pwm.saved', []);
  const [schedule, setSchedule, scheduleReady] = useStored<Schedule>('pwm.schedule', initialSchedule());

  const [drawMode, setDrawMode] = useState(false);
  const [tab, setTab] = useState<'zone' | 'saved'>('zone');
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // 경로 결과는 저장하지 않고 이 세션 메모리에만 둔다(카카오 정책)
  const [legMap, setLegMap] = useState<Record<string, LegResult>>({});
  const [pendingKeys, setPendingKeys] = useState<string[]>([]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600);
  }, []);

  // ---------- 파생 데이터 ----------
  const zoneSpots = useMemo(() => zoneResult?.spots ?? [], [zoneResult]);
  const savedIds = useMemo(() => new Set(saved.map((s) => s.contentid)), [saved]);
  const scheduledIds = useMemo(() => usedSpotIds(schedule), [schedule]);
  const spotsById = useMemo(() => {
    const m = new Map<string, Spot>();
    for (const s of saved) m.set(s.contentid, s);
    for (const s of zoneSpots) if (!m.has(s.contentid)) m.set(s.contentid, s);
    return m;
  }, [saved, zoneSpots]);
  const mapSpots = useMemo(() => [...spotsById.values()], [spotsById]);

  const selectedDay = schedule.days.find((d) => d.id === schedule.selectedDayId) ?? schedule.days[0];
  const dayCards = useMemo(() => (selectedDay ? sortedCards(selectedDay) : []), [selectedDay]);
  const dayPoints = useMemo(
    () => dayCards.map((c) => spotsById.get(c.spotId)).filter((s): s is Spot => !!s),
    [dayCards, spotsById],
  );

  const dayOrder = useMemo(() => {
    const m = new Map<string, { index: number; color: string }>();
    dayCards.forEach((c, i) => {
      if (!m.has(c.spotId)) m.set(c.spotId, { index: i + 1, color: colorAt(i) });
    });
    return m;
  }, [dayCards]);

  // ---------- F3: 구역 → 스팟 ----------
  const loadSpots = useCallback(
    async (z: Zone) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ lat: String(z.lat), lng: String(z.lng), radius: String(z.radiusM) });
        const res = await fetch(`/api/spots?${qs}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? '스팟을 불러오지 못했습니다.');
        setZoneResult(json as SpotsResponse);
        setTab('zone');
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [setZoneResult],
  );

  const onZoneDrawn = useCallback(
    (z: Zone) => {
      setDrawMode(false);
      setZone(z);
      setHighlightId(null);
      loadSpots(z);
    },
    [loadSpots, setZone],
  );

  // ---------- F4: 찜 ----------
  const toggleSave = (s: Spot) => {
    if (savedIds.has(s.contentid)) {
      if (scheduledIds.has(s.contentid)) {
        notify('일정에 쓰인 장소는 찜을 해제할 수 없어요. 먼저 일정 카드를 지워 주세요.');
        return;
      }
      setSaved((prev) => prev.filter((x) => x.contentid !== s.contentid));
    } else {
      setSaved((prev) => [...prev, s]);
    }
  };

  // ---------- 일정표 ----------
  const addSpotToDay = (s: Spot, dayId = schedule.selectedDayId, preferred?: number) => {
    const day = schedule.days.find((d) => d.id === dayId);
    if (!day) return;
    const pref = preferred == null ? undefined : Math.min(Math.max(0, preferred), SLOTS_PER_DAY - DEFAULT_LENGTH);
    const start = findFreeSlot(day, DEFAULT_LENGTH, pref);
    if (start == null) {
      notify(`${day.label}에 빈 시간이 없어요.`);
      return;
    }
    if (!savedIds.has(s.contentid)) setSaved((prev) => [...prev, s]); // 일정에 올리면 자동 찜
    setSchedule((prev) => ({
      selectedDayId: dayId,
      days: prev.days.map((d) =>
        d.id === dayId
          ? { ...d, cards: [...d.cards, { id: newId(), spotId: s.contentid, startSlot: start, lengthSlots: DEFAULT_LENGTH }] }
          : d,
      ),
    }));
  };

  const onDropSpot = (dayId: string, spotId: string, slot: number) => {
    const s = spotsById.get(spotId);
    if (s) addSpotToDay(s, dayId, slot);
  };

  const onUpdateCard = (dayId: string, cardId: string, start: number, length: number): boolean => {
    const day = schedule.days.find((d) => d.id === dayId);
    if (!day) return false;
    if (!canPlace(day, start, length, cardId)) {
      notify(start < 0 || start + length > SLOTS_PER_DAY || length < 1 ? '하루(00:00~24:00) 안에서만 조정할 수 있어요.' : '다른 일정과 시간이 겹쳐요.');
      return false;
    }
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d) =>
        d.id === dayId
          ? { ...d, cards: d.cards.map((c) => (c.id === cardId ? { ...c, startSlot: start, lengthSlots: length } : c)) }
          : d,
      ),
    }));
    return true;
  };

  const onRemoveCard = (dayId: string, cardId: string) =>
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d) => (d.id === dayId ? { ...d, cards: d.cards.filter((c) => c.id !== cardId) } : d)),
    }));

  const onAddDay = () =>
    setSchedule((prev) => {
      const id = newId();
      return { selectedDayId: id, days: [...prev.days, { id, label: `${prev.days.length + 1}일차`, cards: [] }] };
    });

  const onRemoveDay = (id: string) =>
    setSchedule((prev) => {
      const days = prev.days.filter((d) => d.id !== id).map((d, i) => ({ ...d, label: `${i + 1}일차` }));
      return { days, selectedDayId: prev.selectedDayId === id ? days[0].id : prev.selectedDayId };
    });

  // ---------- F5: 동선 (선택한 날, 바뀐 구간만) ----------
  const pairKeys = useMemo(
    () => dayPoints.slice(0, -1).map((a, i) => legKey(a, dayPoints[i + 1])),
    [dayPoints],
  );

  useEffect(() => {
    if (!scheduleReady) return;
    const missing: { key: string; from: LatLng; to: LatLng }[] = [];
    dayPoints.slice(0, -1).forEach((a, i) => {
      const b = dayPoints[i + 1];
      const key = legKey(a, b);
      if (!legMap[key] && !pendingKeys.includes(key) && !missing.some((m) => m.key === key)) {
        missing.push({ key, from: { lat: a.lat, lng: a.lng }, to: { lat: b.lat, lng: b.lng } });
      }
    });
    if (!missing.length) return;
    const keys = missing.map((m) => m.key);
    const timer = window.setTimeout(async () => {
      setPendingKeys((prev) => [...prev, ...keys]);
      try {
        const res = await fetch('/api/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ legs: missing.map(({ from, to }) => ({ from, to })) }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? '경로를 불러오지 못했습니다.');
        setLegMap((prev) => {
          const next = { ...prev };
          (json.legs as LegResult[]).forEach((leg, i) => (next[keys[i]] = leg));
          return next;
        });
      } catch (e) {
        // 서버 오류 시에도 반복 호출하지 않도록 직선거리 추정으로 채운다
        notify(`${(e as Error).message} 직선거리 추정으로 표시합니다.`);
        setLegMap((prev) => {
          const next = { ...prev };
          missing.forEach((m) => (next[m.key] = estimateLeg(m.from, m.to, WALK_MAX_KM, '서버 오류')));
          return next;
        });
      } finally {
        setPendingKeys((prev) => prev.filter((k) => !keys.includes(k)));
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [dayPoints, scheduleReady, legMap, pendingKeys, notify]);

  const legs: LegState[] = useMemo(
    () => pairKeys.map((k) => legMap[k] ?? (pendingKeys.includes(k) ? 'loading' : null)),
    [pairKeys, legMap, pendingKeys],
  );

  const routes: RouteLine[] = useMemo(
    () =>
      legs
        .map((l, i) => (l && l !== 'loading' ? { color: colorAt(i), segments: l.segments } : null))
        .filter((r): r is RouteLine => !!r),
    [legs],
  );

  const onHighlight = (id: string) => {
    setHighlightId(id);
    if (!zoneSpots.some((s) => s.contentid === id) && savedIds.has(id)) setTab('saved');
  };

  return (
    <div className="app">
      <header className="topbar">
        <h1>플랜윗미 <small>MVP</small></h1>
        <div className="top-actions">
          <button className={`draw-btn ${drawMode ? 'on' : ''}`} onClick={() => setDrawMode((v) => !v)}>
            {drawMode ? '그리기 취소' : '◯ 구역 그리기'}
          </button>
          {zone && (
            <span className="zone-info">
              반경 {zone.radiusM >= 1000 ? `${(zone.radiusM / 1000).toFixed(1)}km` : `${zone.radiusM}m`}
              <button onClick={() => loadSpots(zone)} title="다시 조회">↻</button>
            </span>
          )}
        </div>
      </header>

      <main className="main">
        <MapView
          center={zone ?? DEFAULT_CENTER}
          zone={zone}
          drawMode={drawMode}
          onZoneDrawn={onZoneDrawn}
          spots={mapSpots}
          savedIds={savedIds}
          dayOrder={dayOrder}
          highlightId={highlightId}
          onSpotClick={onHighlight}
          routes={routes}
        />
        <SpotPanel
          tab={tab}
          onTab={setTab}
          zoneSpots={zoneSpots}
          zoneInfo={zoneResult ? { n: zoneResult.n, available: zoneResult.available } : null}
          loading={loading}
          error={error}
          saved={saved}
          savedIds={savedIds}
          scheduledIds={scheduledIds}
          highlightId={highlightId}
          onHighlight={onHighlight}
          onToggleSave={toggleSave}
          onAddToDay={(s) => addSpotToDay(s)}
          dayLabel={selectedDay?.label ?? '일정'}
        />
      </main>

      <ScheduleBoard
        schedule={schedule}
        spotsById={spotsById}
        legs={legs}
        onSelectDay={(id) => setSchedule((prev) => ({ ...prev, selectedDayId: id }))}
        onAddDay={onAddDay}
        onRemoveDay={onRemoveDay}
        onUpdateCard={onUpdateCard}
        onRemoveCard={onRemoveCard}
        onDropSpot={onDropSpot}
        onHighlight={onHighlight}
      />

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
