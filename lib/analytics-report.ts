import type { Client, InValue, Row } from '@libsql/client';
import { utmKeys } from './analytics-attribution';
import { reportJourneys } from './funnel-analytics';
import { squeezeVersions, sectorFirstVersions } from './homepage-test';

export function reportFilters(params: URLSearchParams, now = new Date()) {
  const requested = params.get('journey') || '';
  const journey = Object.hasOwn(reportJourneys, requested) ? requested as keyof typeof reportJourneys : 'squeeze';
  const period = params.get('period') || 'month';
  const today = now.toISOString().slice(0, 10);
  const date = (key: string, fallback: string) => {
    const value = params.get(key) || fallback;
    if (value && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value).toISOString().slice(0, 10) !== value)) throw new Error('Choose valid dates.');
    return value;
  };
  const fallback = period === 'all' ? '' : new Date(now.getTime() - (period === 'week' ? 6 : 29) * 86400000).toISOString().slice(0, 10);
  const from = date('from', fallback);
  const to = date('to', today);
  if (from && to && from > to) throw new Error('The start date must be before the end date.');
  const versions = squeezeVersions;
  const rawArm = params.get('arm') || 'all';
  const arm = journey === 'diagnostic' ? 'all' : ['a', 'b', 'test', 'legacy'].includes(rawArm) ? rawArm : 'all';
  const clauses = ['s.funnel_id = ?', 's.started_at >= ?', 's.started_at < ?'];
  const args: InValue[] = [journey, from ? from + 'T00:00:00.000Z' : '', to ? new Date(new Date(to).getTime() + 86400000).toISOString() : '9999'];
  if (arm === 'a' || arm === 'b') {
    clauses.push('s.funnel_version = ?');
    args.push(versions[arm]);
  }
  if (arm === 'test' || arm === 'legacy') {
    clauses.push('s.funnel_version ' + (arm === 'legacy' ? 'NOT IN' : 'IN') + ' (?, ?)');
    args.push(versions.a, versions.b);
  }
  const utms = Object.fromEntries(utmKeys.map(key => [key, (params.get(key) || '').slice(0, 120)]));
  for (const key of utmKeys) {
    if (utms[key]) {
      clauses.push('s.' + key + ' = ?');
      args.push(utms[key]);
    }
  }
  return { journey, arm, period, from, to, versions, utms, where: clauses.join(' AND '), args };
}
export type ReportFilters = ReturnType<typeof reportFilters>;

const milestone = (question: string, event: string) => `EXISTS(SELECT 1 FROM funnel_events e WHERE e.session_id=s.id AND e.question_id='${question}' AND e.event_type='${event}')`;
const quizStarted = `CASE WHEN s.funnel_id='diagnostic' THEN ${milestone('offerAndAov','question_view')}
  WHEN s.funnel_id='squeeze' AND s.funnel_version IN ('${squeezeVersions.a}','${squeezeVersions.b}','${sectorFirstVersions.a}','${sectorFirstVersions.b}')
  THEN ${milestone('sector','question_view')} ELSE ${milestone('adSpend','question_view')} END`;
const metrics = `count(*) AS sessions, count(s.completed_at) AS completed,
  sum(${milestone('contact', 'question_answer')}) AS contacts,
  sum(${milestone('phone-verify', 'question_answer')}) AS verified,
  sum(${quizStarted}) AS quiz,
  sum(s.session_status='active') AS active`;

export async function readReport(db: Client, filters: ReportFilters) {
  const { where, args } = filters;
  const comparison = reportFilters(new URLSearchParams({ ...filters.utms, journey: filters.journey,
    from: filters.from, to: filters.to, period: 'all' }));
  const [totals, questions, variants, daily, options] = await db.batch([
    { sql: `SELECT ${metrics} FROM session_analytics s WHERE ${where}`, args },
    { sql: `SELECT p.question_id, sum(p.viewed) AS reached, sum(p.viewed*p.answered) AS continued,
      sum(p.viewed*(1-p.answered)*p.skipped) AS skipped,
      sum(p.viewed*(1-p.answered)*(1-p.skipped)*p.settled) AS dropped,
      sum(p.viewed*(1-p.answered)*(1-p.skipped)*(1-p.settled)) AS progress
      FROM question_session_progress p JOIN funnel_sessions s ON s.id=p.session_id
      WHERE ${where} GROUP BY p.question_id`, args },
    { sql: `SELECT s.funnel_version, ${metrics} FROM session_analytics s WHERE ${comparison.where} GROUP BY s.funnel_version`, args: comparison.args },
    { sql: `SELECT substr(s.started_at,1,10) AS day, ${metrics} FROM session_analytics s WHERE ${where} GROUP BY day ORDER BY day DESC`, args },
    { sql: `SELECT DISTINCT ${utmKeys.join(',')} FROM funnel_sessions WHERE funnel_id=?`, args: [filters.journey] },
  ], 'read');
  return { totals: totals.rows[0], questions: questions.rows, variants: variants.rows, daily: daily.rows, options: options.rows };
}

export function csvCell(value: unknown) {
  const raw = value == null ? '' : String(value);
  const safe = /^[\s]*[=+@\-\t\r]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export async function sessionPage(db: Client, filters: ReportFilters, cursor: string, before: string) {
  return db.execute({ sql: `SELECT s.id, s.started_at, s.last_activity_at, s.completed_at, s.funnel_version,
    ${utmKeys.map(key => 's.' + key).join(',')}, s.session_status,
    ${milestone('contact', 'question_answer')} AS contact_passed,
    ${milestone('phone-verify', 'question_answer')} AS sms_verified,
    ${quizStarted} AS quiz_started
    FROM session_analytics s WHERE ${filters.where} AND s.id > ? AND s.started_at <= ? ORDER BY s.id LIMIT 1000`,
    args: [...filters.args, cursor, before] });
}

export function sessionCsvStream(db: Client, filters: ReportFilters, initial: { columns: string[]; rows: Row[] }, before: string) {
  let page = initial;
  let first = true;
  let cursor = '';
  const encoder = new TextEncoder();
  return new ReadableStream({
    async pull(controller) {
      try {
        if (!first) page = await sessionPage(db, filters, cursor, before);
        const lines = first ? [page.columns.map(csvCell).join(',')] : [];
        first = false;
        for (const row of page.rows) lines.push(page.columns.map(key => csvCell(row[key])).join(','));
        controller.enqueue(encoder.encode(lines.join('\r\n') + '\r\n'));
        if (page.rows.length < 1000) controller.close();
        else cursor = String(page.rows.at(-1)!.id);
      } catch (error) { controller.error(error); }
    },
  });
}
