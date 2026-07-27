import type { APIRoute } from 'astro';
import { commitProductImportBatch, previewProductImport } from '../../../lib/catalog';

export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData(); const file = form.get('file'); const commit = form.get('commit') === 'true'; const batchId = String(form.get('batchId') || '');
  if (commit && batchId) {
    try { return new Response(JSON.stringify(await commitProductImportBatch(batchId)), { headers: { 'content-type': 'application/json' } }); }
    catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
  }
  if (!(file instanceof File)) return new Response(JSON.stringify({ error: '请选择产品库 Excel 文件' }), { status: 400 });
  try {
    const buffer = await file.arrayBuffer();
    const batch = await previewProductImport(buffer, file.name);
    const result = commit ? await commitProductImportBatch(batch.id) : batch;
    return new Response(JSON.stringify({ ...result, batchId: batch.id, candidates: batch.candidates.map(candidate => candidate.equipment), candidateMeta: batch.candidates }), { headers: { 'content-type': 'application/json' } });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), { status: 400, headers: { 'content-type': 'application/json' } });
  }
};
