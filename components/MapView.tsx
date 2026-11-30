'use client';
// F1 지도, F2 구역 그리기, F3 마커, F5 경로선 (설계 보고서 4절)
import { useEffect, useRef, useState } from 'react';
import { clamp, distanceM, formatDistance } from '@/lib/geo';
import { loadKakaoMaps } from '@/lib/kakao';
import { CATEGORY_META, type LatLng, type Segment, type Spot, type Zone } from '@/lib/types';

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface RouteLine {
  color: string;
  segments: Segment[];
}

interface Props {
  center: LatLng;
  zone: Zone | null;
  drawMode: boolean;
  onToggleDraw: () => void;
  onZoneDrawn: (z: Zone) => void;
  spots: Spot[];
  savedIds: Set<string>;
  dayOrder: Map<string, { index: number; color: string }>;
  highlightId: string | null;
  onSpotClick: (id: string) => void;
  routes: RouteLine[];
}

const MIN_R = 50;
const MAX_R = 20000;

export default function MapView(props: Props) {
  const { center, zone, drawMode, onToggleDraw, onZoneDrawn, spots, savedIds, dayOrder, highlightId, onSpotClick, routes } = props;
  const boxRef = useRef<HTMLDivElement>(null);
  const kakaoRef = useRef<any>(null);
  const mapRef = useRef<any>(null);
  const circleRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const linesRef = useRef<any[]>([]);
  const drawRef = useRef<{ center: LatLng; radius: number } | null>(null);
  const clickRef = useRef(onSpotClick);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drawLabel, setDrawLabel] = useState<string | null>(null);

  useEffect(() => {
    clickRef.current = onSpotClick;
  }, [onSpotClick]);

  // 지도 생성 (1회)
  useEffect(() => {
    let disposed = false;
    let observer: ResizeObserver | null = null;
    loadKakaoMaps(process.env.NEXT_PUBLIC_KAKAO_JS_KEY)
      .then((kakao) => {
        if (disposed || !boxRef.current) return;
        kakaoRef.current = kakao;
        mapRef.current = new kakao.maps.Map(boxRef.current, {
          center: new kakao.maps.LatLng(center.lat, center.lng),
          level: 5,
        });
        mapRef.current.addControl(new kakao.maps.ZoomControl(), kakao.maps.ControlPosition.RIGHT);
        observer = new ResizeObserver(() => mapRef.current?.relayout());
        observer.observe(boxRef.current);
        setReady(true);
      })
      .catch((e: Error) => setError(e.message));
    return () => {
      disposed = true;
      observer?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 최초 중심만 사용
  }, []);

  // 구역 원 표시
  const fitZone = (z: Zone) => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!kakao || !map) return;
    const dLat = z.radiusM / 111320;
    const dLng = z.radiusM / (111320 * Math.cos((z.lat * Math.PI) / 180));
    const bounds = new kakao.maps.LatLngBounds(
      new kakao.maps.LatLng(z.lat - dLat, z.lng - dLng),
      new kakao.maps.LatLng(z.lat + dLat, z.lng + dLng),
    );
    map.setBounds(bounds);
  };

  const showCircle = (c: LatLng, r: number) => {
    const kakao = kakaoRef.current;
    if (!kakao || !mapRef.current) return;
    const pos = new kakao.maps.LatLng(c.lat, c.lng);
    if (!circleRef.current) {
      circleRef.current = new kakao.maps.Circle({
        center: pos,
        radius: r,
        strokeWeight: 2,
        strokeColor: '#3d6ad6',
        strokeOpacity: 0.9,
        fillColor: '#3d6ad6',
        fillOpacity: 0.08,
      });
      circleRef.current.setMap(mapRef.current);
    } else {
      circleRef.current.setPosition(pos);
      circleRef.current.setRadius(r);
    }
  };

  const fittedOnce = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (zone) {
      showCircle(zone, zone.radiusM);
      if (!fittedOnce.current) fitZone(zone); // 새로고침 후 저장된 구역으로 이동
      fittedOnce.current = true;
    } else if (circleRef.current) {
      circleRef.current.setMap(null);
      circleRef.current = null;
    }
  }, [ready, zone]);

  // 그리기 모드: 지도 이동을 끄고 오버레이로 포인터를 받는다
  useEffect(() => {
    if (!ready) return;
    mapRef.current.setDraggable(!drawMode);
    mapRef.current.setZoomable(!drawMode);
  }, [ready, drawMode]);

  const pointToLatLng = (e: React.PointerEvent<HTMLDivElement>): LatLng | null => {
    const kakao = kakaoRef.current;
    const map = mapRef.current;
    if (!kakao || !map) return null;
    const rect = e.currentTarget.getBoundingClientRect();
    const ll = map.getProjection().coordsFromContainerPoint(new kakao.maps.Point(e.clientX - rect.left, e.clientY - rect.top));
    return { lat: ll.getLat(), lng: ll.getLng() };
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const c = pointToLatLng(e);
    if (!c) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawRef.current = { center: c, radius: MIN_R };
    showCircle(c, MIN_R);
    setDrawLabel(formatDistance(MIN_R));
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!drawRef.current) return;
    const p = pointToLatLng(e);
    if (!p) return;
    const r = clamp(distanceM(drawRef.current.center, p), MIN_R, MAX_R);
    drawRef.current.radius = r;
    showCircle(drawRef.current.center, r);
    setDrawLabel(formatDistance(r));
  };
  const onUp = () => {
    const d = drawRef.current;
    drawRef.current = null;
    setDrawLabel(null);
    if (!d) return;
    const z: Zone = { lat: d.center.lat, lng: d.center.lng, radiusM: Math.round(d.radius) };
    fitZone(z);
    onZoneDrawn(z);
  };

  // 마커
  useEffect(() => {
    const kakao = kakaoRef.current;
    if (!ready || !kakao) return;
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    for (const s of spots) {
      const meta = CATEGORY_META[s.category];
      const order = dayOrder.get(s.contentid);
      const el = document.createElement('button');
      el.type = 'button';
      const isSaved = savedIds.has(s.contentid);
      const isActive = highlightId === s.contentid;
      el.className = ['pin', isSaved ? 'pin-saved' : '', order ? 'pin-scheduled' : '', isActive ? 'pin-active' : ''].join(' ');
      el.style.setProperty('--pin', order ? order.color : meta.color);
      el.title = `${s.title} · ${meta.label}`;
      const face = document.createElement('span');
      face.className = 'pin-face';
      face.textContent = order ? String(order.index) : meta.emoji;
      el.appendChild(face);
      if (isSaved) {
        const heart = document.createElement('i');
        heart.className = 'pin-heart';
        heart.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.2C.9 8.6 3 5 6.6 5c2.1 0 3.6 1.2 5.4 3.1C13.8 6.2 15.3 5 17.4 5 21 5 23.1 8.6 21.6 11.8 19.5 16.4 12 21 12 21z"/></svg>';
        el.appendChild(heart);
      }
      if (isActive) {
        const label = document.createElement('em');
        label.textContent = s.title;
        el.appendChild(label);
      }
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        clickRef.current(s.contentid);
      });
      const overlay = new kakao.maps.CustomOverlay({
        position: new kakao.maps.LatLng(s.lat, s.lng),
        content: el,
        yAnchor: 1,
        zIndex: highlightId === s.contentid ? 6 : order ? 4 : savedIds.has(s.contentid) ? 3 : 2,
        clickable: true,
      });
      overlay.setMap(mapRef.current);
      markersRef.current.push(overlay);
    }
  }, [ready, spots, savedIds, dayOrder, highlightId]);

  // 하이라이트된 스팟으로 이동
  useEffect(() => {
    const kakao = kakaoRef.current;
    if (!ready || !kakao || !highlightId) return;
    const s = spots.find((x) => x.contentid === highlightId);
    if (s) mapRef.current.panTo(new kakao.maps.LatLng(s.lat, s.lng));
  }, [ready, highlightId, spots]);

  // 경로선
  useEffect(() => {
    const kakao = kakaoRef.current;
    if (!ready || !kakao) return;
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    for (const r of routes) {
      for (const seg of r.segments) {
        if (seg.points.length < 2) continue;
        const line = new kakao.maps.Polyline({
          path: seg.points.map(([lat, lng]) => new kakao.maps.LatLng(lat, lng)),
          strokeWeight: seg.dashed ? 4 : 6,
          strokeColor: r.color,
          strokeOpacity: seg.dashed ? 0.75 : 0.9,
          strokeStyle: seg.dashed ? 'shortdash' : 'solid',
        });
        line.setMap(mapRef.current);
        linesRef.current.push(line);
      }
    }
  }, [ready, routes]);

  return (
    <div className="map-wrap">
      <div ref={boxRef} className="map" />
      {drawMode && (
        <div
          className="draw-layer"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
        >
          {drawLabel && <div className="draw-radius">{drawLabel}</div>}
        </div>
      )}
      <button
        type="button"
        className={`draw-fab ${drawMode ? 'on' : ''}`}
        onClick={onToggleDraw}
        title={drawMode ? '구역 그리기 취소' : '구역 그리기'}
        aria-label={drawMode ? '구역 그리기 취소' : '구역 그리기'}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray={drawMode ? '0' : '3 2.4'} />
          <circle cx="12" cy="12" r="1.8" fill="currentColor" />
        </svg>
      </button>
      {error && <div className="map-error">{error}</div>}
      {!ready && !error && <div className="map-loading" />}
    </div>
  );
}
