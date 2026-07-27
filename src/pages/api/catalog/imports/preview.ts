import type { APIRoute } from 'astro';
import { previewProductImport } from '../../../../lib/catalog';
export const POST: APIRoute = async ({ request }) => {
  const form = await request.formData(); const file = form.get('file');
  if (!(file instanceof File)) return new Response(JSON.stringify({ error: '请选择产品库 Excel 文件' }), { status: 400 });
  try { const batch = await previewProductImport(await file.arrayBuffer(), file.name); return new Response(JSON.stringify({ ...batch, candidates: batch.candidates.map(candidate => candidate.equipment), candidateMeta: batch.candidates }), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
