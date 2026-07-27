import type { APIRoute } from 'astro';
import { cleanupStaleDrafts } from '../../../lib/quotes';

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json().catch(() => ({}));
  const days = Number(body?.days) > 0 ? Number(body.days) : 30;
  const removed = await cleanupStaleDrafts(days);
  return Response.json({ removed });
};
