import type { APIRoute } from 'astro';
import { parseProjectWorkbook } from '../../../lib/catalog';
export const POST: APIRoute = async ({ request }) => {
  const file = (await request.formData()).get('file');
  if (!(file instanceof File)) return new Response(JSON.stringify({ error: '请选择 Excel 文件' }), { status: 400 });
  try { return new Response(JSON.stringify(parseProjectWorkbook(await file.arrayBuffer(), file.name)), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
