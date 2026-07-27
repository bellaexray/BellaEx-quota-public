import type { APIRoute } from 'astro';
import fs from 'node:fs/promises';
import path from 'node:path';
import { dataPath } from '../../lib/data-paths';
const types:Record<string,string>={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
export const GET: APIRoute=async({params})=>{const name=path.basename(params.file||'');if(name!==params.file)return new Response('Not found',{status:404});try{const data=await fs.readFile(dataPath('uploads',name));return new Response(new Uint8Array(data),{headers:{'content-type':types[name.split('.').pop()?.toLowerCase()||'']||'application/octet-stream','cache-control':'public, max-age=31536000, immutable'}})}catch{return new Response('Not found',{status:404})}};
