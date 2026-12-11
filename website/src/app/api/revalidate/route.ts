import { timingSafeEqual } from 'node:crypto';
import { revalidatePath } from 'next/cache';

export async function POST(request: Request) {
  const secret = process.env.WEBSITE_REVALIDATION_SECRET;
  const header = request.headers.get('authorization') ?? '';
  const expected = Buffer.from('Bearer ' + secret);
  const actual = Buffer.from(header);
  if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return Response.json({ message: 'Unauthorized' }, { status: 401 });
  }

  revalidatePath('/', 'layout');
  return Response.json({ revalidated: true });
}
