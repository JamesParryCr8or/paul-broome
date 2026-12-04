'use client';

import Image from 'next/image';
import Script from 'next/script';
import IntlTelInput, { type IntlTelInputRef } from '@intl-tel-input/react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, BarChart3, Building2, CalendarDays, Check, ChevronRight,
  PoundSterling, Clock3, Compass, DoorOpen, ExternalLink, Gauge, Ghost, Globe2, Grid2X2, Hammer,
  HardHat, Home, Layers3, LockKeyhole, MessageSquareQuote, Percent, Rocket, Search,
  ShieldCheck, Sparkles, Sun, Target, TrendingUp, TreePine, UserRound, UsersRound, Video,
  Wrench, type LucideIcon,
} from 'lucide-react';
import { assess, questions as homepageQuestions, squeezeQuestions, type Answers, type QuestionId } from '@/lib/quiz';
import { trackLeadOnce } from '@/lib/lead-tracking';
import { recordProgress } from '@/lib/browser-analytics';
import type { HeroArm } from '@/lib/homepage-test';

type View = 'intro' | 'squeeze' | 'name' | 'company' | 'quiz' | 'contact' | 'phone' | 'phone-verify' | 'booking';
type Result = { preview: boolean; route: 'training'; score: number; tier: string; nextStepUrl?: string };
type Contact = { firstName: string; lastName: string; company: string; countryCode: string; countryIso: string; phone: string; email: string; consent: boolean; marketing: boolean; website: string };

function normaliseSavedPhone(phone: string, countryCode = '+44') {
  if (!phone.trim()) return '';
  if (phone.trim().startsWith('+')) return `+${phone.replace(/\D/g, '')}`;
  return `${countryCode}${phone.replace(/\D/g, '').replace(/^0+/, '')}`;
}

const LOGO_URL = 'https://res.cloudinary.com/dzaleq73i/image/upload/q_auto/f_auto/v1778512410/6865401885221373497a2d33_hk2yba.png';
const PAUL_IMAGE_URL = 'https://res.cloudinary.com/dzaleq73i/image/upload/q_auto/f_auto/v1778607882/pb_hero_dark_gold_paul_seated_de99e3be_za0tpd.webp';
const LEAD_ID_KEY = 'paul_broome_submission_id';
const ASSESSMENT_DRAFT_PREFIX = 'paul_broome_assessment_draft_';
const SUBMISSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BOOKING_CALENDAR_URL = 'https://paul.7stepstosalesmastery.com/widget/booking/bkrsE26sQmcKSfOkvrys';
const BOOKING_EMBED_SCRIPT = 'https://paul.7stepstosalesmastery.com/js/form_embed.js';
const proofCards = [
  {
    video: '/videos/proof-01.mp4',
    poster: '/proof-01.webp',
    title: 'My Recent Client Closed £140k In 17 Days.',
    intro: 'Brandon has officially morphed into a sales machine. After just 6 hours of coaching, he’s hitting targets that most business owners struggle to reach in a year.',
    subheading: 'This is what makes Paul different',
    points: [
      ['43 years of experience', 'From personal struggle to 60–75% close rates.'],
      ['No theory', 'Just conversation psychology, control frameworks and ongoing accountability.'],
      ['Fast implementation', 'As Brandon showed, you don’t need months. You need the right framework.'],
    ],
    close: 'If you’re a home improvement business owner ready for real coaching and proven results, let’s talk.',
  },
  {
    video: '/videos/proof-02.mp4',
    poster: '/proof-02.webp',
    title: 'From £22k/Month To £90k In Just 3 Weeks.',
    intro: 'Ben was doing okay, but he was hitting a ceiling. He was stuck in the “standard” sales process—the one where you lose control of the conversation and wait for the customer to decide.',
    subheading: 'Then he implemented the Conversation Control™ System',
    points: [
      ['The result', 'He didn’t just improve; he exploded. £90,000 in revenue in only 21 days.'],
      ['The difference', 'Eliminating the hidden triggers that kill closes and mastering price anchoring.'],
    ],
    close: 'Stop losing 4–7 jobs a month. Start controlling the outcome.',
  },
  {
    video: '/videos/proof-03.mp4',
    poster: '/proof-03.webp',
    title: 'Price Is Never An Objection Where True Value Is Present.',
    intro: 'If your customers are comparing you to “cheap” competitors, it’s because you haven’t made your value tangible, measurable and verifiable. In this video, Paul explains why the biggest players don’t struggle with price—and why you shouldn’t either.',
    subheading: 'The 7-Step Process ensures you never defend your price again',
    points: [
      ['Control the conversation', 'Shift the focus from “how much” to “how well.”'],
      ['Turn statements into questions', 'Make them the one justifying why they need the solution today.'],
      ['Track and improve', 'Build permanent mastery that sticks.'],
    ],
    close: '“What can’t speak, can’t lie.” Follow the framework, and the numbers will follow you.',
  },
] as const;

function track(event: string, detail: Record<string, unknown> = {}) {
  const win = window as typeof window & { dataLayer?: unknown[] };
  win.dataLayer ||= [];
  win.dataLayer.push({ event, ...detail });
}

function metaTrack(event: 'Schedule', detail: Record<string, unknown>, eventId: string) {
  const fbq = (window as typeof window & { fbq?: (...args: unknown[]) => void }).fbq;
  if (typeof fbq !== 'function') return false;
  fbq('track', event, detail, { eventID: eventId });
  return true;
}

function trackSchedulePixel(submissionId: string) {
  if (!submissionId) return;
  const key = `paul_broome_schedule_pixel_${submissionId}`;
  try { if (sessionStorage.getItem(key)) return; } catch {}
  if (metaTrack('Schedule', { content_name:'Paul Broome Strategy Call' }, submissionId)) {
    try { sessionStorage.setItem(key, '1'); } catch {}
  }
}

const iconMap: Record<string, LucideIcon> = {
  up: TrendingUp, down: BarChart3, roof: HardHat, window: DoorOpen, home: Home,
  kitchen: Wrench, sun: Sun, tree: TreePine, hammer: Hammer, grid: Grid2X2,
  seed: Sparkles, sprout: TrendingUp, plant: Layers3, oak: TreePine,
  calendar: CalendarDays, person: UserRound, people: UsersRound, team: UsersRound,
  gauge: Gauge, ghost: Ghost, quotes: MessageSquareQuote, tag: PoundSterling,
  discount: Percent, shuffle: BarChart3, clock: Clock3, target: Target,
  margin: TrendingUp, compass: Compass, rocket: Rocket, search: Search,
};

const visualMap: Record<string, LucideIcon> = {
  spend: PoundSterling, home: Home, timeline: TrendingUp, calendar: CalendarDays,
  team: UsersRound, gauge: Gauge, leak: Ghost, value: PoundSterling,
  target: Target, launch: Rocket,
};

function Brand() {
  return (
    <a className="brand" href="/" aria-label="Paul Broome Sales Mastery home">
      <Image src={LOGO_URL} alt="Paul Broome Sales Mastery" width={350} height={180} priority />
    </a>
  );
}

function RevenueLeakGraphic() {
  return (
    <svg className="revenue-graphic" viewBox="0 0 460 330" role="img" aria-label="Sales opportunities leaking from an unstructured sales process">
      <defs>
        <linearGradient id="aquaLine" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#82f0df"/><stop offset="1" stopColor="#39b9b7"/></linearGradient>
        <linearGradient id="goldLine" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#edcf8b"/><stop offset="1" stopColor="#9c7131"/></linearGradient>
        <filter id="glow"><feGaussianBlur stdDeviation="6" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      </defs>
      <path className="blueprint" d="M54 61h190v55h78v58h82v99H54zM95 61v212M150 61v212M204 61v212M54 116h350M54 174h350M54 224h350" />
      <path className="flow-path" d="M65 86C137 84 161 126 220 130c69 5 87-46 168-22" />
      <circle className="flow-dot dot-one" cx="65" cy="86" r="7" />
      <circle className="flow-dot dot-two" cx="65" cy="86" r="7" />
      <path className="leak-path" d="M220 130c2 48 17 74 3 126" />
      <path d="M215 256l9 16 9-16" fill="none" stroke="url(#goldLine)" strokeWidth="5" />
      <g className="loss-chip" filter="url(#glow)"><rect x="160" y="271" width="128" height="42" rx="21"/><text x="224" y="297" textAnchor="middle">LOST VALUE</text></g>
      <g className="control-node"><circle cx="220" cy="130" r="28"/><path d="M209 130l8 8 16-18" /></g>
      <text className="diagram-label" x="57" y="46">PAID LEADS</text>
      <text className="diagram-label right" x="405" y="89" textAnchor="end">PROFITABLE SALES</text>
    </svg>
  );
}

function SocialProof({ onStart, cta }: { onStart: () => void; cta: string }) {
  return (
    <section className="social-proof-section" aria-labelledby="proof-title">
      <div className="proof-heading">
        <p className="eyebrow centred"><span/> REAL RESULTS. REAL CLIENTS. REAL SALES WINS. <span/></p>
        <h2 id="proof-title">Don’t take our word for it. See the results for yourself.</h2>
        <p>Real lessons and outcomes from home improvement sales conversations.</p>
      </div>
      <div className="video-proof-list">
        {proofCards.map((card, index) => (
          <article className="video-proof-card" key={card.title}>
            <div className="proof-video-shell">
              <span className="proof-video-number">{String(index + 1).padStart(2, '0')}</span>
              <video controls playsInline preload="metadata" poster={card.poster} aria-label={card.title}>
                <source src={card.video} type="video/mp4" />
                Your browser does not support embedded video.
              </video>
            </div>
            <div className="proof-card-copy">
              <p className="proof-kicker">CLIENT RESULT</p>
              <h3>{card.title}</h3>
              <p>{card.intro}</p>
              <h4>{card.subheading}</h4>
              <ul>
                {card.points.map(([label, copy]) => <li key={label}><Check size={16}/><span><strong>{label}:</strong> {copy}</span></li>)}
              </ul>
              <p className="proof-close">{card.close}</p>
            </div>
          </article>
        ))}
      </div>
      <div className="proof-footer">
        <p>Trusted by conservatory roof installers, window fitters, extension builders, solar companies, landscapers and roofers.</p>
        <button className="primary-cta" onClick={onStart}>{cta} <ArrowRight size={19}/></button>
        <small>Results vary. Individual outcomes depend on market conditions, implementation and individual circumstances. Testimonials reflect individual experiences and are not typical results.</small>
      </div>
    </section>
  );
}

function QuestionVisual({ visual, selected }: { visual: string; selected?: string }) {
  const Icon = visualMap[visual] || Target;
  const closeCount = selected ? Number(selected.split('-')[0]) || 0 : 0;
  return (
    <div className={`question-visual visual-${visual}`} aria-hidden="true">
      <svg viewBox="0 0 220 220" className="orbit-svg">
        <circle cx="110" cy="110" r="82" className="orbit-ring" />
        <circle cx="110" cy="110" r="61" className="orbit-ring inner" />
        <path d="M31 110a79 79 0 0 1 158 0" className="orbit-accent" />
        {[0,1,2,3,4,5,6].map(i => <circle key={i} cx={110 + 82 * Math.cos((i * 51 - 90) * Math.PI / 180)} cy={110 + 82 * Math.sin((i * 51 - 90) * Math.PI / 180)} r="4" className="orbit-dot" />)}
      </svg>
      <div className="visual-core"><Icon size={44} strokeWidth={1.55} /></div>
      {visual === 'gauge' && <div className="gauge-count"><strong>{closeCount || '—'}</strong><span>/ 10</span></div>}
      {visual === 'value' && <span className="visual-float float-one">£</span>}
      {visual === 'team' && <span className="visual-float float-two">+</span>}
      {visual === 'launch' && <span className="visual-spark spark-one" />}
    </div>
  );
}

function Progress({ current, total }: { current: number; total: number }) {
  const percent = Math.round((current / total) * 100);
  return (
    <div className="progress-wrap" aria-label={`Step ${current} of ${total}`}>
      <div className="progress-meta"><span>Sales Leak Assessment</span><strong>{percent}%</strong></div>
      <div className="progress-track"><span style={{ width: `${percent}%` }} /></div>
    </div>
  );
}

function isMultiSelect(question: (typeof homepageQuestions)[number]) {
  return 'multiple' in question && question.multiple === true;
}

function CalendarFact({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: string }) {
  return <div><Icon size={22}/><span><strong>{title}</strong>{children}</span></div>;
}

export default function Funnel({ preview, squeeze = false, heroArm, heroPreview = false }: {
  preview: boolean; squeeze?: boolean; heroArm?: HeroArm; heroPreview?: boolean;
}) {
  const reviewHero = heroArm === 'b';
  const questions = squeeze ? squeezeQuestions : homepageQuestions;
  const heroCta = reviewHero ? 'Request my pipeline review' : 'Find my sales leak';
  const [view, setView] = useState<View>(() => squeeze ? 'squeeze' : 'intro');
  const [questionIndex, setQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Partial<Answers>>({});
  const [contact, setContact] = useState<Contact>({ firstName: '', lastName: '', company: '', countryCode: '+44', countryIso: 'GB', phone: '', email: '', consent: true, marketing: false, website: '' });
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [advancing, setAdvancing] = useState(false);
  const [error, setError] = useState('');
  const [verificationPhone, setVerificationPhone] = useState('');
  const [verificationCode, setVerificationCode] = useState('');
  const phoneProof = useRef('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const calendarFrameRef = useRef<HTMLIFrameElement>(null);
  const phoneInputRef = useRef<IntlTelInputRef>(null);
  const submissionId = useRef('');
  const ghlContactId = useRef('');
  const ghlContactToken = useRef('');
  const emailCapture = useRef<{id:string;token:string;email:string;firstName:string;lastName:string}|null>(null);
  const latestAnswers = useRef<Partial<Answers>>({});
  const progressQueue = useRef<Promise<void>>(Promise.resolve());
  const attribution = useRef<Record<string, string>>({});
  const advanceTimer = useRef<number | null>(null);
  const heroCtaRef = useRef<HTMLButtonElement>(null);
  const squeezeSubmitRef = useRef<HTMLButtonElement>(null);
  const squeezeNameRef = useRef<HTMLInputElement>(null);
  const [showStickyCta, setShowStickyCta] = useState(false);
  const [draftReady, setDraftReady] = useState(false);
  const totalSteps = questions.length + (squeeze ? 2 : 3);
  const isContactStep = view === 'contact' || view === 'phone';
  const question = questions[questionIndex];
  const journey = squeeze ? 'squeeze' : 'homepage';
  const exposure = squeeze ? heroArm : view === 'intro' ? heroArm : undefined;
  const analyticsStep = view === 'quiz' ? question.id
    : ['name', 'company', 'contact', 'phone', 'phone-verify'].includes(view) ? view : undefined;
  useEffect(() => {
    if (draftReady && !preview) recordProgress(journey, 'session_start', undefined, exposure);
  }, [draftReady, journey, preview, exposure]);
  useEffect(() => {
    if (draftReady && !preview && analyticsStep) recordProgress(journey, 'question_view', analyticsStep);
  }, [analyticsStep, draftReady, journey, preview]);
  function answered(step: string) {
    if (!preview) recordProgress(journey, 'question_answer', step);
  }
  const selected = answers[question?.id];
  const quizProgressStep = squeeze ? questionIndex + 1 : questionIndex < 2 ? questionIndex + 1 : questionIndex + 3;

  useEffect(() => {
    if (heroPreview) return;
    const params = new URLSearchParams(location.search);
    const candidate = params.get('pb_submission_id') || params.get('submission_id') || '';
    const validCandidate = SUBMISSION_ID_PATTERN.test(candidate) ? candidate : '';
    try {
      const storedId = localStorage.getItem(LEAD_ID_KEY) || '';
      const storedDraft = SUBMISSION_ID_PATTERN.test(storedId) ? JSON.parse(localStorage.getItem(`${ASSESSMENT_DRAFT_PREFIX}${storedId}`) || 'null') : null;
      const activeId = storedDraft?.funnel === (squeeze ? 'squeeze' : 'homepage')
        && storedDraft.view !== 'booking' && typeof storedDraft.savedAt === 'number'
        && Date.now() - storedDraft.savedAt < 30 * 86400000 ? storedId : '';
      submissionId.current = validCandidate || activeId || crypto.randomUUID();
      localStorage.setItem(LEAD_ID_KEY, submissionId.current);
      const draft = JSON.parse(localStorage.getItem(`${ASSESSMENT_DRAFT_PREFIX}${submissionId.current}`) || 'null');
      if (draft?.funnel === (squeeze ? 'squeeze' : 'homepage') && Date.now() - draft.savedAt < 30 * 86400000) {
        const validViews: View[] = squeeze ? ['squeeze', 'quiz', 'contact', 'phone', 'phone-verify', 'booking'] : ['intro', 'quiz', 'name', 'company', 'contact', 'phone-verify', 'booking'];
        if (validViews.includes(draft.view)) {
          if (draft.answers && typeof draft.answers === 'object') { setAnswers(draft.answers); latestAnswers.current = draft.answers; }
          if (draft.contact && typeof draft.contact === 'object') setContact(current => ({ ...current, ...draft.contact,
            phone: normaliseSavedPhone(String(draft.contact.phone || ''), String(draft.contact.countryCode || '+44')), website: '' }));
          if (Number.isInteger(draft.questionIndex)) setQuestionIndex(Math.max(0, Math.min(questions.length - 1, draft.questionIndex)));
          if (draft.view !== 'booking' || draft.result) {
            setView(draft.view === 'phone-verify' ? (squeeze ? 'squeeze' : 'contact') : draft.view);
            if (squeeze && draft.view !== 'booking') {
              const firstMissing = squeezeQuestions.findIndex(item => !draft.answers?.[item.id]);
              if (draft.quizOrder !== 'spend-after-close') {
                setQuestionIndex(Math.max(0, firstMissing));
                setView(firstMissing < 0 ? 'contact' : draft.view === 'squeeze' && !Object.keys(draft.answers || {}).length ? 'squeeze' : 'quiz');
              } else {
                const restoredIndex = squeezeQuestions.findIndex(item => item.id === draft.questionId);
                if (restoredIndex >= 0) setQuestionIndex(restoredIndex);
                if (draft.emailCapture?.id && draft.emailCapture?.token) emailCapture.current=draft.emailCapture;
                if (draft.view === 'phone-verify') setView(emailCapture.current ? 'phone' : 'contact');
                if (draft.view === 'phone' && !emailCapture.current) setView('contact');
              }
            }
            if (draft.result) setResult(draft.result);
          }
        }
      }
      const savedContact = JSON.parse(localStorage.getItem(`pb_ghl_contact_${submissionId.current}`) || 'null') as { contactId?: string; contactToken?: string } | null;
      ghlContactId.current = savedContact?.contactId || '';
      ghlContactToken.current = savedContact?.contactToken || '';
    } catch { submissionId.current = validCandidate || crypto.randomUUID(); }
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'fbclid', 'gclid']) {
      const value = params.get(key);
      if (value) attribution.current[key] = value.slice(0, 500);
    }
    attribution.current.landing_path = location.pathname;
    try { attribution.current.referrer = document.referrer ? new URL(document.referrer).origin : ''; } catch {}
    const resumeContactId = params.get('pb_contact_id') || '';
    const resumeToken = params.get('pb_resume_token') || '';
    if (validCandidate && resumeContactId && resumeToken && !preview) {
      void (async () => {
        try {
          const response = await fetch('/api/leads/progress', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'restore', id: validCandidate, contactId: resumeContactId, contactToken: resumeToken }),
          });
          if (!response.ok) throw new Error('Unable to restore assessment');
          const saved = await response.json();
          const restored = saved.answers as Partial<Answers>;
          latestAnswers.current = restored;
          setAnswers(restored);
          setContact(current => ({ ...current, firstName: saved.firstName || '', lastName: saved.lastName || '',
            email: saved.email || '', company: saved.company || '',
            phone: normaliseSavedPhone(String(saved.phone || '')), website: '' }));
          ghlContactId.current = resumeContactId;
          ghlContactToken.current = resumeToken;
          localStorage.setItem(`pb_ghl_contact_${validCandidate}`, JSON.stringify({ contactId: resumeContactId, contactToken: resumeToken }));
          const requested = params.get('pb_step') || '';
          const requestedIndex = questions.findIndex(item => item.id === requested);
          const firstUnanswered = questions.findIndex(item => !restored[item.id]);
          if (requested === 'booking' && firstUnanswered < 0) {
            setResult({ ...assess(restored as Answers), preview: false, route: 'training' });
            setView('booking');
          } else if (squeeze && firstUnanswered < 0) {
            setView('contact');
          } else {
            const index = firstUnanswered < 0 ? questions.length - 1 : requestedIndex < 0 ? firstUnanswered : Math.min(requestedIndex, firstUnanswered);
            setQuestionIndex(index);
            setView('quiz');
          }
        } catch (restoreError) {
          console.error('[assessment] restore failed', restoreError);
          setError('We could not reload your saved answers. Your progress on this device is still available.');
        } finally { setDraftReady(true); }
      })();
    } else setDraftReady(true);
    track('sales_leak_page_view');
  }, [preview, squeeze, heroPreview]);

  useEffect(() => {
    if (!draftReady || !submissionId.current) return;
    const step = view === 'quiz' ? questions[questionIndex].id : view;
    const url = new URL(location.href);
    url.searchParams.set('pb_submission_id', submissionId.current);
    url.searchParams.set('pb_step', step);
    history.replaceState(history.state, '', `${url.pathname}${url.search}${url.hash}`);
  }, [draftReady, questionIndex, view]);

  useEffect(() => {
    if (!draftReady || !submissionId.current) return;
    try {
      localStorage.setItem(`${ASSESSMENT_DRAFT_PREFIX}${submissionId.current}`, JSON.stringify({
        funnel: squeeze ? 'squeeze' : 'homepage', view, questionIndex, questionId:question.id, quizOrder:squeeze ? 'spend-after-close' : 'original', answers, emailCapture:emailCapture.current,
        contact: { ...contact, website: '' }, result, savedAt: Date.now(),
      }));
    } catch {}
  }, [answers, contact, draftReady, questionIndex, result, squeeze, view]);

  useEffect(() => () => {
    if (advanceTimer.current !== null) window.clearTimeout(advanceTimer.current);
  }, []);

  useEffect(() => {
    if (view === 'squeeze' && reviewHero) {
      const submit = squeezeSubmitRef.current;
      if (!submit) return;
      const update = () => setShowStickyCta(submit.getBoundingClientRect().bottom <= 0);
      update();
      window.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
      return () => {
        window.removeEventListener('scroll', update);
        window.removeEventListener('resize', update);
      };
    }
    if (squeeze || view !== 'intro' || !heroCtaRef.current) {
      setShowStickyCta(false);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setShowStickyCta(!entry.isIntersecting), { threshold: 0.2 });
    observer.observe(heroCtaRef.current);
    return () => observer.disconnect();
  }, [reviewHero, squeeze, view]);

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    headingRef.current?.focus({ preventScroll: true });
  }, [view, questionIndex]);

  const firstName = contact.firstName.trim();
  const lastName = contact.lastName.trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  const fullPhone = contact.phone;
  const phoneField = <div className="phone-input">
    <IntlTelInput
      ref={phoneInputRef}
      value={contact.phone}
      initialCountry="gb"
      countryOrder={['gb', 'us']}
      countrySearch
      separateDialCode
      allowedNumberTypes={null}
      loadUtils={() => import('intl-tel-input/utils')}
      classNames={{ container: 'international-phone-field' }}
      inputProps={{ required: true, autoComplete: 'tel', 'aria-label': 'Phone number' }}
      onChangeNumber={phone => setContact(current => current.phone === phone ? current : { ...current, phone })}
      onChangeCountry={iso => {
        const dialCode = phoneInputRef.current?.getInstance()?.getSelectedCountry()?.dialCode;
        setContact(current => ({ ...current, countryIso: iso.toUpperCase(), countryCode: dialCode ? `+${dialCode}` : current.countryCode }));
      }}
    />
    <small className="phone-country-label">{contact.countryIso === 'GB' ? 'UK' : contact.countryIso} · {contact.countryCode}</small>
  </div>;
  useEffect(() => {
    if (view !== 'squeeze' && view !== 'contact' && view !== 'phone') return;
    const input = phoneInputRef.current?.getInstance();
    void input?.promise.then(() => {
      const selected = input.getSelectedCountry();
      if (!selected?.dialCode) return;
      setContact(current => {
        const countryIso = selected.iso2.toUpperCase();
        const countryCode = `+${selected.dialCode}`;
        return current.countryIso === countryIso && current.countryCode === countryCode
          ? current : { ...current, countryIso, countryCode };
      });
    });
  }, [view, contact.phone]);
  const confirmedUrl = useMemo(() => {
    const params = new URLSearchParams({
      pb_submission_id: submissionId.current,
      first_name: firstName,
      last_name: lastName,
      email: contact.email,
      phone: fullPhone,
      company: contact.company,
    });
    return `/confirmed?${params.toString()}`;
  }, [contact.company, contact.email, fullPhone, firstName, lastName, view]);
  const calendarUrl = useMemo(() => {
    const next = new URL(BOOKING_CALENDAR_URL);
    next.searchParams.set('first_name', firstName);
    next.searchParams.set('last_name', lastName);
    next.searchParams.set('email', contact.email);
    next.searchParams.set('phone', fullPhone);
    next.searchParams.set('company', contact.company);
    next.searchParams.set('pb_submission_id', submissionId.current);
    return next.toString();
  }, [contact.company, contact.email, fullPhone, firstName, lastName, view]);

  useEffect(() => {
    if (view !== 'booking') return;
    const handleCalendarMessage = (event: MessageEvent) => {
      if (!['https://paul.7stepstosalesmastery.com', 'https://api.leadconnectorhq.com'].includes(event.origin)) return;
      const payload = typeof event.data === 'string' ? event.data : JSON.stringify(event.data ?? '');
      if (/(appointment|booking).*(booked|complete|confirmed|success)/i.test(payload)) {
        track('sales_leak_call_booked', { event_id: submissionId.current });
        trackSchedulePixel(submissionId.current);
        location.assign(confirmedUrl);
      }
    };
    window.addEventListener('message', handleCalendarMessage);
    return () => window.removeEventListener('message', handleCalendarMessage);
  }, [confirmedUrl, view]);

  const insight = useMemo(() => {
    const pain = answers.biggestCost;
    if (pain === 'ghosting') return 'The quote is not the end of the conversation. It is where earlier uncertainty becomes visible.';
    if (pain === 'more-quotes') return '“More quotes” is usually a symptom. The real decision gap appeared earlier in the conversation.';
    if (pain === 'price-objections' || pain === 'discounting') return 'Price feels heavy when the homeowner has not yet built enough certainty around value and outcome.';
    if (pain === 'inconsistent-team') return 'Consistency comes from a shared conversation structure—not asking every salesperson to improvise.';
    return 'Faster decisions begin with a clearer, better-controlled conversation before the quote is presented.';
  }, [answers.biggestCost]);

  function begin() {
    if (heroPreview && !squeeze) { location.assign('/'); return; }
    setQuestionIndex(0);
    setView('quiz');
    track('sales_leak_assessment_started');
  }

  function returnToSqueezeForm() {
    if (view === 'squeeze') { begin(); return; }
    squeezeNameRef.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
    squeezeNameRef.current?.focus({ preventScroll: true });
  }

  function saveName(event: FormEvent) {
    event.preventDefault();
    setError('');
    setView('company');
    answered('name');
    track('sales_leak_name_step_complete');
  }

  function saveCompany(event: FormEvent) {
    event.preventDefault();
    answered('company');
    setError('');
    setQuestionIndex(2);
    setView('quiz');
    track('sales_leak_company_step_complete');
  }

  async function validatedPhone() {
    const input = phoneInputRef.current?.getInstance();
    if (!input) { setError('Phone input is still loading. Please try again.'); return null; }
    await input.promise;
    if (!input.isValidNumber()) {
      const reason = input.getValidationError();
      setError(reason === 'TOO_SHORT' ? 'That phone number is too short for the selected country.'
        : reason === 'TOO_LONG' ? 'That phone number is too long for the selected country.'
        : 'Enter a valid phone number for the selected country.');
      phoneInputRef.current?.getInput()?.focus();
      return null;
    }
    return input.getNumber();
  }

  async function saveEmailDetails(event: FormEvent) {
    event.preventDefault();
    if (heroPreview) {setError('Open the live assessment to submit your details.');return;}
    setError('');
    setBusy(true);
    try {
      if (!preview) {
        const response=await fetch('/api/leads/email',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:submissionId.current,firstName,lastName,email:contact.email,consent:contact.consent,website:contact.website,answers})});
        const data=await response.json();
        if (!response.ok) throw new Error(data.error || 'We couldn’t save your details. Please try again.');
        if (!data.preview) {
          emailCapture.current={id:data.emailContactId,token:data.emailContactToken,email:contact.email,firstName,lastName};
          trackLeadOnce(submissionId.current,'Sales Leak Squeeze Page');
        }
      }
      // Changing email identity requires a fresh verified contact at the phone step.
      ghlContactId.current='';
      ghlContactToken.current='';
      try {localStorage.removeItem(`pb_ghl_contact_${submissionId.current}`);} catch {}
      answered('contact');
      setView('phone');
    } catch (caught) {setError(caught instanceof Error?caught.message:'We couldn’t save your details. Please try again.');}
    finally {setBusy(false);}
  }

  async function saveSqueeze(event: FormEvent) {
    event.preventDefault();
    if (heroPreview) { setError('This preview is for review. Open the live assessment to submit your details.'); return; }
    setError('');
    const phone = await validatedPhone();
    if (!phone) return;
    setContact(current => ({ ...current, phone }));
    if (await requestPhoneCode(phone)) return;
    await saveSqueezeDetails(phone);
  }

  async function saveSqueezeDetails(phone: string, proof = '') {
    if (!preview && !ghlContactId.current) {
      setBusy(true);
      try {
        const response = await fetch('/api/leads/contact', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: submissionId.current, name: fullName, firstName,lastName,email: contact.email, phone, phoneProof: proof, consent: contact.consent, marketing: false, website: contact.website, answers,
            emailContactId:emailCapture.current?.id,emailContactToken:emailCapture.current?.token }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'We couldn’t save your contact details. Please try again.');
        ghlContactId.current = data.contactId;
        ghlContactToken.current = data.contactToken;
        try { localStorage.setItem(`pb_ghl_contact_${submissionId.current}`, JSON.stringify({ contactId: data.contactId, contactToken: data.contactToken })); } catch {}
        if (!data.preview) trackLeadOnce(submissionId.current, 'Sales Leak Squeeze Page');
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
        return;
      } finally {
        setBusy(false);
      }
    }
    answered('phone');
    track('sales_leak_squeeze_details_complete');
    await submit(phone, proof);
  }

  async function saveContact(event: FormEvent) {
    event.preventDefault();
    setError('');
    const phone = await validatedPhone();
    if (!phone) return;
    setContact(current => ({ ...current, phone }));
    track('sales_leak_contact_step_complete');
    if (await requestPhoneCode(phone)) return;
    await submit(phone);
  }

  async function requestPhoneCode(phone: string): Promise<boolean> {
    if (preview) return false;
    setBusy(true);
    try {
      const response = await fetch('/api/phone-verification/start', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: submissionId.current, phone }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'We couldn’t send the code. Please try again.');
      if (!data.enabled) return false;
      phoneProof.current = '';
      setVerificationPhone(phone);
      setVerificationCode('');
      answered(squeeze ? 'phone' : 'contact');
      setView('phone-verify');
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We couldn’t send the code. Please try again.');
      return true;
    } finally { setBusy(false); }
  }

  async function verifyPhoneCode(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      if (!phoneProof.current) {
        const response = await fetch('/api/phone-verification/check', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: submissionId.current, phone: verificationPhone, code: verificationCode.trim() }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'That code could not be checked. Please try again.');
        phoneProof.current = data.proof;
        answered('phone-verify');
      }
      if (squeeze) await saveSqueezeDetails(verificationPhone, phoneProof.current);
      else await submit(verificationPhone, phoneProof.current);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We couldn’t check the code. Please try again.');
    } finally { setBusy(false); }
  }

  async function resendPhoneCode() {
    setError('');
    phoneProof.current = '';
    await requestPhoneCode(verificationPhone);
  }

  function selectAnswer(id: QuestionId, value: string) {
    if (advancing) return;
    latestAnswers.current = { ...latestAnswers.current, [id]: value };
    setAnswers(current => ({ ...current, [id]: value }));
    track('sales_leak_answer', { question: id, answer: value });
    if (!isMultiSelect(question)) {
      setAdvancing(true);
      advanceTimer.current = window.setTimeout(() => {
        advanceQuestion();
        setAdvancing(false);
        advanceTimer.current = null;
      }, 180);
    }
  }

  function advanceQuestion() {
    answered(question.id);
    setError('');
    const nextStep = questionIndex < questions.length - 1 ? questions[questionIndex + 1].id : 'contact';
    if (ghlContactId.current && ghlContactToken.current && !preview) {
      const payload = { action: 'update', id: submissionId.current, contactId: ghlContactId.current,
        contactToken: ghlContactToken.current, step: nextStep, answers: latestAnswers.current };
      progressQueue.current = progressQueue.current.catch(() => {}).then(async () => {
        const response = await fetch('/api/leads/progress', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), keepalive: true,
        });
        if (!response.ok) throw new Error(`Progress save status ${response.status}`);
      });
      void progressQueue.current.catch(error => console.error('[assessment] progress save failed', error));
    }
    if (questionIndex < questions.length - 1) {
      if (!squeeze && questionIndex === 1) {
        setView('name');
        track('sales_leak_first_questions_complete');
        return;
      }
      setQuestionIndex(current => current + 1);
      track('sales_leak_step_complete', { step: questionIndex + 1 });
      return;
    }
    track('sales_leak_questions_complete');
    setView('contact');
  }

  function continueQuiz() {
    if (!selected) return;
    advanceQuestion();
  }

  async function submit(phone = fullPhone, proof = '') {
    setBusy(true);
    try {
      await progressQueue.current.catch(() => {});
      const response = await fetch('/api/leads', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: submissionId.current, answers, ...contact, name: fullName, phone, phoneProof: proof, marketing: false, contactId: ghlContactId.current || undefined, contactToken: ghlContactToken.current || undefined, attribution: attribution.current }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'We couldn’t prepare your result. Please try again.');
      setResult(data);
      if (!preview && !data.preview) {
        if (!squeeze) answered('contact');
        recordProgress(journey, 'funnel_complete');
      }
      setView('booking');
      track(data.preview ? 'sales_leak_preview_complete' : 'sales_leak_submitted', { tier: data.tier, event_id: submissionId.current });
      if (!data.preview && !squeeze) trackLeadOnce(submissionId.current, 'Sales Leak Assessment');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function handleCalendarLoad() {
    try {
      const framePath = calendarFrameRef.current?.contentWindow?.location.pathname;
      if (framePath === '/confirmed') location.assign(confirmedUrl);
    } catch {
      // The calendar is cross-origin until its confirmation redirect reaches this site.
    }
  }

  function back() {
    setError('');
    if (view === 'phone-verify') { phoneProof.current = ''; setView(squeeze ? 'phone' : 'contact'); }
    else if (view === 'phone') setView('contact');
    else if (view === 'name') { setQuestionIndex(1); setView('quiz'); }
    else if (view === 'company') setView('name');
    else if (view === 'quiz' && questionIndex === 0) setView(squeeze ? 'squeeze' : 'intro');
    else if (view === 'quiz' && !squeeze && questionIndex === 2) setView('company');
    else if (view === 'quiz') setQuestionIndex(current => Math.max(0, current - 1));
    else if (view === 'contact') {
      setQuestionIndex(questions.length - 1);
      setView('quiz');
    }
  }

  return (
    <main className={squeeze && (view === 'squeeze' || isContactStep) ? 'site-shell squeeze-entry-page' : 'site-shell'}>
      {preview && <div className="preview-note"><ShieldCheck size={14}/> Safe preview — details are validated but not stored or sent.</div>}
      <header className="topbar"><Brand /><div className="header-trust"><ShieldCheck size={16}/><span>Private business assessment</span></div></header>
      <div className="calendar-preload" aria-hidden="true">
        <iframe src={BOOKING_CALENDAR_URL} allow="payment" scrolling="no" loading="eager" tabIndex={-1} title="Preloading Paul Broome’s booking calendar" id="paul-broome-calendar-preload"/>
      </div>
      <Script src={BOOKING_EMBED_SCRIPT} strategy="afterInteractive"/>

      {view === 'intro' && (
        <>
        <section className={reviewHero ? 'hero-screen review-hero' : 'hero-screen'}>
          <div className="hero-copy">
            <div className="eyebrow"><span /> FOR UK HOME IMPROVEMENT BUSINESS OWNERS</div>
            <h1 ref={headingRef} tabIndex={-1}>{reviewHero ? <>Get your bespoke sales pipeline review with <em>Paul Broome.</em></> : <>Are You Making This <em>£660K</em> Sales Mistake?</>}</h1>
            <p className="hero-lead">{reviewHero ? 'You’ve got enquiries coming in and quotes going out. Which jobs are slipping away? Take the two-minute assessment, then book a call with Paul to pinpoint where homeowners go quiet and what your team can change to win more of the work you already quote.' : 'Most home improvement businesses lose deals without even realising why. This short assessment reveals the moment sales go wrong—and how to regain control starting today.'}</p>
            <button ref={heroCtaRef} className="primary-cta hero-cta" onClick={begin}>{heroCta} <ArrowRight size={20}/></button>
            <div className="microcopy"><Clock3 size={15}/><span>Takes around 2 minutes</span><i/><LockKeyhole size={15}/><span>Your answers stay private</span></div>
            {!reviewHero && <div className="proof-row">
              <div><strong>43+</strong><span>years in direct sales</span></div>
              <div><strong>4,500+</strong><span>deals closed</span></div>
              <div><strong>100%</strong><span>home improvement focus</span></div>
            </div>}
          </div>
          {reviewHero ? <figure className="review-portrait">
            <div className="review-photo"><Image src="/paul-pipeline-review.webp" alt="Paul Broome, home improvement sales coach" fill sizes="(max-width: 900px) 92vw, 480px" priority /></div>
            <figcaption><strong>Paul Broome</strong><span>Home improvement sales coach</span>
              <dl><div><dt>43+</dt><dd>years in direct sales</dd></div><div><dt>4,500+</dt><dd>deals closed</dd></div></dl>
            </figcaption>
          </figure> : <div className="hero-visual">
            <div className="portrait-wrap"><Image src={PAUL_IMAGE_URL} alt="Paul Broome, home improvement sales coach" fill sizes="(max-width: 900px) 100vw, 45vw" priority /></div>
            <RevenueLeakGraphic />
            <div className="expert-chip"><span className="pulse"/><div><strong>Paul Broome</strong><small>Home Improvement Sales Coach</small></div></div>
            <div className="calc-chip"><span>THE £660K EXAMPLE</span><strong>5 missed £11K jobs × 12 months</strong><small>Illustrative revenue leakage—not a promise of results.</small></div>
          </div>}
        </section>
        <SocialProof onStart={begin} cta={heroCta}/>
        </>
      )}

      {view === 'intro' && showStickyCta && (
        <button className="primary-cta sticky-sales-cta" onClick={begin}>{heroCta} <ArrowRight size={19}/></button>
      )}

      {squeeze && (view === 'squeeze' || isContactStep) && (
        <>
        <section className={reviewHero ? 'assessment-shell squeeze-shell squeeze-review' : 'assessment-shell squeeze-shell'}>
          <Progress current={view === 'contact' ? totalSteps-1 : view === 'phone' ? totalSteps : 0} total={totalSteps}/>
          <div className="split-card details-layout">
            {reviewHero ? <aside className="squeeze-coach">
              <Image src="/paul-pipeline-review.webp" alt="Paul Broome" width={510} height={510} sizes="(max-width:900px) 88px, 38vw" priority />
              <div><h2>Paul Broome</h2><p>Home improvement sales coach</p>
                <dl><div><dt>43+</dt><dd>years in direct sales</dd></div><div><dt>4,500+</dt><dd>deals closed</dd></div></dl>
              </div>
            </aside> : <aside className="context-panel">
              <div className="mini-visual"><RevenueLeakGraphic /></div>
              <p className="step-label">Private sales assessment</p>
              <h2>Find the leak costing your business sales.</h2>
              <p>{isContactStep ? 'Paul can use your answers to identify where your sales conversations may be losing value.' : 'Take the short assessment to reveal where your sales conversations may be losing value.'}</p>
              <div className="secure-note"><LockKeyhole size={17}/><span>Your details stay private. No spam or hard sell.</span></div>
            </aside>}
            <div className="form-panel">
              <div className="squeeze-intro">
              <p className="eyebrow compact"><span/> {isContactStep ? 'YOUR PERSONALISED ANALYSIS' : reviewHero ? 'FOR UK HOME IMPROVEMENT BUSINESSES' : 'START YOUR ASSESSMENT'}</p>
              <h1 ref={headingRef} tabIndex={-1}>{view === 'phone' ? 'What’s the best number to reach you?' : view === 'contact' ? 'Where should we send your personalised sales analysis?' : reviewHero ? <>Turn more of your quotes into <em>signed jobs.</em></> : 'How well are you converting the leads you already have?'}</h1>
              </div>
              {isContactStep ? <p className="squeeze-lead">{view === 'phone' ? 'Your name and email have been saved. Add your phone number to finish. We may send a code to verify it.' : 'Enter your details so Paul can follow up with feedback on your answers, sent directly to you.'}</p> : reviewHero ? <div className="squeeze-lead squeeze-review-copy">
                <p>Take the two-minute sales assessment to identify bottlenecks in your sales process.</p>
                <p>See what you could improve to increase the cash you collect each month, without increasing your ad spend.</p>
              </div> : <p className="squeeze-lead">Take this short assessment informed by Paul Broome’s 43+ years in home improvement sales and more than 4,000 deals personally closed.</p>}
              {view === 'squeeze' ? <div className="squeeze-start">
                <button ref={squeezeSubmitRef} className="primary-cta" type="button" onClick={begin}>Start my assessment <ArrowRight size={19}/></button>
                <p className="microcopy"><Clock3 size={15}/> Around 2 minutes</p>
              </div> : <form className="details-form squeeze-form" onSubmit={view === 'contact' ? saveEmailDetails : saveSqueeze}>
                {view === 'contact' ? <>
                <label><span>First name *</span><input ref={squeezeNameRef} required minLength={2} autoFocus={!reviewHero} autoComplete="given-name" value={contact.firstName} onChange={e => setContact({...contact, firstName:e.target.value})} placeholder="e.g. David" /></label>
                <label><span>Last name *</span><input required minLength={2} autoComplete="family-name" value={contact.lastName} onChange={e => setContact({...contact, lastName:e.target.value})} placeholder="e.g. Smith" /></label>
                <label className="email-step-field"><span>Email *</span><input required type="email" autoComplete="email" value={contact.email} onChange={e => setContact({...contact, email:e.target.value})} placeholder="you@company.co.uk" /></label>
                </> : <label className="phone-step-field"><span>Phone *</span>{phoneField}</label>}
                <label className="honey" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={contact.website} onChange={e => setContact({...contact, website:e.target.value})}/></label>
                {error && <p className="form-error" role="alert">{error}</p>}
                <button ref={squeezeSubmitRef} className="primary-cta" type="submit" disabled={busy}>{busy ? 'Saving your details…' : <>{view === 'contact' ? 'Save my details and continue' : 'Finish my assessment'} <ArrowRight size={19}/></>}</button>
                {view === 'contact' && <label className="check-row"><input required type="checkbox" checked={contact.consent} onChange={e => setContact({...contact, consent:e.target.checked})}/><span>Paul Broome Sales Mastery may contact me about my assessment and enquiry.</span></label>}
              </form>}
              {isContactStep && <button type="button" className="back-link" onClick={back} disabled={busy}><ArrowLeft size={17}/> {view === 'phone' ? 'Back to my email details' : 'Back to my answers'}</button>}
            </div>
          </div>
        </section>
        {reviewHero && view === 'squeeze' && <SocialProof cta="Start my assessment" onStart={returnToSqueezeForm} />}
        {reviewHero && view === 'squeeze' && showStickyCta && <button type="button" className="primary-cta sticky-sales-cta squeeze-sticky-cta" onClick={returnToSqueezeForm}>
          Start my sales assessment <ArrowRight size={19} aria-hidden="true"/>
        </button>}
        {heroPreview && <a className="squeeze-live-link" href="/squeeze">Open the live assessment</a>}
        </>
      )}

      {view === 'phone-verify' && (
        <section className="assessment-shell">
          <Progress current={totalSteps} total={totalSteps}/>
          <div className="split-card details-layout">
            <aside className="context-panel">
              <div className="mini-visual"><RevenueLeakGraphic /></div>
              <p className="step-label">One quick check</p>
              <h2>Keep your assessment connected to you.</h2>
              <p>We’ll check your number before adding it to your contact details and continuing.</p>
              <div className="secure-note"><LockKeyhole size={17}/><span>Your code is only used to verify this phone number.</span></div>
            </aside>
            <div className="form-panel">
              <p className="eyebrow compact"><span/> VERIFY YOUR PHONE</p>
              <h1 ref={headingRef} tabIndex={-1}>Enter the code we sent you.</h1>
              <p className="squeeze-lead">We sent a text message to <strong>{verificationPhone}</strong>. Enter the code to continue.</p>
              <form className="details-form single-field-form" onSubmit={verifyPhoneCode}>
                <label><span>SMS code *</span><input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{4,10}" maxLength={10} value={verificationCode} onChange={event => setVerificationCode(event.target.value.replace(/\D/g, ''))} placeholder="Enter your code" /></label>
                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="primary-cta" type="submit" disabled={busy}>{busy ? 'Checking…' : <>Verify and continue <ArrowRight size={19}/></>}</button>
              </form>
              <div className="verification-actions">
                <button className="verification-change-number" type="button" onClick={back} disabled={busy}><ArrowLeft size={17}/> Change phone number</button>
                <button className="back-link" type="button" onClick={() => { void resendPhoneCode(); }} disabled={busy}>Send a new code</button>
              </div>
            </div>
          </div>
        </section>
      )}

      {view === 'name' && (
        <section className="assessment-shell">
          <Progress current={3} total={totalSteps}/>
          <div className="split-card details-layout">
            <aside className="context-panel">
              <div className="mini-visual"><RevenueLeakGraphic /></div>
              <p className="step-label">Make it personal</p>
              <h2>Now let’s make your assessment relevant to you.</h2>
              <p>We’ll use your first name to personalise the experience as you uncover where sales may be slipping away.</p>
              <div className="secure-note"><LockKeyhole size={17}/><span>No spam. No hard sell. Just practical sales insight.</span></div>
            </aside>
            <div className="form-panel">
              <p className="eyebrow compact"><span/> ABOUT YOU</p>
              <h1 ref={headingRef} tabIndex={-1}>What’s your first name?</h1>
              <form className="details-form single-field-form" onSubmit={saveName}>
                <label><span>First name *</span><input required minLength={2} autoFocus autoComplete="given-name" value={contact.firstName} onChange={e => setContact({...contact, firstName:e.target.value})} placeholder="e.g. David" /></label>
                <label><span>Last name *</span><input required minLength={2} autoComplete="family-name" value={contact.lastName} onChange={e => setContact({...contact, lastName:e.target.value})} placeholder="e.g. Smith" /></label>
                <button className="primary-cta" type="submit">Continue <ArrowRight size={19}/></button>
              </form>
              <button className="back-link" onClick={back}><ArrowLeft size={16}/> Back</button>
            </div>
          </div>
        </section>
      )}

      {view === 'company' && (
        <section className="assessment-shell">
          <Progress current={4} total={totalSteps}/>
          <div className="split-card details-layout">
            <aside className="context-panel">
              <div className="mini-visual"><RevenueLeakGraphic /></div>
              <p className="step-label">Your business</p>
              <h2>Every sales process has its own pressure points.</h2>
              <p>Your company name helps make the assessment feel relevant to the business you’re building.</p>
              <div className="secure-note"><Building2 size={17}/><span>Built for UK home improvement business owners.</span></div>
            </aside>
            <div className="form-panel">
              <p className="eyebrow compact"><span/> ABOUT YOUR BUSINESS</p>
              <h1 ref={headingRef} tabIndex={-1}>{firstName ? `Thanks, ${firstName}. What’s your company called?` : 'What’s your company called?'}</h1>
              <form className="details-form single-field-form" onSubmit={saveCompany}>
                <label><span>Company name *</span><input required minLength={2} autoFocus autoComplete="organization" value={contact.company} onChange={e => setContact({...contact, company:e.target.value})} placeholder="e.g. Smith Roofing Ltd" /></label>
                <button className="primary-cta" type="submit">Continue <ArrowRight size={19}/></button>
              </form>
              <button className="back-link" onClick={back}><ArrowLeft size={16}/> Back</button>
            </div>
          </div>
        </section>
      )}

      {view === 'quiz' && question && (
        <section className="assessment-shell">
          <Progress current={quizProgressStep} total={totalSteps}/>
          <div className="split-card quiz-layout">
            <aside className="visual-panel">
              <div className="question-number">{String(questionIndex + 1).padStart(2, '0')}<span>/ {questions.length}</span></div>
              <QuestionVisual visual={question.visual} selected={selected}/>
              <div className="visual-caption"><Sparkles size={15}/><span>Small changes in sales conversion can create an outsized commercial impact.</span></div>
            </aside>
            <div className="question-panel">
              <p className="eyebrow compact"><span/> {question.eyebrow.toUpperCase()}</p>
              <h1 ref={headingRef} tabIndex={-1}>{question.question}</h1>
              <div className="mobile-question-visual" aria-hidden="true"><QuestionVisual visual={question.visual} selected={selected}/></div>
              <p className="question-hint">{question.hint}</p>
              <div className={`option-grid ${question.options.length >= 7 ? 'dense' : ''}`} role="radiogroup" aria-label={question.question}>
                {question.options.map(option => {
                  const Icon = iconMap[option.icon] || Check;
                  const isSelected = selected === option.value;
                  return (
                    <button key={option.value} type="button" role="radio" aria-checked={isSelected} disabled={advancing} className={`option-card ${isSelected ? 'selected' : ''}`} onClick={() => selectAnswer(question.id, option.value)}>
                      <span className="option-icon"><Icon size={21} strokeWidth={1.8}/></span>
                      <span className="option-copy"><strong>{option.label}</strong>{'note' in option && option.note && <small>{option.note}</small>}</span>
                      <span className="option-check">{isSelected ? <Check size={17}/> : <ChevronRight size={17}/>}</span>
                    </button>
                  );
                })}
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="question-actions">
                <button className="back-link" onClick={back} disabled={advancing}><ArrowLeft size={16}/> Back</button>
                {isMultiSelect(question) ? (
                  <button className="primary-cta next-cta" onClick={continueQuiz} disabled={!selected || busy}>Continue <ArrowRight size={19}/></button>
                ) : (
                  <span className="auto-advance-note">Choose an answer to continue</span>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {view === 'contact' && !squeeze && (
        <section className="assessment-shell">
          <Progress current={totalSteps} total={totalSteps}/>
          <div className="split-card details-layout">
            <aside className="context-panel">
              <div className="mini-visual"><RevenueLeakGraphic /></div>
              <p className="step-label">Your result is ready</p>
              <h2>Where should we send your sales leak snapshot?</h2>
              <p>Add your best email and phone number to unlock your result and Paul’s short training.</p>
              <div className="secure-note"><LockKeyhole size={17}/><span>Your details stay private and secure.</span></div>
            </aside>
            <div className="form-panel">
              <p className="eyebrow compact"><span/> FINAL STEP</p>
              <h1 ref={headingRef} tabIndex={-1}>See where {contact.company || 'your business'} is losing sales.</h1>
              <form className="details-form" onSubmit={saveContact}>
                <label><span>Email *</span><input required type="email" autoFocus autoComplete="email" value={contact.email} onChange={e => setContact({...contact, email:e.target.value})} placeholder="e.g. david@company.co.uk" /></label>
                <label><span>Phone *</span>{phoneField}</label>
                <label className="honey" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={contact.website} onChange={e => setContact({...contact, website:e.target.value})}/></label>
                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="primary-cta" type="submit" disabled={busy}>{busy ? 'Preparing your result…' : 'YES! I WANT TO FIX MY CLOSE RATE'}{!busy && <ArrowRight size={19}/>}</button>
                <label className="check-row"><input required type="checkbox" checked={contact.consent} onChange={e => setContact({...contact, consent:e.target.checked})}/><span>Paul Broome Sales Mastery may contact me about my assessment and enquiry.</span></label>
              </form>
              <button className="back-link" onClick={back} disabled={busy}><ArrowLeft size={16}/> Back</button>
            </div>
          </div>
        </section>
      )}

      {view === 'booking' && result && (
        <section className="booking-shell" aria-label="Book your free sales strategy call">
          <div className="booking-result-strip">
            <div className="complete-mark"><Check size={24}/></div>
            <div><span>ASSESSMENT COMPLETE</span><strong>{firstName ? `${firstName}, your` : 'Your'} sales leak has been identified.</strong><p>{insight}</p></div>
          </div>
          <div className="booking-calendar">
            <aside className="booking-calendar__intro">
              <p className="booking-calendar__eyebrow"><span/> FREE STRATEGY CALL</p>
              <h1 ref={headingRef} tabIndex={-1}>Choose a time to talk with <em>Paul.</em></h1>
              <p className="booking-calendar__copy">A confidential conversation to pinpoint where sales are leaking, what to fix first and whether the 7 Steps to Sales Mastery is right for {contact.company || 'your business'}.</p>
              <div className="booking-calendar__facts">
                <CalendarFact icon={Clock3} title="60 minutes">A focused sales strategy session</CalendarFact>
                <CalendarFact icon={Video} title="Online with Paul">Joining details sent after booking</CalendarFact>
                <CalendarFact icon={Globe2} title="Your local time">Timezone handled by the calendar</CalendarFact>
              </div>
              <div className="booking-calendar__reassurance"><Check size={20}/><span>No obligation. Clear, practical next steps for your close rate.</span></div>
            </aside>
            <div className="booking-calendar__panel">
              <div className="booking-calendar__head">
                <div><span className="booking-calendar__step">01</span><div><strong>Choose your date and time</strong><small>Live availability</small></div></div>
                <span className="booking-calendar__live"><i/> LIVE</span>
              </div>
              <div className="booking-calendar__embed">
                <iframe id="bkrsE26sQmcKSfOkvrys_1789522029137" ref={calendarFrameRef} className="calendar-frame" src={calendarUrl} allow="payment" title="Choose a strategy call time with Paul Broome" scrolling="no" loading="eager" onLoad={handleCalendarLoad}/>
              </div>
              <div className="booking-calendar__after">
                <a className="booking-calendar__external" href={calendarUrl} target="_blank" rel="noreferrer">Open calendar in a new tab <ExternalLink size={14}/></a>
                <a className="booking-calendar__booked" href={confirmedUrl} onClick={() => trackSchedulePixel(submissionId.current)}>Already booked? Complete your call diagnostic <ArrowRight size={15}/></a>
              </div>
              {result.preview && <p className="preview-result">Preview mode: your assessment was not stored or sent.</p>}
            </div>
          </div>
        </section>
      )}

      <footer className="site-footer"><span>© 2026 Paul Broome Sales Mastery</span><span>Specialist sales coaching for UK home improvement businesses</span></footer>
    </main>
  );
}
