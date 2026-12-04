import { createHash, timingSafeEqual } from 'node:crypto';
import { analyticsDb } from '@/lib/turso-analytics';
import { reportJourneys, steps } from '@/lib/funnel-analytics';
import { utmKeys } from '@/lib/analytics-attribution';
import { readReport, reportFilters, sessionPage, sessionCsvStream } from '@/lib/analytics-report';

export const maxDuration = 60;
const headers = {
  'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow',
  'Content-Security-Policy': "default-src 'none'; img-src 'self' https://paul-broome.vercel.app; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};
const digest = (value: string) => createHash('sha256').update(value).digest();
const escape = (value: unknown) => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const count = (value: unknown) => Number(value ?? 0);
const number = (value: unknown) => count(value).toLocaleString('en-GB');
const rate = (top: unknown, bottom: unknown) => count(bottom) ? (100 * count(top) / count(bottom)).toFixed(1) + '%' : '—';

export async function GET(request: Request) {
  const password = process.env.ANALYTICS_REPORT_PASSWORD;
  const expected = 'Basic ' + Buffer.from('analytics:' + password).toString('base64');
  if (!password || !timingSafeEqual(digest(request.headers.get('authorization') || ''), digest(expected))) {
    return new Response('Sign in to view funnel analytics.', { status: 401, headers: {
      ...headers, 'WWW-Authenticate': 'Basic realm="Paul Broome funnel analytics", charset="UTF-8"',
    } });
  }
  const params = new URL(request.url).searchParams;
  if (params.get('journey') === 'homepage') {
    const destination = new URL(request.url);
    destination.searchParams.set('journey', 'squeeze');
    destination.searchParams.delete('arm');
    return new Response(null, { status: 307, headers: { ...headers, Location: destination.toString() } });
  }
  let filters;
  try { filters = reportFilters(params); }
  catch { return new Response('Choose valid dates with the start before the end.', { status: 400, headers }); }
  const { journey, arm, versions } = filters;
  function url(changes: Record<string, string | null> = {}) {
    const query = new URLSearchParams(params);
    query.delete('export');
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) query.delete(key);
      else query.set(key, value);
    }
    return '?' + escape(query.toString());
  }
  const link = (changes: Record<string, string | null>, title: string, active = false) =>
    `<a href="${url(changes)}" ${active ? 'aria-current="page"' : ''}>${escape(title)}</a>`;
  try {
    const db = analyticsDb();
    if (params.get('export') === 'sessions') {
      const before = new Date().toISOString();
      const first = await sessionPage(db, filters, '', before);
      return new Response(sessionCsvStream(db, filters, first, before), { headers: {
        ...headers, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="funnel-sessions.csv"',
      } });
    }
    const data = await readReport(db, filters);
    const total = data.totals;
    const byStep = new Map(data.questions.map(row => [String(row.question_id), row]));
    const tableRows = steps[journey].map(({ id, label }, i) => {
      const row = byStep.get(id);
      const reached = count(row?.reached);
      const share = count(total.sessions) ? 100 * reached / count(total.sessions) : 0;
      return `<tr><th scope="row"><small>${i + 1}</small>${escape(label)}</th>
        <td>${number(reached)}</td><td><span class="bar" aria-hidden="true"><i style="width:${share}%"></i></span>${rate(reached,total.sessions)}</td>
        <td>${number(row?.continued)}</td><td>${rate(row?.continued,reached)}</td><td>${number(row?.skipped)}</td>
        <td>${number(row?.dropped)}</td><td>${rate(row?.dropped,reached)}</td><td>${number(row?.progress)}</td></tr>`;
    }).join('');
    const cohortNames = { all: 'All sessions', test: 'Current experiment', a: 'Version A', b: 'Version B', legacy: 'Outside current experiment' };
    const cohortOptions = Object.entries(cohortNames).map(([key, name]) => `<option value="${key}" ${key===arm?'selected':''}>${name}</option>`).join('');
    const fields = utmKeys.map(key => {
      const values = [...new Set(data.options.map(row => String(row[key] ?? '')).filter(Boolean))].sort();
      if (filters.utms[key] && !values.includes(filters.utms[key])) values.push(filters.utms[key]);
      return `<label>${escape(key.replace('utm_','UTM '))}<select name="${key}"><option value="">All values</option>${values.map(value => `<option value="${escape(value)}" ${filters.utms[key]===value?'selected':''}>${escape(value)}</option>`).join('')}</select></label>`;
    }).join('');
    const experiment = data.variants.filter(row => row.funnel_version === versions.a || row.funnel_version === versions.b);
    const testCount = experiment.reduce((sum,row) => sum+count(row.sessions),0);
    const outsideCount = data.variants.reduce((sum,row)=>sum+count(row.sessions),0)-testCount;
    const comparison = journey === 'diagnostic' ? '' : `<section><h2>Squeeze page A/B test</h2>
      <p>${number(testCount)} sessions in this experiment and ${number(outsideCount)} outside it match the dates and UTM filters. The comparison always shows both versions. Each version uses its own sessions as the rate denominator.</p>
      <div class="scroll"><table><thead><tr><th>Version</th><th>Sessions</th><th>Contact step passed</th><th>SMS verified</th><th>Quiz started</th><th>Quiz start rate</th><th>Completed</th><th>Completion rate</th></tr></thead>
      <tbody>${(['a','b'] as const).map(id => {
        const row = experiment.find(item => item.funnel_version === versions[id]);
        const name = id==='a'?'A · Current assessment form':'B · Quotes into signed jobs';
        return `<tr><th>${link({arm:id},name,arm===id)}</th><td>${number(row?.sessions)}</td><td>${number(row?.contacts)}</td><td>${number(row?.verified)}</td><td>${number(row?.quiz)}</td><td>${rate(row?.quiz,row?.sessions)}</td><td>${number(row?.completed)}</td><td>${rate(row?.completed,row?.sessions)}</td></tr>`;
      }).join('')}</tbody></table></div><p class="note">In the current flow, name and email are saved when the contact step is passed. Phone number and SMS verification follow. SMS totals cover visitors who were asked for a code.</p></section>`;
    const cards = [
      ['Sessions',total.sessions,'Visits in the selected cohort'],
      ['Contact step passed',total.contacts,rate(total.contacts,total.sessions)+' of sessions'],
      [journey==='diagnostic'?'Diagnostic started':'Quiz started',total.quiz,rate(total.quiz,total.sessions)+' of sessions'],
      ['Completed',total.completed,rate(total.completed,total.sessions)+' of sessions'],
      ['Still active',total.active,'Incomplete visits active within 30 minutes'],
    ];
    const daily = data.daily.map(row => `<tr><th scope="row">${escape(row.day)}</th><td>${number(row.sessions)}</td><td>${number(row.contacts)}</td><td>${number(row.quiz)}</td><td>${number(row.completed)}</td><td>${rate(row.completed,row.sessions)}</td></tr>`).join('');
    const updated = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/London',dateStyle:'medium',timeStyle:'short'}).format(new Date());
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Funnel analytics · Paul Broome</title>
      <link rel="icon" href="https://paul-broome.vercel.app/_next/image?url=https%3A%2F%2Fres.cloudinary.com%2Fdzaleq73i%2Fimage%2Fupload%2Fq_auto%2Ff_auto%2Fv1778512410%2F6865401885221373497a2d33_hk2yba.png&amp;w=750&amp;q=75">
      <style>
      *{box-sizing:border-box}body{margin:0;background:#f6f7f3;color:#152d30;font:15px/1.5 system-ui,sans-serif}
      main{max-width:1440px;margin:auto;padding:40px 24px}header{border-bottom:1px solid #bccac8;padding-bottom:16px}
      h1{font-size:clamp(32px,5vw,56px);letter-spacing:-.05em;line-height:1.1;margin:8px 0 22px}
      nav{display:flex;gap:6px;flex-wrap:wrap;margin:14px 0}a{color:#254f53;padding:7px 12px;border-radius:5px;text-decoration:none}
      a[aria-current],a:hover,button{background:#163c40;color:white}section{margin:28px 0}h2{font-size:23px;margin:0 0 8px}
      p{color:#486064;margin:6px 0 16px}.note,small{font-size:12px;color:#54706d}.topline{display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}
      form{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:14px;padding:20px;border:1px solid #cbd7d2;background:#edf1ed;border-radius:6px}
      label{display:grid;gap:5px;font-size:12px;font-weight:600}input,select,button{font:inherit;min-width:0;padding:10px;border:1px solid #9bafaa;border-radius:4px}
      input,select{background:white;color:#163c40;width:100%}button{cursor:pointer;align-self:end;min-height:43px;font-weight:600}
      .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}.stat{background:white;border:1px solid #d5dfda;padding:18px;border-radius:5px}
      .stat strong{display:block;font-size:32px;line-height:1.4}.scroll{overflow:auto;border:1px solid #d5dfda;border-radius:5px}
      table{width:100%;border-collapse:collapse;background:white}th,td{padding:13px 12px;border-bottom:1px solid #dbe2de;text-align:right;white-space:nowrap}
      th:first-child{text-align:left;min-width:200px}tbody th{font-weight:500;white-space:normal;max-width:470px}tbody th a{display:inline-block}
      thead th{font-size:12px;background:#e7edeb}small{display:inline-block;min-width:25px}.bar{display:block;width:90px;height:6px;margin:0 0 5px auto;background:#edf0eb}
      .bar i{display:block;height:100%;background:#3a9e8e}.tablehead{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
      .tablehead a{border:1px solid #9bafaa;margin-bottom:12px}.empty{padding:24px;text-align:center}summary{cursor:pointer;font-size:22px;font-weight:600;margin:20px 0 12px}
      @media(max-width:640px){main{padding:24px 14px}.stats{grid-template-columns:1fr 1fr}th,td{padding:10px}.stat{padding:12px}}
      </style></head><body><main><header><div class="topline"><span>Paul Broome Sales Mastery</span><span class="note">Updated ${escape(updated)} UK time ${link({},'Refresh data')}</span></div>
      <h1>Funnel analytics</h1><nav aria-label="Funnel">${Object.entries(reportJourneys).map(([id,label])=>link({journey:id,arm:'all'},label,id===journey)).join('')}</nav></header>
      <nav aria-label="Period">${[['week','Last 7 days'],['month','Last 30 days'],['all','All time']].map(([id,label])=>link({period:id,from:null,to:null},label,filters.period===id&&!params.has('from'))).join('')}</nav>
      <form method="get"><input type="hidden" name="journey" value="${journey}"><input type="hidden" name="period" value="custom">
      <label>From (UTC)<input type="date" name="from" value="${filters.from}"></label><label>To (UTC)<input type="date" name="to" value="${filters.to}"></label>
      <label>Cohort<select name="arm">${journey==='diagnostic'?'<option value="all">All sessions</option>':cohortOptions}</select></label>${fields}<button type="submit">Apply filters</button></form>
      <p class="note">Counts follow the session start date in UTC. UTM filters match saved landing values. The current experiment saves name and email before the separate phone step. Earlier journeys appear under Outside current experiment.</p>
      <section><div class="tablehead"><h2>${escape(cohortNames[arm as keyof typeof cohortNames])}</h2>${link({export:'sessions'},'Export sessions CSV')}</div>
      <div class="stats">${cards.map(([title,value,description])=>`<div class="stat">${title}<strong>${number(value)}</strong><span class="note">${description}</span></div>`).join('')}</div></section>
      ${comparison}<section><h2>Step-by-step funnel</h2><p>Each session counts once per step. Continued records an answer or advance. An unanswered step is in progress until completion or 30 minutes of inactivity, then counts as a drop-off. Both rates use everyone who reached the step.</p>
      <div class="scroll"><table><thead><tr><th>Step</th><th>Reached</th><th>Share of sessions</th><th>Continued</th><th>Continue rate</th><th>Skipped</th><th>Dropped</th><th>Drop-off rate</th><th>In progress</th></tr></thead><tbody>${tableRows}</tbody></table></div></section>
      <section><details open><summary>Daily trends</summary><p>Daily cohorts by session start. Completions include subsequent activity for those sessions.</p><div class="scroll"><table><thead><tr><th>Day (UTC)</th><th>Sessions</th><th>Contact step passed</th><th>Quiz started</th><th>Completed</th><th>Completion rate</th></tr></thead><tbody>${daily||'<tr><td colspan="6" class="empty">No sessions match these filters.</td></tr>'}</tbody></table></div></details></section>
      </main></body></html>`, { headers: { ...headers, 'Content-Type':'text/html; charset=utf-8' } });
  } catch (error) {
    console.error('[analytics] Report unavailable', error instanceof Error ? error.name : 'Unknown error');
    return new Response('The analytics database is unavailable. Try again shortly.', { status:503, headers });
  }
}
