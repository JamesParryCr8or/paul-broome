import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as saveAssessment } from '../app/api/leads/route';
import { signGhlContactId } from '../lib/server';

test('squeeze assessment updates the existing CRM contact once when a webhook is configured', async () => {
  const keys = ['GHL_PRIVATE_ACCESS_TOKEN', 'GHL_LOCATION_ID', 'GHL_WEBHOOK', 'DATABASE_URL', 'LEAD_CAPTURE_ENABLED'] as const;
  const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  const calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
  const id = '095e903d-b4ca-435c-8a1d-2007548b68c1';
  const contactId = 'saved-contact';
  process.env.GHL_PRIVATE_ACCESS_TOKEN = 'test-token';
  process.env.GHL_LOCATION_ID = 'test-location';
  process.env.GHL_WEBHOOK = 'https://webhook.example.com/assessment';
  process.env.LEAD_CAPTURE_ENABLED = 'true';
  delete process.env.DATABASE_URL;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), method: init?.method || 'GET', body: JSON.parse(String(init?.body || '{}')) });
    return Response.json({ succeeded: true, contact: { id: contactId } });
  };
  try {
    const response = await saveAssessment(new Request('https://example.com/api/leads', {
      method: 'POST', headers: { origin: 'https://example.com', 'content-type': 'application/json' },
      body: JSON.stringify({
        id, contactId, contactToken: signGhlContactId(id, contactId),
        name: 'James Parry', firstName: 'James', lastName: 'Parry', company: '',
        email: 'james@example.com', phone: '+447700900123', consent: true, marketing: false, website: '', attribution: {},
        answers: { adSpend: 'over-5000', sector: 'roofing', yearsTrading: '6-10', appointments: '50-99',
          salespeople: '4-6', closeRate: '3-4', biggestCost: 'more-quotes', averageOrderValue: '10000-19999',
          biggestImprovement: 'close-rate', timeline: 'now' },
      }),
    }));
    assert.equal(response.status, 200);
    assert.equal(calls.some(call => call.url.startsWith('https://webhook.example.com/')), false);
    const contactUpdates = calls.filter(call => call.url.endsWith(`/contacts/${contactId}`) && call.method === 'PUT');
    assert.equal(contactUpdates.length, 2); // Assessment details, then resume URL.
    assert.equal(contactUpdates[0].body.firstName, 'James');
    assert.equal(contactUpdates[0].body.lastName, 'Parry');
    assert.equal(contactUpdates[1].body.firstName, undefined);
    assert.equal(contactUpdates[1].body.lastName, undefined);
  } finally {
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
