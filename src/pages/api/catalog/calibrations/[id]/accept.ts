import type { APIRoute } from 'astro';
import { applyCalibrationSuggestions } from '../../../../../lib/catalog-calibration';

export const POST: APIRoute = async ({ params, request }) => {
  try { const body = await request.json(); return new Response(JSON.stringify(await applyCalibrationSuggestions(String(params.id), String(body.itemId), body.suggestionIds || [], body.overrides || {})), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 409, headers: { 'content-type': 'application/json' } }); }
};
