import { z } from 'zod';
import { partialAnswersSchema } from '@/lib/quiz';
import { emailVerificationAllowed, verifyGhlEmail } from '@/lib/email-verification';
import { hasGhlDirectSync, isTrustedRequestOrigin, saveSqueezeEmailContact, signGhlContactId } from '@/lib/server';

export const runtime = 'nodejs';
export const maxDuration = 30;
const schema = z.object({
  id:z.string().uuid(), firstName:z.string().trim().min(2).max(100), lastName:z.string().trim().min(2).max(100),
  email:z.string().trim().email().max(254), consent:z.literal(true), website:z.literal(''),
  answers:partialAnswersSchema,
});
export async function POST(request: Request) {
  if (!isTrustedRequestOrigin(request)) return Response.json({error:'Please submit from the website.'},{status:403});
  if (!request.headers.get('content-type')?.startsWith('application/json')) return Response.json({error:'Invalid request.'},{status:415});
  if (Number(request.headers.get('content-length'))>12000) return Response.json({error:'Request too large.'},{status:413});
  const raw = await request.text();
  if (raw.length>12000) return Response.json({error:'Request too large.'},{status:413});
  let payload:unknown;
  try {payload=JSON.parse(raw);} catch {return Response.json({error:'Invalid request.'},{status:400});}
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return Response.json({error:'Please check your name, email and consent.'},{status:400});
  if (process.env.LEAD_CAPTURE_ENABLED!=='true') return Response.json({preview:true});
  if (!hasGhlDirectSync()) return Response.json({error:'Enquiries are temporarily unavailable. Please try again shortly.'},{status:503});
  try {
    if (!await emailVerificationAllowed(request)) return Response.json({error:'Too many attempts. Please try again in an hour.'},{status:429});
    if (!await verifyGhlEmail(parsed.data.email)) return Response.json({error:'That email address could not be verified. Check it and try again.'},{status:422});
    const {id,firstName,lastName,email,answers}=parsed.data;
    const emailContactId = await saveSqueezeEmailContact({name:firstName+' '+lastName,firstName,lastName,email,answers});
    return Response.json({preview:false,emailContactId,emailContactToken:signGhlContactId('email:'+id,emailContactId)});
  } catch (error) {
    console.error('[lead capture] email save failed',error instanceof Error?error.name:'Unknown error');
    return Response.json({error:'We couldn’t save your details. Please try again.'},{status:503});
  }
}
