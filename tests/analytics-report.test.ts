import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { writeProgress, eventSchema } from '../lib/turso-analytics';
import { reportFilters, readReport, sessionPage, sessionCsvStream, csvCell } from '../lib/analytics-report';

test('UTM attribution survives retries and filters agree across cohorts, steps, days and CSV', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(readFileSync('database/funnel_analytics.sql', 'utf8'));
    const session = crypto.randomUUID();
    const base = { session, journey:'squeeze' as const, version:'squeeze-quotes-b' as const };
    const attribution = { utm_source:'facebook', utm_medium:'paid_social', utm_campaign:'Scale & grow', utm_content:'portrait', utm_term:'roofing' };
    await writeProgress(db, { ...base, event:'session_start' });
    await writeProgress(db, { ...base, event:'question_view', question:'contact', attribution });
    await writeProgress(db, { ...base, event:'question_answer', question:'contact', attribution:{utm_source:'different'} });
    await writeProgress(db, { ...base, event:'question_view', question:'adSpend' });
    await writeProgress(db, { session:crypto.randomUUID(), journey:'squeeze', version:'squeeze-quotes-a', event:'question_view', question:'contact', attribution });
    await writeProgress(db, { session:crypto.randomUUID(), journey:'squeeze', event:'question_view', question:'contact' });
    const filters = reportFilters(new URLSearchParams({period:'all', ...attribution}));
    let report = await readReport(db,filters);
    assert.equal(report.totals.sessions,2);
    assert.equal(report.totals.contacts,1);
    assert.equal(report.totals.quiz,1);
    assert.equal(report.daily.reduce((sum,row)=>sum+Number(row.sessions),0),2);
    const contact = report.questions.find(row=>row.question_id==='contact')!;
    assert.equal(contact.reached,2);
    assert.equal(contact.continued,1);
    assert.equal(contact.progress,1);
    assert.equal(contact.dropped,0);
    const selected = await readReport(db,reportFilters(new URLSearchParams({period:'all',arm:'b',...attribution})));
    assert.equal(selected.totals.sessions,1);
    assert.equal(selected.variants.length,2);
    await db.execute("UPDATE funnel_sessions SET last_activity_at = strftime('%Y-%m-%dT%H:%M:%fZ','now','-31 minutes')");
    report = await readReport(db,filters);
    assert.equal(report.questions.find(row=>row.question_id==='contact')!.dropped,1);
    assert.equal(report.questions.find(row=>row.question_id==='adSpend')!.dropped,1);
    const before = new Date(Date.now()+1000).toISOString();
    const first = await sessionPage(db,filters,'',before);
    const csv = await new Response(sessionCsvStream(db,filters,first,before)).text();
    assert.equal(csv.trim().split('\r\n').length,3);
    assert.ok(csv.includes('"Scale & grow"') && csv.includes('"paid_social"'));
    const legacy = await readReport(db,reportFilters(new URLSearchParams({period:'all',arm:'legacy'})));
    assert.equal(legacy.totals.sessions,1);
    const missing = await readReport(db,reportFilters(new URLSearchParams({period:'all',utm_source:"' OR 1=1 --"})));
    assert.equal(missing.totals.sessions,0);
    assert.equal(eventSchema.safeParse({...base,event:'session_start',attribution:{...attribution,email:'secret'}}).success,false);
  } finally { db.close(); }
});

test('date ranges include the full end date and exports escape spreadsheet formulas', () => {
  const filters = reportFilters(new URLSearchParams({from:'2026-11-01',to:'2026-11-30'}));
  assert.deepEqual(filters.args.slice(1,3),['2026-11-01T00:00:00.000Z','2026-12-01T00:00:00.000Z']);
  assert.throws(()=>reportFilters(new URLSearchParams({from:'2026-02-30'})));
  assert.throws(()=>reportFilters(new URLSearchParams({from:'2026-12-02',to:'2026-12-01'})));
  assert.equal(csvCell('=1+1'),'"\'=1+1"');
  assert.equal(csvCell('A "quote"'),'"A ""quote"""');
});

test('session export pages through all matching sessions without duplicates', async () => {
  const db = createClient({ url:'file::memory:' });
  try {
    await db.executeMultiple(readFileSync('database/funnel_analytics.sql','utf8'));
    await db.execute(`WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1001)
      INSERT INTO funnel_sessions(id,funnel_id) SELECT printf('%08d',x),'squeeze' FROM n`);
    const filters = reportFilters(new URLSearchParams({period:'all'}));
    const before = new Date(Date.now()+1000).toISOString();
    const first = await sessionPage(db,filters,'',before);
    assert.equal(first.rows.length,1000);
    const csv = await new Response(sessionCsvStream(db,filters,first,before)).text();
    const lines = csv.trim().split('\r\n');
    assert.equal(lines.length,1002);
    assert.equal(new Set(lines.slice(1).map(line=>line.split(',')[0])).size,1001);
    await writeProgress(db,{session:crypto.randomUUID(),journey:'diagnostic',event:'question_view',question:'offerAndAov'});
    const diagnostic = await readReport(db,reportFilters(new URLSearchParams({journey:'diagnostic',period:'all'})));
    assert.equal(diagnostic.totals.quiz,1);
  } finally { db.close(); }
});
