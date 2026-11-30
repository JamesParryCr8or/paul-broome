import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@libsql/client';
import { eventSchema, writeProgress } from '../lib/turso-analytics';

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
