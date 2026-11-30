import { createHash, timingSafeEqual } from 'node:crypto';
import { analyticsDb } from '@/lib/turso-analytics';
import { journeys, steps, type Journey } from '@/lib/funnel-analytics';

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
};
const digest = (value: string) => createHash('sha256').update(value).digest();
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const periods = { week: 'Last 7 days', month: 'Last 30 days', all: 'All time' };

export async function GET(request: Request) {
  const password = process.env.ANALYTICS_REPORT_PASSWORD;
  const expected = 'Basic ' + Buffer.from('analytics:' + password).toString('base64');
  if (!password || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(expected))) {
    return new Response('Sign in to view funnel analytics.', { status: 401, headers: {
      ...headers, 'WWW-Authenticate': 'Basic realm="Paul Broome funnel analytics", charset="UTF-8"',
    } });
  }
  const params = new URL(request.url).searchParams;
  const requested = params.get('journey') || '';
  const journey: Journey = Object.hasOwn(journeys, requested) ? requested as Journey : 'homepage';
  const range = params.get('period');
  const period = range === 'week' || range === 'all' ? range : 'month';
  const since = period === 'all' ? '' : new Date(Date.now() - (period === 'week' ? 7 : 30) * 86400000).toISOString();
  const args = [journey, since];
  try {
    const [totals, questions] = await analyticsDb().batch([
      { sql: `SELECT count(*) AS sessions, coalesce(sum(funnel_started),0) AS started, count(completed_at) AS completed
          FROM session_analytics WHERE funnel_id = ? AND started_at >= ? AND funnel_version = '1'`, args },
      { sql: `SELECT question_id, sum(viewed) AS views, sum(viewed * answered) AS answers,
            sum(viewed * settled) AS settled, sum(viewed * settled * (1-answered) * (1-skipped)) AS dropped
          FROM question_session_progress WHERE funnel_id = ? AND started_at >= ? AND funnel_version = '1' GROUP BY question_id`, args },
    ], 'read');
    const summary = totals.rows[0];
    const byQuestion = new Map(questions.rows.map(row => [String(row.question_id), row]));
    const rows = steps[journey].map(({ id, label }, i) => {
      const row = byQuestion.get(id);
      const settled = Number(row?.settled ?? 0);
      const dropped = Number(row?.dropped ?? 0);
      const rate = settled ? 100 * dropped / settled : 0;
      return `<tr><th scope="row"><small>${i+1}</small>${escape(label)}</th><td>${row?.views ?? 0}</td><td>${row?.answers ?? 0}</td><td>${dropped}</td>
        <td><span class="bar" aria-hidden="true"><i style="width:${rate}%"></i></span>${settled ? rate.toFixed(1)+'%' : '—'}</td></tr>`;
    }).join('');
    function link(href: string, title: string, active: boolean) {
      return `<a href="?${href}" ${active ? 'aria-current="page"' : ''}>${title}</a>`;
    }
    const tabs = Object.entries(journeys).map(([id, label]) => link('journey='+id+'&amp;period='+period, label, id===journey)).join('');
    const periodsNav = Object.entries(periods).map(([id, label]) => link('journey='+journey+'&amp;period='+id, label, id===period)).join('');
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Funnel analytics · Paul Broome</title><style>
      *{box-sizing:border-box}body{margin:0;background:#f7f7f2;color:#152d30;font:16px/1.5 system-ui,sans-serif}
      main{max-width:1140px;margin:auto;padding:48px 24px}header{border-bottom:1px solid #bccac8;padding-bottom:18px}
      h1{font-size:clamp(32px,5vw,58px);letter-spacing:-.055em;line-height:1.05;margin:8px 0 24px}
      nav{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0}a{color:#254f53;padding:7px 12px;border-radius:5px;text-decoration:none}
      a[aria-current],a:hover{background:#163c40;color:white}.stats{display:flex;flex-wrap:wrap;gap:18px 60px;padding:22px 0}
      strong{display:block;font-size:36px;line-height:1.2}h2{margin:24px 0 6px}p{color:#486064;margin:4px 0 18px}
      .scroll{overflow:auto}table{width:100%;border-collapse:collapse;background:white}th,td{padding:13px 12px;border-bottom:1px solid #dbe2de;text-align:right}
      th:first-child{text-align:left;min-width:230px}tbody th{font-weight:500}small{color:#607575;display:inline-block;min-width:26px}
      thead th{font-size:13px;background:#e7edeb}.bar{display:inline-block;width:50px;height:6px;margin-right:8px;background:#edf0eb;vertical-align:middle}.bar i{display:block;height:100%;background:#ae6036}
      @media(max-width:640px){main{padding:24px 14px}.stats{gap:22px}.bar{display:none}th,td{padding:9px}}
      </style></head><body><main><header>Paul Broome Sales Mastery<h1>Funnel analytics</h1><nav aria-label="Funnel">${tabs}</nav></header>
      <nav aria-label="Period">${periodsNav}</nav><section class="stats"><div>Sessions<strong>${summary.sessions}</strong></div>
      <div>Reached a step<strong>${summary.started}</strong></div><div>Completed<strong>${summary.completed}</strong></div></section>
      <h2>Drop-off by step</h2><p>Each session counts once per step. The loss rate is the share of settled viewers who left the step unanswered.
      Sessions settle on completion or after 30 minutes of inactivity.</p>
      <div class="scroll"><table><thead><tr><th>Step</th><th>Viewed</th><th>Answered</th><th>Dropped</th><th>Loss rate</th></tr></thead><tbody>${rows}</tbody></table></div>
      </main></body></html>`, { headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } });
  } catch (error) {
    console.error('[analytics] Report unavailable', error instanceof Error ? error.name : 'Unknown error');
    return new Response('The analytics database is unavailable. Try again shortly.', { status: 503, headers });
  }
}
