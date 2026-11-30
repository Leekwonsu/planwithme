// 플랜윗미 MVP 공용 타입 (설계 보고서 3·4절)

export type Category =
  | 'cafe'
  | 'food'
  | 'stay'
  | 'tour'
  | 'culture'
  | 'shopping'
  | 'leports'
  | 'etc';

export const CATEGORY_META: Record<Category, { label: string; color: string; emoji: string }> = {
  cafe: { label: '카페', color: '#8d5a3b', emoji: '☕' },
  food: { label: '음식점', color: '#e4572e', emoji: '🍽️' },
  stay: { label: '숙소', color: '#3d6ad6', emoji: '🛏️' },
  tour: { label: '관광지', color: '#2a9d5c', emoji: '📍' },
  culture: { label: '문화시설', color: '#8e44ad', emoji: '🏛️' },
  shopping: { label: '쇼핑', color: '#d4a017', emoji: '🛍️' },
  leports: { label: '레포츠', color: '#16a2b8', emoji: '🚴' },
  etc: { label: '기타', color: '#6c757d', emoji: '•' },
};

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Spot extends LatLng {
  contentid: string;
  title: string;
  category: Category;
  contenttypeid: string;
  image: string | null;
  thumb: string | null;
  copyright: string; // 공공누리 유형(Type1, Type3 …)
  dist: number; // 요청 중심으로부터 m
  addr: string;
}

export interface Zone extends LatLng {
  radiusM: number;
}

/** 일정 카드: 10분 슬롯 단위(0~143) */
export interface Card {
  id: string;
  spotId: string;
  startSlot: number;
  lengthSlots: number;
  memo?: string;
}

export interface Day {
  id: string;
  label: string;
  cards: Card[];
}

export interface Schedule {
  days: Day[];
  selectedDayId: string;
}

export interface SpotsResponse {
  n: number;
  available: number;
  spots: Spot[];
}

export type LegMode = 'walk' | 'transit' | 'estimate';

export interface Segment {
  type: 'WALK' | 'SUBWAY' | 'BUS' | 'CONNECT';
  names: string[];
  from?: string;
  to?: string;
  dashed: boolean;
  points: [number, number][]; // [lat, lng]
  minutes?: number;
  stops?: number; // 정거장 수(승차~하차 구간)
}

export interface LegResult {
  mode: LegMode;
  minutes: number;
  distanceM: number;
  fare?: string;
  transfers?: number;
  label: string;
  segments: Segment[];
  estimated: boolean;
  note?: string;
  guidance?: string[]; // 도보 안내 문구
  link?: string; // 카카오맵 길찾기 링크
}

export interface LegRequest {
  from: LatLng;
  to: LatLng;
}

export const SLOTS_PER_DAY = 144; // 10분 × 144 = 24시간
