import { createHash, timingSafeEqual } from 'node:crypto';
import { analyticsDb } from '@/lib/turso-analytics';
import { journeys, steps, type Journey } from '@/lib/funnel-analytics';
import { heroVersions, squeezeVersions, isHeroArm } from '@/lib/homepage-test';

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
  const arm = params.get('arm');
  const squeeze = journey === 'squeeze';
  const versions = squeeze ? squeezeVersions : heroVersions;
  const selectedArm = journey !== 'diagnostic' && isHeroArm(arm) ? arm : undefined;
  const version = selectedArm ? versions[selectedArm] : '';
  const args = [journey, since, version, version];
  try {
    const [totals, questions, variants] = await analyticsDb().batch([
      { sql: `SELECT count(*) AS sessions, coalesce(sum(funnel_started),0) AS started, count(completed_at) AS completed
          FROM session_analytics WHERE funnel_id = ? AND started_at >= ? AND (? = '' OR funnel_version = ?)`, args },
      { sql: `SELECT question_id, sum(viewed) AS views, sum(viewed * answered) AS answers,
            sum(viewed * settled) AS settled, sum(viewed * settled * (1-answered) * (1-skipped)) AS dropped
          FROM question_session_progress WHERE funnel_id = ? AND started_at >= ? AND (? = '' OR funnel_version = ?) GROUP BY question_id`, args },
      ...(journey !== 'diagnostic' ? [{ sql: `SELECT funnel_version, count(*) AS visitors, sum(funnel_started) AS starts, count(completed_at) AS completions,
          sum(EXISTS(SELECT 1 FROM funnel_events e WHERE e.session_id = s.id AND e.event_type='question_view' AND e.question_id='adSpend')) AS reached_quiz
          FROM session_analytics s WHERE funnel_id = ? AND started_at >= ? AND funnel_version IN (?, ?) GROUP BY funnel_version`,
        args: [journey, since, versions.a, versions.b] }] : []),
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
    const periodsNav = Object.entries(periods).map(([id, label]) => link('journey='+journey+'&amp;period='+id+(selectedArm ? '&amp;arm='+selectedArm : ''), label, id===period)).join('');
    const comparison = variants ? `<section><h2>${squeeze ? 'Squeeze page A/B test' : 'Previous homepage A/B test'}</h2><p>${squeeze ? 'Compare the share of visitors who got through the contact form and reached the first quiz question.' : 'Compare completed assessments per exposed session.'} Choose a version to see its step-by-step drop-off.</p>
      <div class="scroll"><table><thead><tr><th>Version</th><th>Sessions</th><th>${squeeze ? 'Reached quiz' : 'Started'}</th>${squeeze ? '<th>Form-to-quiz rate</th>' : ''}<th>Completed</th><th>Completion rate</th></tr></thead><tbody>${(['a','b'] as const).map(id => {
        const row = variants.rows.find(item => item.funnel_version === versions[id]);
        const visits = Number(row?.visitors ?? 0);
        const completed = Number(row?.completions ?? 0);
        const name = squeeze ? (id === 'a' ? 'A · Current assessment form' : 'B · Quotes into signed jobs') : (id === 'a' ? 'A · £660K sales mistake' : 'B · Bespoke pipeline review');
        const reached = Number(row?.reached_quiz ?? 0);
        return `<tr><th>${link('journey='+journey+'&amp;period='+period+'&amp;arm='+id, name, selectedArm===id)}</th><td>${visits}</td><td>${squeeze ? reached : row?.starts ?? 0}</td>${squeeze ? '<td>'+(visits ? (100*reached/visits).toFixed(1)+'%' : '—')+'</td>' : ''}<td>${completed}</td><td>${visits ? (100*completed/visits).toFixed(1)+'%' : '—'}</td></tr>`;
      }).join('')}</tbody></table></div></section>` : '';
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
      <nav aria-label="Period">${periodsNav}</nav>${comparison}
      ${selectedArm ? '<h2>Version '+selectedArm.toUpperCase()+' results</h2>' : ''}
      <section class="stats"><div>Sessions<strong>${summary.sessions}</strong></div>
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
