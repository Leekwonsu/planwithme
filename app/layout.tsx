import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '플랜윗미 MVP',
  description: '지도에서 구역을 그리고, 찜한 장소로 10분 단위 일정과 동선을 만드는 여행 계획 MVP',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
