import type { APIRoute } from 'astro';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { dataPath } from '../../lib/data-paths';

const allowed=new Map([['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']]);
export const POST: APIRoute=async({request})=>{
 const form=await request.formData();const image=form.get('image');
 if(!(image instanceof File))return new Response(JSON.stringify({error:'请选择图片'}),{status:400});
 const ext=allowed.get(image.type);if(!ext)return new Response(JSON.stringify({error:'仅支持 JPG、PNG、WebP'}),{status:415});
 if(image.size>204800)return new Response(JSON.stringify({error:'压缩后图片必须小于200KB'}),{status:413});
 const name=`${crypto.randomUUID()}.${ext}`;const dir=dataPath('uploads');await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,name),Buffer.from(await image.arrayBuffer()));
 return new Response(JSON.stringify({url:`/uploads/${name}`,bytes:image.size,format:image.type}),{status:201,headers:{'content-type':'application/json'}});
};
