import type { APIRoute } from 'astro';
import { retryFailedCalibrationItems } from '../../../../../lib/catalog-calibration';

export const POST: APIRoute = async ({ params }) => {
  try { return new Response(JSON.stringify(await retryFailedCalibrationItems(String(params.id))), { headers: { 'content-type': 'application/json' } }); }
  catch (error) { return new Response(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), { status: 400, headers: { 'content-type': 'application/json' } }); }
};
