import type { AnalyticsEvent, Journey } from './funnel-analytics';
import { heroVersions, squeezeVersions, type HeroArm } from './homepage-test';

type Visit = { id: string; lastActive: number; arm?: HeroArm };
const visits = new Map<Journey, Visit>();
const idleLimit = 30 * 60 * 1000;

export function recordProgress(journey: Journey, event: AnalyticsEvent, question?: string, exposure?: HeroArm) {
  try {
    const key = 'pb_analytics_' + journey;
    let visit = visits.get(journey);
    if (!visit) {
      try { visit = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch {}
    }
    const now = Date.now();
    if (!visit?.id || now - visit.lastActive >= idleLimit || (exposure && visit.arm !== exposure)) {
      visit = { id: crypto.randomUUID(), lastActive: now, arm: exposure };
    }
    visit.lastActive = now;
    visits.set(journey, visit);
    try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch {}
    const params = new URLSearchParams(location.search);
    const body = JSON.stringify({ session: visit.id, journey, event, question,
      version: visit.arm ? (journey === 'squeeze' ? squeezeVersions : heroVersions)[visit.arm] : undefined,
      source: params.get('utm_source')?.slice(0, 120), campaign: params.get('utm_campaign')?.slice(0, 120) });
    const send = () => fetch('/api/analytics/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
    });
    void send().then(response => { if (response.status >= 500) return send(); }).catch(() => send()).catch(() => {});
  } catch { /* Analytics must never interrupt the assessment. */ }
}
