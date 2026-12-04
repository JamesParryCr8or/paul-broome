import type { AnalyticsEvent, Journey } from './funnel-analytics';
import { heroVersions, squeezeVersions, type HeroArm } from './homepage-test';
import { utmKeys, type Attribution } from './analytics-attribution';

type Visit = { id: string; lastActive: number; arm?: HeroArm; attribution?: Attribution; flow?: string };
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
    const params = new URLSearchParams(location.search);
    const incoming: Attribution = {};
    for (const key of utmKeys) {
      const value = params.get(key)?.trim();
      if (value) incoming[key] = value.slice(0, 120);
    }
    if (!visit?.id || now - visit.lastActive >= idleLimit || (exposure && visit.arm !== exposure)
      || (journey === 'squeeze' && visit.flow !== 'email-before-phone')) {
      visit = { id: crypto.randomUUID(), lastActive: now, arm: exposure ?? visit?.arm,
        attribution: Object.keys(incoming).length ? incoming : visit?.attribution ?? {}, flow: 'email-before-phone' };
    }
    visit.attribution ??= incoming;
    visit.lastActive = now;
    visits.set(journey, visit);
    try { sessionStorage.setItem(key, JSON.stringify(visit)); } catch {}
    const body = JSON.stringify({ session: visit.id, journey, event, question,
      version: visit.arm ? (journey === 'squeeze' ? squeezeVersions : heroVersions)[visit.arm] : undefined,
      attribution: visit.attribution });
    const send = () => fetch('/api/analytics/events', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true,
    });
    void send().then(response => { if (response.status >= 500) return send(); }).catch(() => send()).catch(() => {});
  } catch { /* Analytics must never interrupt the assessment. */ }
}
