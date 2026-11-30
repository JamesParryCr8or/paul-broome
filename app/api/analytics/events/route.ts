import { isTrustedRequestOrigin } from '@/lib/server';
import { analyticsDb, eventSchema, writeProgress } from '@/lib/turso-analytics';

export async function POST(request: Request) {
  if (!isTrustedRequestOrigin(request)) return new Response(null, { status: 403 });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null, { status: 415 });
  if (process.env.LEAD_CAPTURE_ENABLED !== 'true') return new Response(null, { status: 204 });
  if (Number(request.headers.get('content-length')) > 2048) return new Response(null, { status: 413 });
  const body = await request.text();
  if (body.length > 2048) return new Response(null, { status: 413 });
  let json: unknown;
  try { json = JSON.parse(body); } catch { return new Response(null, { status: 400 }); }
  const payload = eventSchema.safeParse(json);
  if (!payload.success) return new Response(null, { status: 400 });
  try {
    await writeProgress(analyticsDb(), payload.data);
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error('[analytics] Event write failed', error instanceof Error ? error.name : 'Unknown error');
    return new Response(null, { status: 503 });
  }
}
