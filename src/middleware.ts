import { defineMiddleware } from 'astro:middleware';
import { isAdminSessionValid } from './lib/auth';
export const onRequest=defineMiddleware(async(context,next)=>{
 const password=import.meta.env.ADMIN_PASSWORD;
 if(!password) return next();
 const path=context.url.pathname;
 const publicApi=path==='/api/respond'||/^\/api\/quote\/[^/]+\/(xlsx|pdf)$/.test(path);
 const protectedPath=(path.startsWith('/admin')&&path!=='/admin/login')||(path.startsWith('/api/')&&!publicApi);
 if(protectedPath&&!isAdminSessionValid(context.cookies.get('bellaex_admin')?.value)) return context.redirect(`/admin/login?next=${encodeURIComponent(path)}`);
 return next();
});
