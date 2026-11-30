'use client';
// 카카오맵 Web SDK 로더 (autoload=false → kakao.maps.load)

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    kakao: any;
  }
}

let loading: Promise<any> | null = null;

export function loadKakaoMaps(appKey: string | undefined): Promise<any> {
  if (typeof window === 'undefined') return Promise.reject(new Error('브라우저에서만 사용할 수 있습니다.'));
  if (!appKey) return Promise.reject(new Error('NEXT_PUBLIC_KAKAO_JS_KEY가 설정되지 않았습니다.'));
  if (window.kakao?.maps?.LatLng) return Promise.resolve(window.kakao);
  if (loading) return loading;

  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${appKey}&autoload=false`;
    script.async = true;
    script.onload = () => window.kakao.maps.load(() => resolve(window.kakao));
    script.onerror = () => {
      loading = null;
      reject(
        new Error(
          '카카오맵 SDK를 불러오지 못했습니다. JavaScript 키와 [JavaScript SDK 도메인] 등록(지금 주소)을 확인하세요.',
        ),
      );
    };
    document.head.appendChild(script);
  });
  return loading;
}
