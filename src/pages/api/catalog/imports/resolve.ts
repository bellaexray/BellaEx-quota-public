import type { APIRoute } from 'astro';
import { resolveImportCandidate } from '../../../../lib/catalog';
export const POST: APIRoute = async ({ request }) => {
  try { const body = await request.json(); const master = await resolveImportCandidate(String(body.batchId || ''), String(body.candidateId || ''), String(body.actor || '')); return new Response(JSON.stringify(master), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
