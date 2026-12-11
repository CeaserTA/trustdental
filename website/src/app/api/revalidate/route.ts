import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { siteContentTag } from '@/content/public-api';

export async function POST(request: Request) {
  const secret = process.env.WEBSITE_REVALIDATION_SECRET;
  const header = request.headers.get('authorization') ?? '';
  const expected = Buffer.from('Bearer ' + secret);
  const actual = Buffer.from(header);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ message: 'Unauthorized' }, { status: 401 });
  }

  revalidateTag(siteContentTag, 'max');
  return Response.json({ revalidated: true });
}
