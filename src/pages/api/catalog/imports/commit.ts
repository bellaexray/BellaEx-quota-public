import type { APIRoute } from 'astro';
import { commitProductImportBatch } from '../../../../lib/catalog';
export const POST: APIRoute = async ({ request }) => {
  try { const body = await request.json(); return new Response(JSON.stringify(await commitProductImportBatch(String(body.batchId || ''), String(body.actor || ''), { createSolution: Boolean(body.createSolution), solutionName: String(body.solutionName || '') })), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
