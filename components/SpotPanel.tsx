'use client';
// F3 스팟 목록, F4 찜 (설계 보고서 4.1, 4.5)
import { useEffect, useRef, useState } from 'react';
import { formatDistance } from '@/lib/geo';
import { CATEGORY_META, type Category, type Spot } from '@/lib/types';

interface Props {
  tab: 'zone' | 'saved';
  onTab: (t: 'zone' | 'saved') => void;
  zoneSpots: Spot[];
  zoneInfo: { n: number; available: number } | null;
  loading: boolean;
  error: string | null;
  saved: Spot[];
  savedIds: Set<string>;
  scheduledIds: Set<string>;
  highlightId: string | null;
  onHighlight: (id: string) => void;
  onToggleSave: (s: Spot) => void;
  onAddToDay: (s: Spot) => void;
  dayLabel: string;
}

function Thumb({ spot }: { spot: Spot }) {
  const [failed, setFailed] = useState(false);
  const meta = CATEGORY_META[spot.category];
  if (!spot.thumb || failed) {
    return (
      <div className="thumb thumb-empty" style={{ background: meta.color }}>
        {meta.emoji}
      </div>
    );
  }
  // 공공누리 Type3(변경 금지): 자르지 않고 원본 비율 유지
  // eslint-disable-next-line @next/next/no-img-element -- 외부 원본 이미지를 가공 없이 표시
  return <img className="thumb" src={spot.thumb} alt={spot.title} loading="lazy" onError={() => setFailed(true)} />;
}

export default function SpotPanel(p: Props) {
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const listRef = useRef<HTMLUListElement>(null);
  const source = p.tab === 'zone' ? p.zoneSpots : p.saved;
  const categories = [...new Set(source.map((s) => s.category))];
  const shown = filter === 'all' || !categories.includes(filter) ? source : source.filter((s) => s.category === filter);

  useEffect(() => {
    if (!p.highlightId) return;
    listRef.current?.querySelector(`[data-id="${p.highlightId}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [p.highlightId, p.tab]);

  return (
    <section className="panel">
      <div className="tabs">
        <button className={p.tab === 'zone' ? 'on' : ''} onClick={() => p.onTab('zone')}>
          구역 스팟 {p.zoneSpots.length ? `(${p.zoneSpots.length})` : ''}
        </button>
        <button className={p.tab === 'saved' ? 'on' : ''} onClick={() => p.onTab('saved')}>
          찜 ({p.saved.length})
        </button>
      </div>

      {p.tab === 'zone' && (
        <div className="panel-status">
          {p.loading && '구역 안 장소를 찾는 중…'}
          {p.error && <span className="err">{p.error}</span>}
          {!p.loading && !p.error && p.zoneInfo && (
            <>
              수록 장소 {p.zoneInfo.available}곳 중 상위 {p.zoneSpots.length}곳
              {p.zoneInfo.available < p.zoneInfo.n && <small> (목표 {p.zoneInfo.n}곳)</small>}
              <small className="rule">정렬: 가까운 순 · 사진 있는 곳 우대 · 분류별 최소 1곳</small>
            </>
          )}
          {!p.loading && !p.error && !p.zoneInfo && '지도에서 [구역 그리기]로 원을 그려 보세요.'}
        </div>
      )}
      {p.tab === 'saved' && p.saved.length === 0 && (
        <div className="panel-status">찜한 장소가 없습니다. 구역 스팟에서 ♡를 눌러 보세요.</div>
      )}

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

      <ul className="spot-list" ref={listRef}>
        {shown.map((s) => {
          const meta = CATEGORY_META[s.category];
          const isSaved = p.savedIds.has(s.contentid);
          const inSchedule = p.scheduledIds.has(s.contentid);
          return (
            <li
              key={s.contentid}
              data-id={s.contentid}
              className={`spot ${p.highlightId === s.contentid ? 'active' : ''}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('text/spot-id', s.contentid);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => p.onHighlight(s.contentid)}
            >
              <Thumb spot={s} />
              <div className="spot-body">
                <strong>{s.title}</strong>
                <span className="badge" style={{ background: meta.color }}>
                  {meta.emoji} {meta.label}
                </span>
                {p.tab === 'zone' && <span className="dist">{formatDistance(s.dist)}</span>}
                {inSchedule && <span className="in-day">일정에 있음</span>}
              </div>
              <div className="spot-actions">
                <button
                  className={`heart ${isSaved ? 'on' : ''}`}
                  title={inSchedule ? '일정에 쓰인 장소는 찜 해제할 수 없습니다' : isSaved ? '찜 해제' : '찜'}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.onToggleSave(s);
                  }}
                >
                  {isSaved ? '♥' : '♡'}
                </button>
                <button
                  className="add"
                  title={`${p.dayLabel}에 추가`}
                  onClick={(e) => {
                    e.stopPropagation();
                    p.onAddToDay(s);
                  }}
                >
                  ＋일정
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <p className="credit">장소 정보·사진: 한국관광공사(TourAPI) · 지도·경로: 카카오</p>
    </section>
  );
}
