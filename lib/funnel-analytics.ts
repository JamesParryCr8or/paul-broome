import { diagnosticFieldLabels } from './diagnostic';
import { questions, squeezeQuestions } from './quiz';

export const journeys = { homepage: 'Homepage assessment', squeeze: 'Squeeze-page assessment', diagnostic: 'Post-booking diagnostic' };
export const reportJourneys = { squeeze: journeys.squeeze, diagnostic: journeys.diagnostic };
export type Journey = keyof typeof journeys;
export type AnalyticsEvent = 'session_start' | 'question_view' | 'question_answer' | 'funnel_complete';

const quiz = questions.map(q => ({ id: q.id as string, label: q.question }));
const contact = { id: 'contact', label: 'Contact details' };
const verify = { id: 'phone-verify', label: 'SMS verification (when required)' };
export const steps = {
  homepage: [...quiz.slice(0, 2), { id: 'name', label: 'Your name' }, { id: 'company', label: 'Company name' }, ...quiz.slice(2), contact, verify],
  squeeze: [...squeezeQuestions.map(q => ({id:q.id as string,label:q.question})), {id:'contact',label:'First name, last name and email'}, {id:'phone',label:'Phone number'}, verify],
  diagnostic: Object.entries(diagnosticFieldLabels).filter(([id]) => id !== 'lostReasonOther').map(([id, label]) => ({ id, label })),
};
