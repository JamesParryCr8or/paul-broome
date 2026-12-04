import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { eventSchema, writeProgress } from '../lib/turso-analytics';
import { squeezeQuestions } from '../lib/quiz';
import { steps } from '../lib/funnel-analytics';

test('squeeze assessment puts ad spend after close rate and splits email from phone', () => {
  assert.deepEqual(squeezeQuestions.map(question=>question.id), [
    'sector','yearsTrading','appointments','salespeople','closeRate','adSpend','biggestCost',
    'averageOrderValue','biggestImprovement','timeline',
  ]);
  assert.deepEqual(steps.squeeze.map(step=>step.id), [...squeezeQuestions.map(question=>question.id),'contact','phone','phone-verify']);
});

test('retries, late views, conditional steps and active sessions do not inflate drop-off', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(readFileSync('database/funnel_analytics.sql', 'utf8'));
    const base = { session: crypto.randomUUID(), journey: 'homepage' as const };
    const answer = { ...base, event: 'question_answer' as const, question: 'adSpend' };
    await writeProgress(db, answer);
    await writeProgress(db, answer);
    await writeProgress(db, { ...answer, event: 'question_view' });
    await writeProgress(db, { ...base, event: 'question_view', question: 'sector' });
    const read = async () => (await db.execute('SELECT * FROM question_analytics ORDER BY question_id')).rows;
    const [first, second] = await read();
    assert.equal(first.sessions_viewed, 1);
    assert.equal(first.sessions_answered, 1);
    assert.equal(second.settled_unanswered_sessions, 0);
    await db.execute("UPDATE funnel_sessions SET last_activity_at = datetime('now','-31 minutes')");
    assert.equal((await read())[1].settled_unanswered_sessions, 1);
    await writeProgress(db, { ...base, event: 'question_answer', question: 'sector' });
    await writeProgress(db, { ...base, event: 'funnel_complete' });
    assert.equal((await read())[1].settled_unanswered_rate_pct, 0);
    assert.equal((await db.execute('SELECT session_status FROM session_analytics')).rows[0].session_status, 'completed');
    assert.equal(eventSchema.safeParse({ ...answer, question: 'offerAndAov' }).success, false);
    assert.equal(eventSchema.safeParse({ ...answer, email: 'person@example.com' }).success, false);
  } finally { db.close(); }
});

test('homepage exposures keep their original version on retries and legacy sessions stay separate', async () => {
  const db = createClient({ url: 'file::memory:' });
  try {
    await db.executeMultiple(readFileSync('database/funnel_analytics.sql', 'utf8'));
    for (const version of [undefined, 'pipeline-review-a', 'pipeline-review-b'] as const) {
      const session = crypto.randomUUID();
      await writeProgress(db, { session, event: 'session_start', journey: 'homepage', version });
      await writeProgress(db, { session, event: 'question_answer', question: 'sector', journey: 'homepage' });
      if (version === 'pipeline-review-b') await writeProgress(db, { session, event: 'funnel_complete', journey: 'homepage', version });
    }
    const result = await db.execute('SELECT funnel_version, count(*), count(completed_at) FROM session_analytics GROUP BY funnel_version ORDER BY funnel_version');
    assert.deepEqual(result.rows.map(row => Array.from(row)), [['1',1,0],['pipeline-review-a',1,0],['pipeline-review-b',1,1]]);
    assert.equal(eventSchema.safeParse({ session: crypto.randomUUID(), journey: 'squeeze', version: 'pipeline-review-b', event: 'session_start' }).success, false);
    const squeeze = { session: crypto.randomUUID(), journey: 'squeeze', version: 'squeeze-quotes-b', event: 'question_view', question: 'contact' } as const;
    assert.equal(eventSchema.safeParse(squeeze).success, true);
    assert.equal(eventSchema.safeParse({ ...squeeze, journey: 'homepage' }).success, false);
    await writeProgress(db, squeeze);
    await writeProgress(db, { ...squeeze, question: 'adSpend' });
    await writeProgress(db, { ...squeeze, question: 'adSpend' });
    const reached = await db.execute(`SELECT count(*) n FROM session_analytics s
      WHERE funnel_id='squeeze' AND funnel_version='squeeze-quotes-b' AND EXISTS (
        SELECT 1 FROM funnel_events e WHERE e.session_id=s.id AND question_id='adSpend' AND event_type='question_view')`);
    assert.equal(reached.rows[0].n, 1);
  } finally { db.close(); }
});
