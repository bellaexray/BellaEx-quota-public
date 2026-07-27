import type { APIRoute } from 'astro';
import { rejectCalibrationSuggestions } from '../../../../../lib/catalog-calibration';

export const POST: APIRoute = async ({ params, request }) => {
  try { const body = await request.json(); return new Response(JSON.stringify(await rejectCalibrationSuggestions(String(params.id), String(body.itemId))), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
