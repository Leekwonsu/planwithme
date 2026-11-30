'use client';
// 왼쪽 일정 열: 하루 1열(10분 슬롯, 세로), 일차 이동, 카드·동선 펼침 패널
import { useEffect, useRef, useState } from 'react';
import { formatDistance, slotToTime } from '@/lib/geo';
import { sortedCards } from '@/lib/schedule';
import { CATEGORY_META, SLOTS_PER_DAY, type Card, type Day, type LegResult, type Segment, type Spot } from '@/lib/types';

export const SLOT_H = 10; // px per 10분
export const PALETTE = ['#e4572e', '#3d6ad6', '#2a9d5c', '#8e44ad', '#d4a017', '#16a2b8', '#c2185b', '#5d4037', '#455a64', '#7cb342'];
export const colorAt = (i: number) => PALETTE[i % PALETTE.length];

export type LegState = LegResult | 'loading' | null;

interface Props {
  day: Day;
  dayIndex: number;
  dayCount: number;
  onPrevDay: () => void;
  onNextDay: () => void;
  onAddDay: () => void;
  onRemoveDay: () => void;
  spotsById: Map<string, Spot>;
  legs: LegState[]; // 정렬된 카드의 인접 쌍
  onUpdateCard: (cardId: string, start: number, length: number) => boolean;
  onRemoveCard: (cardId: string) => void;
  onMemo: (cardId: string, memo: string) => void;
  onHighlight: (spotId: string) => void;
}

interface DragState {
  cardId: string;
  mode: 'move' | 'resize';
  y0: number;
  start0: number;
  len0: number;
  start: number;
  len: number;
  moved: boolean;
}

type PopTarget = { kind: 'card'; id: string } | { kind: 'leg'; index: number };
type Pop = PopTarget & { top: number; left: number; pinned: boolean };
const sameTarget = (a: PopTarget, b: PopTarget) =>
  a.kind === 'card' ? b.kind === 'card' && a.id === b.id : b.kind === 'leg' && a.index === b.index;

const ICON: Record<Segment['type'], string> = { SUBWAY: '🚇', BUS: '🚌', WALK: '🚶', CONNECT: '🚶' };
const legIcon = (l: LegResult) =>
  l.mode === 'transit' ? (l.segments.some((s) => s.type === 'SUBWAY') ? '🚇' : '🚌') : l.mode === 'walk' ? '🚶' : '≈';
const station = (name: string | undefined, subway: boolean) =>
  !name ? '' : subway && !name.endsWith('역') ? `${name}역` : name;

function googleSearchUrl(spot: Spot) {
  const area = spot.addr.split(' ').slice(0, 2).join(' ');
  return `https://www.google.com/search?q=${encodeURIComponent(`${spot.title} ${area}`.trim())}`;
}

export default function ScheduleBoard(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);

  const cards = sortedCards(p.day);
  const totalTravel = p.legs.reduce((sum, l) => sum + (l && l !== 'loading' ? l.minutes : 0), 0);

  // 첫 카드(없으면 08:00) 위치로 스크롤
  const firstStart = cards[0]?.startSlot;
  useEffect(() => {
    const target = firstStart != null ? Math.max(0, firstStart - 3) : 48;
    if (scrollRef.current) scrollRef.current.scrollTop = target * SLOT_H;
    // 일차가 바뀌면 부모가 key로 이 컴포넌트를 새로 만든다 → 마운트 시 1회
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 고정된 패널은 바깥을 누르면 닫힘
  useEffect(() => {
    if (!pop?.pinned) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.pop') || t.closest('.dc-card') || t.closest('.dc-leg')) return;
      setPop(null);
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [pop?.pinned]);

  const anchor = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const col = colRef.current?.getBoundingClientRect();
    const top = Math.min(Math.max(8, r.top), window.innerHeight - 380);
    return { top: Math.max(8, top), left: (col?.right ?? r.right) + 8 };
  };
  const cancelClose = () => {
    if (closeTimer.current) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const scheduleClose = () => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setPop((cur) => (cur && !cur.pinned ? null : cur)), 180);
  };
  const hoverOpen = (e: React.PointerEvent<HTMLElement>, next: PopTarget) => {
    if (e.pointerType !== 'mouse' || drag) return;
    cancelClose();
    const pos = anchor(e.currentTarget);
    setPop((cur) => (cur?.pinned ? cur : { ...next, ...pos, pinned: false }));
  };
  const pinOpen = (el: HTMLElement, next: PopTarget) => {
    cancelClose();
    const pos = anchor(el);
    setPop((cur) => (cur && cur.pinned && sameTarget(cur, next) ? null : { ...next, ...pos, pinned: true }));
  };

  // ----- 카드 끌기(세로): 이동·길이 -----
  const beginDrag = (e: React.PointerEvent, card: Card, mode: DragState['mode']) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({ cardId: card.id, mode, y0: e.clientY, start0: card.startSlot, len0: card.lengthSlots, start: card.startSlot, len: card.lengthSlots, moved: false });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const delta = Math.round((e.clientY - drag.y0) / SLOT_H);
    if (drag.mode === 'move') {
      const start = Math.min(SLOTS_PER_DAY - drag.len0, Math.max(0, drag.start0 + delta));
      setDrag({ ...drag, start, moved: drag.moved || delta !== 0 });
    } else {
      const len = Math.min(SLOTS_PER_DAY - drag.start0, Math.max(1, drag.len0 + delta));
      setDrag({ ...drag, len, moved: drag.moved || delta !== 0 });
    }
    if (delta !== 0) setPop((cur) => (cur?.pinned ? cur : null));
  };
  const endDrag = (e: React.PointerEvent<HTMLElement>, card: Card) => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (!d.moved) {
      pinOpen(e.currentTarget.closest('.dc-card') as HTMLElement, { kind: 'card', id: card.id });
      return;
    }
    p.onUpdateCard(d.cardId, d.start, d.len);
  };

  // ----- 펼침 패널 내용 -----
  const popCard = pop?.kind === 'card' ? p.day.cards.find((c) => c.id === pop.id) : undefined;
  const popCardSpot = popCard && p.spotsById.get(popCard.spotId);
  const popLegIndex = pop?.kind === 'leg' ? pop.index : -1;
  const popLeg = popLegIndex >= 0 ? p.legs[popLegIndex] : null;

  const nudge = (dStart: number, dLen: number) => {
    if (!popCard) return;
    p.onUpdateCard(popCard.id, popCard.startSlot + dStart, popCard.lengthSlots + dLen);
  };

  return (
    <section className="day-col" ref={colRef}>
      <header className="dc-head">
        <button className="dc-nav" onClick={p.onPrevDay} disabled={p.dayIndex === 0} aria-label="이전 일차">
          ‹
        </button>
        <div className="dc-title">
          <strong>{p.day.label}</strong>
          {cards.length > 1 && <small>이동 {totalTravel}분</small>}
        </div>
        <button className="dc-nav" onClick={p.onNextDay} disabled={p.dayIndex >= p.dayCount - 1} aria-label="다음 일차">
          ›
        </button>
        <div className="dc-tools">
          <button onClick={p.onAddDay} aria-label="일차 추가" title="일차 추가">
            ＋
          </button>
          {p.dayCount > 1 && (
            <button
              onClick={() => {
                if (!p.day.cards.length || confirm(`${p.day.label}의 카드 ${p.day.cards.length}개도 함께 삭제됩니다.`)) p.onRemoveDay();
              }}
              aria-label="이 일차 삭제"
              title="이 일차 삭제"
            >
              ✕
            </button>
          )}
        </div>
      </header>

      <div className="dc-scroll" ref={scrollRef} onScroll={() => setPop(null)}>
        <div className="dc-grid" style={{ height: SLOTS_PER_DAY * SLOT_H }}>
          <div className="dc-hours">
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} style={{ top: h * 6 * SLOT_H }}>
                {String(h).padStart(2, '0')}
              </span>
            ))}
          </div>
          <div className="dc-track" data-day-track={p.day.id}>
            {Array.from({ length: 24 }, (_, h) => (
              <i key={h} className="dc-line" style={{ top: h * 6 * SLOT_H }} />
            ))}

            {/* 이동 블록: 앞 카드 끝에서 이동시간만큼, 같은 열에 */}
            {cards.slice(0, -1).map((c, i) => {
              const leg = p.legs[i];
              const end = c.startSlot + c.lengthSlots;
              const gapMin = (cards[i + 1].startSlot - end) * 10;
              const ready = leg && leg !== 'loading' ? leg : null;
              const minutes = ready?.minutes ?? 10;
              const short = ready != null && ready.minutes > gapMin;
              return (
                <div
                  key={`leg-${c.id}`}
                  className={`dc-leg ${short ? 'short' : ''} ${leg === 'loading' ? 'loading' : ''} ${ready?.estimated ? 'estimated' : ''}`}
                  style={{ top: end * SLOT_H, height: Math.max(18, (minutes / 10) * SLOT_H), ['--c' as string]: colorAt(i) }}
                  onPointerEnter={(e) => ready && hoverOpen(e, { kind: 'leg', index: i })}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && scheduleClose()}
                  onClick={(e) => ready && pinOpen(e.currentTarget, { kind: 'leg', index: i })}
                >
                  {leg === 'loading' ? '···' : ready ? `${legIcon(ready)} ${ready.minutes}분` : '–'}
                </div>
              );
            })}

            {cards.map((c, i) => {
              const spot = p.spotsById.get(c.spotId);
              const meta = spot ? CATEGORY_META[spot.category] : null;
              const dragging = drag?.cardId === c.id ? drag : null;
              const start = dragging ? dragging.start : c.startSlot;
              const len = dragging ? dragging.len : c.lengthSlots;
              const open = pop?.kind === 'card' && pop.id === c.id;
              return (
                <div
                  key={c.id}
                  className={`dc-card ${dragging ? 'dragging' : ''} ${open ? 'open' : ''} ${len <= 3 ? 'compact' : ''}`}
                  style={{ top: start * SLOT_H, height: len * SLOT_H, ['--c' as string]: colorAt(i) }}
                  onPointerDown={(e) => beginDrag(e, c, 'move')}
                  onPointerMove={moveDrag}
                  onPointerUp={(e) => endDrag(e, c)}
                  onPointerCancel={() => setDrag(null)}
                  onPointerEnter={(e) => hoverOpen(e, { kind: 'card', id: c.id })}
                  onPointerLeave={(e) => e.pointerType === 'mouse' && scheduleClose()}
                  onDoubleClick={() => spot && p.onHighlight(spot.contentid)}
                >
                  <span className="dc-num">{i + 1}</span>
                  <span className="dc-name">
                    {meta?.emoji} {spot?.title ?? '삭제된 장소'}
                  </span>
                  <span className="dc-time">
                    {slotToTime(start)} – {slotToTime(start + len)}
                  </span>
                  <span className="dc-resize" onPointerDown={(e) => beginDrag(e, c, 'resize')} />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 펼침 패널: 지도를 일부 가리며 오른쪽으로 */}
      {pop && (popCard || (popLeg && popLeg !== 'loading')) && (
        <div
          className={`pop ${pop.pinned ? 'pinned' : ''}`}
          style={{ top: pop.top, left: pop.left }}
          onPointerEnter={cancelClose}
          onPointerLeave={(e) => e.pointerType === 'mouse' && scheduleClose()}
        >
          <button className="pop-x" onClick={() => setPop(null)} aria-label="닫기">
            ✕
          </button>

          {popCard && (
            <>
              <div className="pop-head">
                {popCardSpot && (
                  <span className="pc-badge" style={{ ['--c' as string]: CATEGORY_META[popCardSpot.category].color }}>
                    {CATEGORY_META[popCardSpot.category].emoji} {CATEGORY_META[popCardSpot.category].label}
                  </span>
                )}
                <h3>{popCardSpot?.title ?? '삭제된 장소'}</h3>
                <p className="pop-time">
                  {slotToTime(popCard.startSlot)} – {slotToTime(popCard.startSlot + popCard.lengthSlots)} · {popCard.lengthSlots * 10}분
                </p>
              </div>
              <div className="pop-nudge">
                <span>시작</span>
                <button onClick={() => nudge(-1, 0)}>−10분</button>
                <button onClick={() => nudge(1, 0)}>+10분</button>
                <span>길이</span>
                <button onClick={() => nudge(0, -1)}>−10분</button>
                <button onClick={() => nudge(0, 1)}>+10분</button>
              </div>
              {popCardSpot && (
                <a className="pop-link" href={googleSearchUrl(popCardSpot)} target="_blank" rel="noreferrer">
                  🔗 {popCardSpot.title} 검색하기
                </a>
              )}
              <textarea
                className="pop-memo"
                placeholder="메모"
                value={popCard.memo ?? ''}
                onChange={(e) => p.onMemo(popCard.id, e.target.value)}
                rows={4}
              />
              <button
                className="pop-delete"
                onClick={() => {
                  p.onRemoveCard(popCard.id);
                  setPop(null);
                }}
              >
                일정에서 빼기
              </button>
            </>
          )}

          {popLeg && popLeg !== 'loading' && (
            <LegDetail
              leg={popLeg}
              from={p.spotsById.get(cards[popLegIndex]?.spotId ?? '')}
              to={p.spotsById.get(cards[popLegIndex + 1]?.spotId ?? '')}
              gapMin={cards[popLegIndex + 1] ? (cards[popLegIndex + 1].startSlot - (cards[popLegIndex].startSlot + cards[popLegIndex].lengthSlots)) * 10 : 0}
            />
          )}
        </div>
      )}
    </section>
  );
}

function LegDetail({ leg, from, to, gapMin }: { leg: LegResult; from?: Spot; to?: Spot; gapMin: number }) {
  const steps: string[] = [];
  if (leg.mode === 'transit') {
    leg.segments.forEach((s, i) => {
      const subway = s.type === 'SUBWAY';
      if (s.type === 'CONNECT') {
        steps.push(i === 0 ? `${ICON.CONNECT} 도보로 승차 정류장까지 이동` : `${ICON.CONNECT} 하차 후 도보로 ${to?.title ?? '목적지'}까지 이동`);
      } else if (s.type === 'WALK') {
        steps.push(`${ICON.WALK} 환승 도보${s.minutes ? ` ${s.minutes}분` : ''}${s.to ? ` (${s.to})` : ''}`);
      } else {
        const names = s.names.length > 3 ? `${s.names.slice(0, 3).join('·')} 외 ${s.names.length - 3}` : s.names.join('·');
        const meta = [s.stops ? `${s.stops}정거장` : '', s.minutes ? `${s.minutes}분` : ''].filter(Boolean).join(', ');
        steps.push(
          `${ICON[s.type]} ${names || (subway ? '지하철' : '버스')} · ${station(s.from, subway)} 승차 → ${station(s.to, subway)} 하차${meta ? ` (${meta})` : ''}`,
        );
      }
    });
  } else if (leg.mode === 'walk') {
    (leg.guidance ?? []).slice(0, 8).forEach((g) => steps.push(`${ICON.WALK} ${g}`));
    if ((leg.guidance?.length ?? 0) > 8) steps.push(`… 외 ${(leg.guidance?.length ?? 0) - 8}단계`);
  } else {
    steps.push(`직선거리 ${formatDistance(leg.distanceM)} 기준 추정치입니다${leg.note ? ` (${leg.note})` : ''}.`);
  }

  return (
    <>
      <div className="pop-head">
        <span className="pop-route">
          {from?.title ?? '출발'} → {to?.title ?? '도착'}
        </span>
        <h3>{leg.label}</h3>
        {leg.mode === 'transit' && <p className="pop-time">현재 시각 기준</p>}
        {leg.minutes > gapMin && (
          <p className="pop-warn">
            이동 {leg.minutes}분이 일정 간격 {Math.max(0, gapMin)}분보다 깁니다.
          </p>
        )}
      </div>
      <ol className="pop-steps">
        {steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      {leg.link && (
        <a className="pop-link" href={leg.link} target="_blank" rel="noreferrer">
          🗺️ 카카오맵에서 길찾기
        </a>
      )}
    </>
  );
}
