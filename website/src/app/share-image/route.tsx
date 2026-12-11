import { ImageResponse } from 'next/og';
import { clinicName, initials } from '@/content/public-details';
import { getSite } from '@/content/site.server';

export const dynamic = 'force-static';
export const revalidate = 300;

export async function GET() {
  const site = await getSite();
  const name = clinicName(site);

  return new ImageResponse(
    <div style={{
      display: 'flex', width: '100%', height: '100%', flexDirection: 'column', justifyContent: 'center',
      padding: 72, border: '1px solid #E2E8F0', background: '#F8FAFC', color: '#0F172A',
    }}>
      <div style={{
        display: 'flex', width: 88, height: 88, alignItems: 'center', justifyContent: 'center',
        borderRadius: 6, background: '#2563EB', color: '#FFFFFF', fontSize: 38,
      }}>{initials(name)}</div>
      <div style={{ marginTop: 32, fontSize: 80, fontWeight: 700 }}>{name}</div>
      {site.clinic.tagline?.trim() && (
        <div style={{ marginTop: 12, fontSize: 36, color: '#475569' }}>{site.clinic.tagline}</div>
      )}
    </div>,
    { width: 1200, height: 630 },
  );
}
