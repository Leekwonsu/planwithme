'use client';
// 플랜윗미 MVP 메인 화면: 왼쪽 하루 일정 열 · 가운데 지도 · 오른쪽 장소
import { useCallback, useEffect, useMemo, useState } from 'react';
import { legKey } from '@/lib/geo';
import { estimateLeg } from '@/lib/route';
import { canPlace, DEFAULT_LENGTH, findFreeSlot, initialSchedule, newId, sortedCards, usedSpotIds } from '@/lib/schedule';
import { CATEGORY_META, SLOTS_PER_DAY, type LatLng, type LegResult, type Schedule, type Spot, type SpotsResponse, type Zone } from '@/lib/types';
import { useStored } from '@/lib/useStored';
import MapView, { type RouteLine } from './MapView';
import ScheduleBoard, { colorAt, SLOT_H, type LegState } from './ScheduleBoard';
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
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ spot: Spot; x: number; y: number } | null>(null);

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

  const dayIndex = Math.max(0, schedule.days.findIndex((d) => d.id === schedule.selectedDayId));
  const selectedDay = schedule.days[dayIndex];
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

  // ---------- 구역 → 장소 ----------
  const loadSpots = useCallback(
    async (z: Zone) => {
      setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({ lat: String(z.lat), lng: String(z.lng), radius: String(z.radiusM) });
        const res = await fetch(`/api/spots?${qs}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? '장소를 불러오지 못했습니다.');
        setZoneResult(json as SpotsResponse);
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

  // ---------- 찜 ----------
  const toggleSave = (s: Spot) => {
    if (savedIds.has(s.contentid)) {
      if (scheduledIds.has(s.contentid)) {
        notify('일정에 쓰인 장소는 찜을 해제할 수 없어요.');
        return;
      }
      setSaved((prev) => prev.filter((x) => x.contentid !== s.contentid));
    } else {
      setSaved((prev) => [...prev, s]);
    }
  };

  // ---------- 일정 ----------
  const addSpotToDay = useCallback(
    (s: Spot, dayId: string, preferred?: number) => {
      const day = schedule.days.find((d) => d.id === dayId);
      if (!day) return;
      const pref = preferred == null ? undefined : Math.min(Math.max(0, preferred), SLOTS_PER_DAY - DEFAULT_LENGTH);
      const start = findFreeSlot(day, DEFAULT_LENGTH, pref);
      if (start == null) {
        notify(`${day.label}에 빈 시간이 없어요.`);
        return;
      }
      setSaved((prev) => (prev.some((x) => x.contentid === s.contentid) ? prev : [...prev, s])); // 일정에 올리면 자동 찜
      setSchedule((prev) => ({
        selectedDayId: dayId,
        days: prev.days.map((d) =>
          d.id === dayId
            ? { ...d, cards: [...d.cards, { id: newId(), spotId: s.contentid, startSlot: start, lengthSlots: DEFAULT_LENGTH }] }
            : d,
        ),
      }));
    },
    [schedule.days, notify, setSaved, setSchedule],
  );

  const updateDayCards = (fn: (cards: Schedule['days'][number]['cards']) => Schedule['days'][number]['cards']) =>
    setSchedule((prev) => ({
      ...prev,
      days: prev.days.map((d) => (d.id === selectedDay?.id ? { ...d, cards: fn(d.cards) } : d)),
    }));

  const onUpdateCard = (cardId: string, start: number, length: number): boolean => {
    if (!selectedDay) return false;
    if (!canPlace(selectedDay, start, length, cardId)) {
      notify(start < 0 || start + length > SLOTS_PER_DAY || length < 1 ? '하루(00:00~24:00) 안에서만 조정할 수 있어요.' : '다른 일정과 시간이 겹쳐요.');
      return false;
    }
    updateDayCards((cards) => cards.map((c) => (c.id === cardId ? { ...c, startSlot: start, lengthSlots: length } : c)));
    return true;
  };
  const onRemoveCard = (cardId: string) => updateDayCards((cards) => cards.filter((c) => c.id !== cardId));
  const onMemo = (cardId: string, memo: string) => updateDayCards((cards) => cards.map((c) => (c.id === cardId ? { ...c, memo } : c)));

  const goDay = (i: number) => {
    const d = schedule.days[i];
    if (d) setSchedule((prev) => ({ ...prev, selectedDayId: d.id }));
  };
  const onAddDay = () =>
    setSchedule((prev) => {
      const id = newId();
      return { selectedDayId: id, days: [...prev.days, { id, label: `${prev.days.length + 1}일차`, cards: [] }] };
    });
  const onRemoveDay = () =>
    setSchedule((prev) => {
      const idx = prev.days.findIndex((d) => d.id === prev.selectedDayId);
      const days = prev.days.filter((d) => d.id !== prev.selectedDayId).map((d, i) => ({ ...d, label: `${i + 1}일차` }));
      return { days, selectedDayId: days[Math.max(0, idx - 1)].id };
    });

  // ---------- 장소 카드 → 일정 열 끌어 놓기 (마우스·터치 공용 포인터 드래그) ----------
  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => setDragging((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d));
    const onUp = (e: PointerEvent) => {
      const spot = dragging.spot;
      setDragging(null);
      const under = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
      const track = under?.closest('[data-day-track]') as HTMLElement | null;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      addSpotToDay(spot, track.dataset.dayTrack as string, Math.floor((e.clientY - rect.top) / SLOT_H));
    };
    const onCancel = () => setDragging(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
    window.addEventListener('pointercancel', onCancel, { once: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 끌기 시작 시점에 한 번 등록
  }, [dragging?.spot.contentid]);

  // ---------- 동선 (선택한 날, 바뀐 구간만) ----------
  const pairKeys = useMemo(() => dayPoints.slice(0, -1).map((a, i) => legKey(a, dayPoints[i + 1])), [dayPoints]);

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

  return (
    <div className={`app ${dragging ? 'is-dragging' : ''}`}>
      {selectedDay && (
        <ScheduleBoard
          key={selectedDay.id}
          day={selectedDay}
          dayIndex={dayIndex}
          dayCount={schedule.days.length}
          onPrevDay={() => goDay(dayIndex - 1)}
          onNextDay={() => goDay(dayIndex + 1)}
          onAddDay={onAddDay}
          onRemoveDay={onRemoveDay}
          spotsById={spotsById}
          legs={legs}
          onUpdateCard={onUpdateCard}
          onRemoveCard={onRemoveCard}
          onMemo={onMemo}
          onHighlight={setHighlightId}
        />
      )}

      <main className="map-col">
        <MapView
          center={zone ?? DEFAULT_CENTER}
          zone={zone}
          drawMode={drawMode}
          onToggleDraw={() => setDrawMode((v) => !v)}
          onZoneDrawn={onZoneDrawn}
          spots={mapSpots}
          savedIds={savedIds}
          dayOrder={dayOrder}
          highlightId={highlightId}
          onSpotClick={setHighlightId}
          routes={routes}
        />
      </main>

      <SpotPanel
        spots={zoneSpots}
        loading={loading}
        error={error}
        savedIds={savedIds}
        scheduledIds={scheduledIds}
        highlightId={highlightId}
        onHighlight={setHighlightId}
        onToggleSave={toggleSave}
        onBeginDrag={(spot, x, y) => setDragging({ spot, x, y })}
      />

      {dragging && (
        <div className="drag-ghost" style={{ left: dragging.x, top: dragging.y, ['--c' as string]: CATEGORY_META[dragging.spot.category].color }}>
          {CATEGORY_META[dragging.spot.category].emoji} {dragging.spot.title}
        </div>
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
