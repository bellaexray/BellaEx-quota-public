import type { APIRoute } from 'astro';
import { completeEquipmentDraft, type AiProfileId } from '../../../lib/catalog-ai';

export const POST: APIRoute = async ({ request }) => {
  try {
    const body = await request.json();
    const draft = await completeEquipmentDraft(body.equipment || {}, String(body.rawText || ''), body.profileId as AiProfileId || 'omlx-122b');
    return new Response(JSON.stringify(draft), { headers: { 'content-type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
};
