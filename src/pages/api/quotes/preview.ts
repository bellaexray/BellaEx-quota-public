import type { APIRoute } from 'astro';
import { createPreview } from '../../../lib/previews';

export const POST: APIRoute = async ({ request }) => {
  try {
    const { id, expiresAt } = createPreview(await request.json());
    return new Response(JSON.stringify({ previewId: id, expiresAt: new Date(expiresAt).toISOString(), url: `/preview/${id}` }), { status: 201, headers: { 'content-type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
};
