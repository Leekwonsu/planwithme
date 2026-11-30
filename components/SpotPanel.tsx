'use client';
// 오른쪽 장소 패널: 구역 안 상위 n개, 분류 필터, 찜, 일정표로 끌어 놓기
import { useEffect, useRef, useState } from 'react';
import { formatDistance } from '@/lib/geo';
import { CATEGORY_META, type Category, type Spot } from '@/lib/types';

interface Props {
  spots: Spot[];
  loading: boolean;
  error: string | null;
  savedIds: Set<string>;
  scheduledIds: Set<string>;
  highlightId: string | null;
  onHighlight: (id: string) => void;
  onToggleSave: (s: Spot) => void;
  onBeginDrag: (s: Spot, x: number, y: number) => void;
}

function Thumb({ spot }: { spot: Spot }) {
  const [failed, setFailed] = useState(false);
  const meta = CATEGORY_META[spot.category];
  if (!spot.thumb || failed) {
    return (
      <div className="pc-thumb pc-thumb-empty" style={{ ['--c' as string]: meta.color }}>
        {meta.emoji}
      </div>
    );
  }
  // 공공누리 Type3(변경 금지): 자르지 않고 원본 비율 유지
  // eslint-disable-next-line @next/next/no-img-element -- 외부 원본 이미지를 가공 없이 표시
  return <img className="pc-thumb" src={spot.thumb} alt={spot.title} loading="lazy" draggable={false} onError={() => setFailed(true)} />;
}

const DRAG_START_PX = 6;

export default function SpotPanel(p: Props) {
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const listRef = useRef<HTMLUListElement>(null);
  const press = useRef<{ spot: Spot; x: number; y: number; id: number; el: HTMLElement } | null>(null);

  const categories = [...new Set(p.spots.map((s) => s.category))];
  const shown = filter === 'all' || !categories.includes(filter) ? p.spots : p.spots.filter((s) => s.category === filter);

  useEffect(() => {
    if (!p.highlightId) return;
    listRef.current?.querySelector(`[data-id="${p.highlightId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [p.highlightId]);

  // 마우스는 카드 어디서나, 터치는 손잡이(⠿)에서 끌기 시작
  const onDown = (e: React.PointerEvent<HTMLElement>, spot: Spot) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('.pc-heart')) return;
    press.current = { spot, x: e.clientX, y: e.clientY, id: e.pointerId, el: e.currentTarget };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<HTMLElement>) => {
    const pr = press.current;
    if (!pr || pr.id !== e.pointerId) return;
    if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) < DRAG_START_PX) return;
    press.current = null;
    if (pr.el.hasPointerCapture(e.pointerId)) pr.el.releasePointerCapture(e.pointerId);
    p.onBeginDrag(pr.spot, e.clientX, e.clientY);
  };
  const onUp = () => {
    press.current = null;
  };

  return (
    <section className="places">
      <header className="places-head">
        <h2>장소</h2>
        {p.loading && <span className="spinner" aria-label="불러오는 중" />}
      </header>
      {p.error && <p className="places-error">{p.error}</p>}

      {categories.length > 1 && (
        <div className="chips">
          <button className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            전체
          </button>
          {categories.map((c) => (
            <button
              key={c}
              className={filter === c ? 'on' : ''}
              style={{ ['--chip' as string]: CATEGORY_META[c].color }}
              onClick={() => setFilter(c)}
            >
              {CATEGORY_META[c].emoji} {CATEGORY_META[c].label}
            </button>
          ))}
        </div>
      )}

      <ul className="place-list" ref={listRef}>
        {shown.map((s) => {
          const meta = CATEGORY_META[s.category];
          const isSaved = p.savedIds.has(s.contentid);
          const inSchedule = p.scheduledIds.has(s.contentid);
          return (
            <li
              key={s.contentid}
              data-id={s.contentid}
              className={`pc ${p.highlightId === s.contentid ? 'active' : ''}`}
              onPointerDown={(e) => e.pointerType === 'mouse' && onDown(e, s)}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={() => (press.current = null)}
              onClick={() => p.onHighlight(s.contentid)}
            >
              <span
                className="pc-grip"
                aria-hidden="true"
                onPointerDown={(e) => {
                  if (e.pointerType === 'mouse') return;
                  e.stopPropagation();
                  onDown(e, s);
                }}
              >
                ⠿
              </span>
              <Thumb spot={s} />
              <div className="pc-body">
                <strong>{s.title}</strong>
                <div className="pc-meta">
                  <span className="pc-badge" style={{ ['--c' as string]: meta.color }}>
                    {meta.emoji} {meta.label}
                  </span>
                  <span className="pc-dist">{formatDistance(s.dist)}</span>
                  {inSchedule && <span className="pc-in">일정</span>}
                </div>
              </div>
              <button
                className={`pc-heart ${isSaved ? 'on' : ''}`}
                aria-label={isSaved ? '찜 해제' : '찜'}
                title={inSchedule && isSaved ? '일정에 쓰인 장소는 찜 해제할 수 없습니다' : isSaved ? '찜 해제' : '찜'}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onToggleSave(s);
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.1C13.8 6.2 15.3 5 17.4 5 21 5 23.1 8.6 21.6 11.8 19.5 16.4 12 21 12 21z" />
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
