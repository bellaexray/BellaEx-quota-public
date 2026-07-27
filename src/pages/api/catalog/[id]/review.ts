import type { APIRoute } from 'astro';
import { acceptAiDraftFields, mergeMasterCandidate, reviewMaster, reviewMasterLanguage } from '../../../../lib/catalog';

export const POST: APIRoute = async ({ params, request }) => {
  const body = await request.json(); const id = params.id;
  if (!id) return new Response(JSON.stringify({ error: 'Missing equipment id' }), { status: 400 });
  try {
    const equipment = body.action === 'merge'
      ? await mergeMasterCandidate(id, String(body.targetId || ''), String(body.reviewedBy || ''))
      : body.action === 'accept-ai-fields'
        ? await acceptAiDraftFields(id, Array.isArray(body.languages) ? body.languages.filter((language: unknown) => language === 'zh' || language === 'en') : [], Array.isArray(body.fields) ? body.fields.map(String) : [], String(body.reviewedBy || ''))
      : body.action === 'review-language'
        ? await reviewMasterLanguage(id, body.language === 'zh' ? 'zh' : 'en', String(body.reviewedBy || ''))
      : await reviewMaster(id, body.action, String(body.reviewedBy || ''));
    return new Response(JSON.stringify(equipment), { headers: { 'content-type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
};
