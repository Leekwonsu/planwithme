'use client';
// 일정표: 하루 1행, 10분 슬롯, 드래그로 이동·길이 조정, 구간 이동시간 (설계 보고서 4.3)
import { useEffect, useRef, useState } from 'react';
import { slotToTime } from '@/lib/geo';
import { sortedCards } from '@/lib/schedule';
import { CATEGORY_META, SLOTS_PER_DAY, type Card, type LegResult, type Schedule, type Spot } from '@/lib/types';

export const SLOT_W = 14; // px per 10분
const HEADER_W = 128;

export const PALETTE = ['#e4572e', '#3d6ad6', '#2a9d5c', '#8e44ad', '#d4a017', '#16a2b8', '#c2185b', '#5d4037', '#455a64', '#7cb342'];
export const colorAt = (i: number) => PALETTE[i % PALETTE.length];

export type LegState = LegResult | 'loading' | null;

interface Props {
  schedule: Schedule;
  spotsById: Map<string, Spot>;
  legs: LegState[]; // 선택한 날의 정렬된 인접 쌍
  onSelectDay: (id: string) => void;
  onAddDay: () => void;
  onRemoveDay: (id: string) => void;
  onUpdateCard: (dayId: string, cardId: string, start: number, length: number) => boolean;
  onRemoveCard: (dayId: string, cardId: string) => void;
  onDropSpot: (dayId: string, spotId: string, slot: number) => void;
  onHighlight: (spotId: string) => void;
}

interface DragState {
  dayId: string;
  cardId: string;
  mode: 'move' | 'resize';
  x0: number;
  start0: number;
  len0: number;
  start: number;
  len: number;
  moved: boolean;
}

export default function ScheduleBoard(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [active, setActive] = useState<{ dayId: string; cardId: string } | null>(null);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollLeft = 8 * 6 * SLOT_W - 8; // 08:00부터 보이게
  }, []);

  const selected = p.schedule.days.find((d) => d.id === p.schedule.selectedDayId) ?? p.schedule.days[0];
  const selCards = selected ? sortedCards(selected) : [];
  const totalTravel = p.legs.reduce((sum, l) => sum + (l && l !== 'loading' ? l.minutes : 0), 0);

  const beginDrag = (e: React.PointerEvent, dayId: string, card: Card, mode: DragState['mode']) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDrag({
      dayId,
      cardId: card.id,
      mode,
      x0: e.clientX,
      start0: card.startSlot,
      len0: card.lengthSlots,
      start: card.startSlot,
      len: card.lengthSlots,
      moved: false,
    });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (!drag) return;
    const delta = Math.round((e.clientX - drag.x0) / SLOT_W);
    if (drag.mode === 'move') {
      const start = Math.min(SLOTS_PER_DAY - drag.len0, Math.max(0, drag.start0 + delta));
      setDrag({ ...drag, start, moved: drag.moved || delta !== 0 });
    } else {
      const len = Math.min(SLOTS_PER_DAY - drag.start0, Math.max(1, drag.len0 + delta));
      setDrag({ ...drag, len, moved: drag.moved || delta !== 0 });
    }
  };
  const endDrag = () => {
    if (!drag) return;
    const d = drag;
    setDrag(null);
    if (!d.moved) {
      setActive({ dayId: d.dayId, cardId: d.cardId });
      return;
    }
    p.onUpdateCard(d.dayId, d.cardId, d.start, d.len);
  };

  const activeDay = active && p.schedule.days.find((d) => d.id === active.dayId);
  const activeCard = activeDay?.cards.find((c) => c.id === active?.cardId);
  const activeSpot = activeCard && p.spotsById.get(activeCard.spotId);
  const nudge = (dStart: number, dLen: number) => {
    if (!activeDay || !activeCard) return;
    p.onUpdateCard(activeDay.id, activeCard.id, activeCard.startSlot + dStart, activeCard.lengthSlots + dLen);
  };

  return (
    <section className="schedule">
      <div className="schedule-head">
        <h2>일정표</h2>
        <span className="hint">스팟을 끌어 놓거나 ＋일정 · 카드 끌기 = 시간 이동 · 오른쪽 끝 끌기 = 길이 · 10분 단위</span>
        <button onClick={p.onAddDay}>＋ 날짜 추가</button>
      </div>

      <div className="timeline" ref={scrollRef}>
        <div className="tl-inner" style={{ width: HEADER_W + SLOTS_PER_DAY * SLOT_W }}>
          <div className="tl-ruler">
            <div className="tl-corner" style={{ width: HEADER_W }} />
            <div className="tl-hours" style={{ width: SLOTS_PER_DAY * SLOT_W }}>
              {Array.from({ length: 24 }, (_, h) => (
                <span key={h} style={{ left: h * 6 * SLOT_W }}>
                  {String(h).padStart(2, '0')}
                </span>
              ))}
            </div>
          </div>

          {p.schedule.days.map((day) => {
            const isSel = day.id === selected?.id;
            const cards = sortedCards(day);
            return (
              <div key={day.id} className={`tl-row ${isSel ? 'sel' : ''}`}>
                <div className="tl-label" style={{ width: HEADER_W }} onClick={() => p.onSelectDay(day.id)}>
                  <strong>{day.label}</strong>
                  {isSel ? (
                    <small>{cards.length > 1 ? `이동 ${totalTravel}분` : '동선 표시 중'}</small>
                  ) : (
                    <small>눌러서 동선 보기</small>
                  )}
                  {p.schedule.days.length > 1 && (
                    <button
                      className="x"
                      title="날짜 삭제"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!day.cards.length || confirm(`${day.label}의 카드 ${day.cards.length}개도 함께 삭제됩니다.`))
                          p.onRemoveDay(day.id);
                      }}
                    >
                      ✕
                    </button>
                  )}
                </div>
                <div
                  className="tl-track"
                  style={{ width: SLOTS_PER_DAY * SLOT_W }}
                  onClick={() => p.onSelectDay(day.id)}
                  onDragOver={(e) => {
                    if (e.dataTransfer.types.includes('text/spot-id')) e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData('text/spot-id');
                    if (!id) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    p.onDropSpot(day.id, id, Math.floor((e.clientX - rect.left) / SLOT_W));
                  }}
                >
                  {Array.from({ length: 24 }, (_, h) => (
                    <i key={h} className="hour-line" style={{ left: h * 6 * SLOT_W }} />
                  ))}

                  {cards.map((c, i) => {
                    const spot = p.spotsById.get(c.spotId);
                    const dragging = drag?.cardId === c.id ? drag : null;
                    const start = dragging ? dragging.start : c.startSlot;
                    const len = dragging ? dragging.len : c.lengthSlots;
                    const color = colorAt(i);
                    const isActive = active?.cardId === c.id;
                    return (
                      <div
                        key={c.id}
                        className={`tl-card ${dragging ? 'dragging' : ''} ${isActive ? 'active' : ''}`}
                        style={{ left: start * SLOT_W, width: len * SLOT_W, ['--c' as string]: color }}
                        title={`${spot?.title ?? '삭제된 장소'} ${slotToTime(start)}~${slotToTime(start + len)}`}
                        onPointerDown={(e) => beginDrag(e, day.id, c, 'move')}
                        onPointerMove={moveDrag}
                        onPointerUp={endDrag}
                        onPointerCancel={() => setDrag(null)}
                        onDoubleClick={() => spot && p.onHighlight(spot.contentid)}
                      >
                        <b>{i + 1}</b>
                        <span className="tl-title">
                          {spot ? `${CATEGORY_META[spot.category].emoji} ${spot.title}` : '삭제된 장소'}
                        </span>
                        <span className="tl-time">
                          {slotToTime(start)}–{slotToTime(start + len)}
                        </span>
                        {/* 이동·종료 이벤트는 카드의 핸들러로 전달(버블링)된다 */}
                        <span className="tl-resize" onPointerDown={(e) => beginDrag(e, day.id, c, 'resize')} />
                      </div>
                    );
                  })}

                  {isSel &&
                    cards.slice(0, -1).map((c, i) => {
                      const leg = p.legs[i];
                      const next = cards[i + 1];
                      const end = c.startSlot + c.lengthSlots;
                      const gapMin = (next.startSlot - end) * 10;
                      const travel = leg && leg !== 'loading' ? leg.minutes : null;
                      const short = travel != null && travel > gapMin;
                      const width = Math.max(26, ((travel ?? 10) / 10) * SLOT_W);
                      return (
                        <div
                          key={`leg-${c.id}`}
                          className={`tl-leg ${short ? 'short' : ''} ${leg === 'loading' ? 'loading' : ''}`}
                          style={{ left: end * SLOT_W, width }}
                          title={leg && leg !== 'loading' ? leg.label : '경로 계산 중'}
                        >
                          {leg === 'loading' ? '…' : leg ? `${leg.label.split(' ')[0]} ${leg.minutes}분` : '–'}
                        </div>
                      );
                    })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {activeCard && activeDay && (
        <div className="edit-bar">
          <strong>{activeSpot?.title ?? '삭제된 장소'}</strong>
          <span>
            {activeDay.label} {slotToTime(activeCard.startSlot)}–{slotToTime(activeCard.startSlot + activeCard.lengthSlots)} (
            {activeCard.lengthSlots * 10}분)
          </span>
          <div className="nudges">
            시작 <button onClick={() => nudge(-1, 0)}>−10분</button>
            <button onClick={() => nudge(1, 0)}>+10분</button>
            길이 <button onClick={() => nudge(0, -1)}>−10분</button>
            <button onClick={() => nudge(0, 1)}>+10분</button>
            <button
              className="danger"
              onClick={() => {
                p.onRemoveCard(activeDay.id, activeCard.id);
                setActive(null);
              }}
            >
              카드 삭제
            </button>
            <button onClick={() => setActive(null)}>닫기</button>
          </div>
        </div>
      )}

      {selected && selCards.length > 1 && (
        <ol className="leg-list">
          {selCards.slice(0, -1).map((c, i) => {
            const a = p.spotsById.get(c.spotId);
            const b = p.spotsById.get(selCards[i + 1].spotId);
            const leg = p.legs[i];
            const gapMin = (selCards[i + 1].startSlot - (c.startSlot + c.lengthSlots)) * 10;
            const short = leg && leg !== 'loading' && leg.minutes > gapMin;
            return (
              <li key={c.id} style={{ ['--c' as string]: colorAt(i) }}>
                <span className="pair">
                  {i + 1} {a?.title} → {i + 2} {b?.title}
                </span>
                <span className="leg-label">
                  {leg === 'loading' ? '경로 계산 중…' : leg ? leg.label : '경로 정보 없음'}
                  {leg && leg !== 'loading' && leg.mode === 'transit' && <small> (현재 시각 기준)</small>}
                </span>
                {short && <span className="warn">⚠ 이동 {(leg as LegResult).minutes}분 &gt; 간격 {Math.max(0, gapMin)}분</span>}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
