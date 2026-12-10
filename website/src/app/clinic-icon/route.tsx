import { ImageResponse } from 'next/og';
import { clinicName, initials } from '@/content/public-details';
import { getSite } from '@/content/site';

export const dynamic = 'force-static';

export function GET() {
  return new ImageResponse(
    <div style={{
      display: 'flex', width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center',
      borderRadius: 6, background: '#2563EB', color: '#FFFFFF', fontSize: 28, fontWeight: 700,
    }}>
      {initials(clinicName(getSite()))}
    </div>,
    { width: 64, height: 64 },
  );
}
