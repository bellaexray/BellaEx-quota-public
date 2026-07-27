import type { APIRoute } from 'astro';
import { deleteTermRule, listTermRules, saveTermRule } from '../../../../lib/catalog-calibration';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
export const GET: APIRoute = async () => json(await listTermRules());
export const POST: APIRoute = async ({ request }) => {
  try { const body = await request.json(); body.aliases = String(body.aliases || '').split(/[，,]/).map((value: string) => value.trim()).filter(Boolean); return json(await saveTermRule(body), 201); }
  catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 400); }
};
export const DELETE: APIRoute = async ({ request }) => {
  const id = new URL(request.url).searchParams.get('id'); if (!id) return json({ error: 'Missing id' }, 400); await deleteTermRule(id); return new Response(null, { status: 204 });
};
