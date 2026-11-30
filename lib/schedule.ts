// 일정표 순수 로직: 10분 슬롯, 겹침 금지(OQ-07)
import { SLOTS_PER_DAY, type Card, type Day, type Schedule } from './types';

export const DEFAULT_LENGTH = 6; // 60분
export const DEFAULT_START = 54; // 09:00

export const newId = () => Math.random().toString(36).slice(2, 10);

export function initialSchedule(): Schedule {
  // 첫 렌더(사전 렌더 포함)에서 결정적이어야 하므로 고정 id 사용
  const id = 'day-1';
  return { days: [{ id, label: '1일차', cards: [] }], selectedDayId: id };
}

export function sortedCards(day: Day): Card[] {
  return [...day.cards].sort((a, b) => a.startSlot - b.startSlot);
}

/** 범위가 하루 안이고 다른 카드와 겹치지 않는지 */
export function canPlace(day: Day, start: number, length: number, ignoreId?: string): boolean {
  if (start < 0 || length < 1 || start + length > SLOTS_PER_DAY) return false;
  return day.cards.every(
    (c) => c.id === ignoreId || start + length <= c.startSlot || c.startSlot + c.lengthSlots <= start,
  );
}

/** 원하는 시작 슬롯(없으면 마지막 카드 뒤, 빈 날이면 09:00)부터 앞으로 빈자리 탐색 */
export function findFreeSlot(day: Day, length: number, preferred?: number): number | null {
  const cards = sortedCards(day);
  const start =
    preferred ?? (cards.length ? cards[cards.length - 1].startSlot + cards[cards.length - 1].lengthSlots : DEFAULT_START);
  for (let s = Math.max(0, start); s + length <= SLOTS_PER_DAY; s++) {
    if (canPlace(day, s, length)) return s;
  }
  for (let s = 0; s < start && s + length <= SLOTS_PER_DAY; s++) {
    if (canPlace(day, s, length)) return s;
  }
  return null;
}

export function usedSpotIds(schedule: Schedule): Set<string> {
  return new Set(schedule.days.flatMap((d) => d.cards.map((c) => c.spotId)));
}
