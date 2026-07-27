import type { APIRoute } from 'astro';
import { createCalibrationJob, listCalibrationJobs } from '../../../../lib/catalog-calibration';

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
export const GET: APIRoute = async () => json(await listCalibrationJobs());
export const POST: APIRoute = async ({ request }) => {
  try { const body = await request.json(); return json(await createCalibrationJob(body.masterIds || [], body.profileId), 201); }
  catch (error) { return json({ error: error instanceof Error ? error.message : String(error) }, 400); }
};
