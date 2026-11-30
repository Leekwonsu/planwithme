'use client';
import { useEffect, useRef, useState } from 'react';

/** localStorage에 저장되는 상태. 첫 렌더(서버와 동일) 이후에 저장값을 불러온다. */
export function useStored<T>(key: string, initial: T): [T, (v: T | ((prev: T) => T)) => void, boolean] {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(key);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 하이드레이션 후 1회 복원
      if (raw) setValue(JSON.parse(raw) as T);
    } catch {
      /* 저장소 사용 불가 시 기본값 유지 */
    }
    loaded.current = true;
    setReady(true);
  }, [key]);

  useEffect(() => {
    if (!loaded.current) return;
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 무시 */
    }
  }, [key, value]);

  return [value, setValue, ready];
}
