import { createClient, type Client, type InStatement } from '@libsql/client/web';
import { z } from 'zod';
import { steps } from './funnel-analytics';
import { heroVersions, squeezeVersions, sectorFirstVersions, contactFirstVersions } from './homepage-test';

let client: Client | undefined;
export function analyticsDb() {
  const url = process.env.TURSO_DATABASE_URL;
  const authToken = process.env.TURSO_AUTH_TOKEN;
  if (!url || !authToken) throw new Error('Turso analytics is not configured');
  return client ??= createClient({ url: url.trim(), authToken: authToken.trim() });
}

export const eventSchema = z.object({
  session: z.string().uuid(), journey: z.enum(['homepage', 'squeeze', 'diagnostic']),
  event: z.enum(['session_start', 'question_view', 'question_answer', 'funnel_complete']),
  question: z.string().max(40).optional(), source: z.string().max(120).nullish(), campaign: z.string().max(120).nullish(),
  version: z.enum([heroVersions.a, heroVersions.b, squeezeVersions.a, squeezeVersions.b, sectorFirstVersions.a, sectorFirstVersions.b, contactFirstVersions.a, contactFirstVersions.b]).optional(),
  attribution: z.object({
    utm_source: z.string().trim().max(120).optional(), utm_medium: z.string().trim().max(120).optional(),
    utm_campaign: z.string().trim().max(120).optional(), utm_content: z.string().trim().max(120).optional(),
    utm_term: z.string().trim().max(120).optional(),
  }).strict().optional(),
}).strict().refine(({ question, event, journey }) => event.startsWith('question_')
  ? steps[journey].some(step => step.id === question) : question === undefined)
  .refine(({ journey, version }) => !version || (journey === 'homepage' && (version === heroVersions.a || version === heroVersions.b))
    || (journey === 'squeeze' && [squeezeVersions.a, squeezeVersions.b, sectorFirstVersions.a, sectorFirstVersions.b, contactFirstVersions.a, contactFirstVersions.b].some(value => value === version)));

export async function writeProgress(db: Client, payload: z.infer<typeof eventSchema>) {
  const { session, journey, event, question, source, campaign } = payload;
  const statements: InStatement[] = [{
    sql: `INSERT INTO funnel_sessions (id, funnel_id, utm_source, utm_campaign, funnel_version, utm_medium, utm_content, utm_term) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET last_activity_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
      utm_source=coalesce(utm_source,excluded.utm_source), utm_campaign=coalesce(utm_campaign,excluded.utm_campaign),
      utm_medium=coalesce(utm_medium,excluded.utm_medium), utm_content=coalesce(utm_content,excluded.utm_content),
      utm_term=coalesce(utm_term,excluded.utm_term) WHERE funnel_id = excluded.funnel_id`,
    args: [session, journey, payload.attribution?.utm_source || source || null, payload.attribution?.utm_campaign || campaign || null,
      payload.version ?? '1', payload.attribution?.utm_medium || null, payload.attribution?.utm_content || null, payload.attribution?.utm_term || null],
  }];
  function addEvent(type: string, step: string | null = null) {
    statements.push({ sql: `INSERT INTO funnel_events (id, session_id, question_id, event_type)
        SELECT ?, id, ?, ? FROM funnel_sessions WHERE id = ? AND funnel_id = ? ON CONFLICT(id) DO NOTHING`,
      args: [[session, type, step].join('/'), step, type, session, journey] });
  }
  addEvent('session_start');
  if (question) {
    addEvent('funnel_start');
    addEvent('question_view', question);
    if (event === 'question_answer') addEvent(event, question);
  }
  if (event === 'funnel_complete') addEvent(event);
  await db.batch(statements, 'write');
}
