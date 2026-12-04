import postgres from 'postgres';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { assess, label, squeezeQuestions, type Lead, type Answers, type QuestionId } from './quiz';
import { diagnosticFieldLabels, diagnosticRawValue, diagnosticValue, type DiagnosticAnswers, type DiagnosticSave } from './diagnostic';
import { assessmentGhlFields, diagnosticGhlFields } from './ghl-fields';
import { answersFromGhlFields, assessmentResumeUrl, formUrlFieldId } from './assessment-resume';
let client: ReturnType<typeof postgres> | undefined;
const assessmentWorkflowId = '1666b6d0-8721-40fc-afe5-cebccaa39dde';
const contactWorkflowId = '89d5d11d-7b0d-4ed3-82ba-10740a1ae8d2';
const diagnosticWorkflowId = '2d5ea5b0-50dc-4613-89ab-b99f2b80b3e1';
const funnelTag = 'cr8or_ai_funnel';
export function db() { if (!process.env.DATABASE_URL)
    throw new Error('Database is not configured'); return client ||= postgres(process.env.DATABASE_URL, { max: 1, idle_timeout: 20, connect_timeout: 10, prepare: false }); }
export function publicNextStep() { const raw = process.env.NEXT_STEP_URL; if (!raw) return undefined; try {
    const u = new URL(raw);
    return u.protocol === 'https:' ? u.toString() : undefined;
}
catch {
    return undefined;
} }
export function diagnosticResumeUrl(origin: string, contact: { id: string; name?: string; fullName?: string; email?: string; phone?: string; company?: string }) {
    const url = new URL('/confirmed', origin);
    const fullName = (contact.fullName || contact.name || '').trim();
    const names = fullName.split(/\s+/).filter(Boolean);
    url.searchParams.set('pb_submission_id', contact.id);
    if (names[0]) url.searchParams.set('first_name', names[0]);
    if (names.length > 1) url.searchParams.set('last_name', names.slice(1).join(' '));
    if (contact.email) url.searchParams.set('email', contact.email);
    if (contact.phone) url.searchParams.set('phone', contact.phone);
    if (contact.company) url.searchParams.set('company', contact.company);
    return url.toString();
}
export async function sendGhlWebhook(event: string, payload: Record<string, unknown>) {
    const raw = process.env.GHL_WEBHOOK;
    if (!raw) return false;
    let endpoint: URL;
    try { endpoint = new URL(raw); } catch { throw new Error('GHL webhook URL is invalid'); }
    if (endpoint.protocol !== 'https:') throw new Error('GHL webhook must use HTTPS');
    const response = await fetch(endpoint, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({event,event_id:String(payload.submission_id || payload.diagnostic_submission_id || ''),sent_at:new Date().toISOString(),location_id:process.env.GHL_LOCATION_ID,user_id:process.env.GHL_USER_ID,...payload}),
        signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`GHL webhook status ${response.status}`);
    return true;
}
function ghlToken() { return process.env.GHL_PRIVATE_ACCESS_TOKEN || process.env.GHL_PRIVATE_INTEGRATION_KEY; }
export function hasGhlDirectSync() { return Boolean(ghlToken() && process.env.GHL_LOCATION_ID); }
export function signGhlContactId(submissionId: string, contactId: string) {
    const secret = ghlToken();
    if (!secret) throw new Error('CRM not configured');
    return createHmac('sha256', secret).update(`${submissionId}:${contactId}`).digest('hex');
}
export function verifyGhlContactId(submissionId: string, contactId: string, signature: string) {
    if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
    try {
        const expected = Buffer.from(signGhlContactId(submissionId, contactId), 'hex');
        const provided = Buffer.from(signature, 'hex');
        return expected.length === provided.length && timingSafeEqual(expected, provided);
    } catch { return false; }
}
export function isTrustedRequestOrigin(request: Request) {
    const origin = request.headers.get('origin');
    if (!origin) return false;
    const trusted = new Set([new URL(request.url).origin]);
    if (process.env.APP_ORIGIN) {
        try { trusted.add(new URL(process.env.APP_ORIGIN).origin); } catch { /* Invalid optional configuration is ignored. */ }
    }
    return trusted.has(origin);
}
function customFields(values: Record<string,string>, fields: Record<string,string>) { return Object.entries(fields).filter(([key]) => values[key] !== undefined).map(([key,id]) => ({id,fieldValue:values[key]})); }
function leadNames(lead: Pick<Lead, 'name' | 'firstName' | 'lastName'>) {
    const firstName = lead.firstName?.trim();
    const lastName = lead.lastName?.trim();
    if (firstName || lastName) return { firstName: firstName || undefined, lastName: lastName || undefined };
    const names = lead.name.trim().split(/\s+/).filter(Boolean);
    return { firstName: names[0] || undefined, lastName: names.slice(1).join(' ') || undefined };
}
async function enrolGhlWorkflow(contactId: string, workflowId: string) {
    const token = ghlToken();
    // HighLevel requires an explicit numeric timezone offset for this field.
    const eventStartTime = new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/workflow/${workflowId}`, {
        method:'POST', headers:{Authorization:`Bearer ${token}`,Version:'v3','Content-Type':'application/json'},
        body:JSON.stringify({eventStartTime}), signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`CRM workflow status ${response.status}${body ? `: ${body.slice(0, 500)}` : ''}`);
    }
    const result = await response.json().catch(() => null);
    if (result?.succeeded === false) throw new Error('CRM workflow enrolment was declined');
    console.info('[ghl] workflow enrolment succeeded', { contactId, workflowId });
}
async function upsertGhl(name: string, email: string, phone: string, company: string | undefined, source: string, values: Record<string,string>, fields: Record<string,string>, identity?: {firstName:string;lastName:string}) {
    const token = ghlToken(); if (!token || !process.env.GHL_LOCATION_ID) throw new Error('CRM not configured');
    const names = leadNames({name,firstName:identity?.firstName,lastName:identity?.lastName});
    const response = await fetch('https://services.leadconnectorhq.com/contacts/upsert',{method:'POST',headers:{Authorization:`Bearer ${token}`,Version:'v3','Content-Type':'application/json'},body:JSON.stringify({locationId:process.env.GHL_LOCATION_ID,firstName:names.firstName,lastName:names.lastName,email:email||undefined,phone:phone||undefined,companyName:company||undefined,source,customFields:customFields(values,fields)}),signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error(`CRM status ${response.status}`);
    const contactId = (await response.json()).contact?.id as string | undefined;
    if (!contactId) throw new Error('CRM missing contact ID');
    return contactId;
}
async function updateGhl(contactId: string, lead: Pick<Lead,'name'|'email'|'phone'> & Partial<Pick<Lead,'firstName'|'lastName'|'company'>> & {answers:Partial<Answers>}) {
    const token = ghlToken();
    if (!token) throw new Error('CRM not configured');
    const names = leadNames(lead);
    const values = Object.fromEntries(Object.entries(lead.answers as Answers).map(([key,value])=>[key,label(key as QuestionId,value)]));
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${encodeURIComponent(contactId)}`, {
        method:'PUT', headers:{Authorization:`Bearer ${token}`,Version:'v3','Content-Type':'application/json'},
        body:JSON.stringify({firstName:names.firstName,lastName:names.lastName,email:lead.email,phone:lead.phone,companyName:lead.company||undefined,source:'Paul Broome Sales Leak Assessment',customFields:customFields(values,assessmentGhlFields)}),
        signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`CRM contact update status ${response.status}${body ? `: ${body.slice(0, 500)}` : ''}`);
    }
    console.info('[ghl] assessment contact updated', { contactId });
    return contactId;
}
export async function saveSqueezeEmailContact(contact: {name:string;firstName:string;lastName:string;email:string;answers:Partial<Answers>}) {
    const values = Object.fromEntries(Object.entries(contact.answers).filter((entry): entry is [string,string] => typeof entry[1]==='string')
      .map(([key,value]) => [key,label(key as QuestionId,value)]));
    const contactId = await upsertGhl(contact.name,contact.email,'',undefined,'Paul Broome Sales Leak Assessment',values,assessmentGhlFields,contact);
    await addGhlTag(contactId,'cr8or_ai_squeeze_page');
    return contactId;
}
export async function createSqueezeGhlContact(contact: {id:string;name:string;firstName?:string;lastName?:string;email:string;phone:string;answers?:Partial<Answers>}, origin: string, emailContactId?: string) {
    const contactId = emailContactId
      ? await updateGhl(emailContactId,{...contact,answers:contact.answers||{}})
      : await upsertGhl(contact.name,contact.email,contact.phone,undefined,'Paul Broome Sales Leak Assessment',{},assessmentGhlFields);
    await addGhlTag(contactId, 'cr8or_ai_squeeze_page');
    const answers = contact.answers || {};
    const next = squeezeQuestions.find(question => !answers[question.id]);
    await updateAssessmentProgress(contactId, contact.id, answers, next?.id || 'contact', origin, true);
    try {
        await enrolGhlWorkflow(contactId, contactWorkflowId);
    } catch (error) {
        console.error('[ghl] contact saved but contact workflow enrolment failed', {contactId,workflowId:contactWorkflowId,error:String(error)});
    }
    return contactId;
}
export async function updateAssessmentProgress(contactId: string, submissionId: string, answers: Partial<Answers>, step: string, origin: string, squeeze: boolean) {
    const token = ghlToken();
    if (!token) throw new Error('CRM not configured');
    const values = Object.fromEntries(Object.entries(answers).filter((entry): entry is [string,string] => typeof entry[1] === 'string').map(([key,value]) => [key,label(key as QuestionId,value)]));
    const resumeUrl = assessmentResumeUrl(origin, submissionId, step, contactId, signGhlContactId(submissionId, contactId), squeeze);
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${encodeURIComponent(contactId)}`, {
        method:'PUT', headers:{Authorization:`Bearer ${token}`,Version:'v3','Content-Type':'application/json'},
        body:JSON.stringify({customFields:[...customFields(values,assessmentGhlFields),{id:formUrlFieldId,fieldValue:resumeUrl}]}),
        signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`CRM assessment progress status ${response.status}${body ? `: ${body.slice(0,500)}` : ''}`);
    }
    console.info('[ghl] assessment progress saved', { contactId, submissionId, step });
}
export async function getAssessmentProgress(contactId: string) {
    const token = ghlToken();
    if (!token) throw new Error('CRM not configured');
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${encodeURIComponent(contactId)}`, {
        headers:{Authorization:`Bearer ${token}`,Version:'v3',Accept:'application/json'}, signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`CRM contact lookup status ${response.status}`);
    const contact = (await response.json()).contact as Record<string,unknown> | undefined;
    if (!contact || contact.locationId !== process.env.GHL_LOCATION_ID) throw new Error('CRM contact not found in this location');
    return {
        firstName: String(contact.firstName || ''), lastName: String(contact.lastName || ''),
        email: String(contact.email || ''), phone: String(contact.phone || ''), company: String(contact.companyName || ''),
        answers: answersFromGhlFields(contact.customFields ?? contact.customField),
    };
}
export async function getDiagnosticProgress(contactId: string) {
    const token = ghlToken();
    if (!token) throw new Error('CRM not configured');
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${encodeURIComponent(contactId)}`, {
        headers:{Authorization:`Bearer ${token}`,Version:'v3',Accept:'application/json'}, signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`CRM contact lookup status ${response.status}`);
    const contact = (await response.json()).contact as Record<string,unknown> | undefined;
    if (!contact || contact.locationId !== process.env.GHL_LOCATION_ID) throw new Error('CRM contact not found in this location');
    const values = new Map<string,string>();
    const fields = contact.customFields ?? contact.customField;
    if (Array.isArray(fields)) for (const field of fields) {
        const entry = field as Record<string,unknown>;
        const id = String(entry.id || entry.fieldId || '');
        const value = entry.fieldValue ?? entry.value;
        if (id && (typeof value === 'string' || typeof value === 'number')) values.set(id, String(value));
    }
    const answers: DiagnosticAnswers = {};
    for (const [key,id] of Object.entries(diagnosticGhlFields)) {
        const value = values.get(id);
        if (value) Object.assign(answers,{[key]:diagnosticRawValue(value)});
    }
    return { answers, fullName: [contact.firstName,contact.lastName].filter(Boolean).join(' '), email: String(contact.email || '') };
}
async function addGhlTag(contactId: string, tag = funnelTag) {
    const token = ghlToken();
    const response = await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/tags`, {
        method:'POST', headers:{Authorization:`Bearer ${token}`,Version:'v3','Content-Type':'application/json'},
        body:JSON.stringify({tags:[tag]}), signal:AbortSignal.timeout(12000),
    });
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`CRM tag status ${response.status}${body ? `: ${body.slice(0, 500)}` : ''}`);
    }
    console.info('[ghl] funnel tag applied', { contactId, tag });
}
export async function syncLeadDirect(lead: Lead, origin: string, existingContactId?: string) {
    const values = Object.fromEntries(Object.entries(lead.answers as Answers).map(([key,value])=>[key,label(key as QuestionId,value)]));
    const names = leadNames(lead);
    const contactId = existingContactId ? await updateGhl(existingContactId,lead) : await upsertGhl([names.firstName,names.lastName].filter(Boolean).join(' '),lead.email,lead.phone,lead.company,'Paul Broome Sales Leak Assessment',values,assessmentGhlFields);
    if (!existingContactId) console.info('[ghl] assessment contact upserted', { contactId });
    await addGhlTag(contactId);
    await updateAssessmentProgress(contactId, lead.id, lead.answers, 'booking', origin, Boolean(existingContactId));
    // Squeeze contacts entered this workflow when their details were first saved.
    if (!existingContactId) {
        try {
            await enrolGhlWorkflow(contactId, contactWorkflowId);
        } catch (error) {
            console.error('[ghl] contact saved but contact workflow enrolment failed', {contactId,workflowId:contactWorkflowId,error:String(error)});
        }
    }
    // The assessment is already saved. A follow-up automation failure must not
    // tell the visitor to resubmit their answers or block the booking screen.
    try {
        await enrolGhlWorkflow(contactId, assessmentWorkflowId);
    } catch (error) {
        console.error('[ghl] assessment saved but workflow enrolment failed', {
            contactId, workflowId: assessmentWorkflowId, error: String(error),
        });
    }
}
export async function syncDiagnosticDirect(diagnostic: DiagnosticSave, origin: string) {
    if (!diagnostic.email&&!diagnostic.phone) return;
    const values=Object.fromEntries(Object.entries(diagnostic.answers as DiagnosticAnswers).map(([key,value])=>[key,diagnosticValue(value)]));
    const contactId = await upsertGhl(diagnostic.fullName,diagnostic.email,diagnostic.phone,undefined,'Paul Broome Pre-Call Diagnostic',values,diagnosticGhlFields);
    const url = new URL(diagnosticResumeUrl(origin, diagnostic));
    url.searchParams.set('pb_step', diagnostic.completed ? 'complete' : String(diagnostic.currentStep));
    url.searchParams.set('pb_contact_id', contactId);
    url.searchParams.set('pb_resume_token', signGhlContactId(diagnostic.id, contactId));
    const progress = await fetch(`https://services.leadconnectorhq.com/contacts/${encodeURIComponent(contactId)}`, {
        method:'PUT', headers:{Authorization:`Bearer ${ghlToken()}`,Version:'v3','Content-Type':'application/json'},
        body:JSON.stringify({customFields:[{id:formUrlFieldId,fieldValue:url.toString()}]}), signal:AbortSignal.timeout(12000),
    });
    if (!progress.ok) throw new Error(`CRM diagnostic progress status ${progress.status}`);
    console.info('[ghl] diagnostic contact upserted', { contactId, completed: diagnostic.completed });
    await addGhlTag(contactId);
    if (diagnostic.completed) await enrolGhlWorkflow(contactId, diagnosticWorkflowId);
}
export async function syncLead(id: string) {
    const sql = db();
    // Atomic lease prevents concurrent retries from sending the same submission at once.
    const rows = await sql `UPDATE funnel_leads SET sync_status='processing',sync_started_at=now(),sync_attempts=sync_attempts+1 WHERE id=${id} AND (sync_status IN ('pending','failed') OR (sync_status='processing' AND sync_started_at < now()-interval '5 minutes')) RETURNING *`;
    if (!rows.length)
        return;
    const row = rows[0];
    try {
        if (!ghlToken() || !process.env.GHL_LOCATION_ID)
            throw new Error('CRM not configured');
        const lead = row.payload as Lead;
        const a = lead.answers as Answers;
        const result = assess(a);
        const fields: Record<string, string> = JSON.parse(process.env.GHL_CUSTOM_FIELDS || '{}');
        const values: Record<string, string> = { submission_id: id, lead_score: String(result.score), lead_tier: result.tier, lead_route: result.route, marketing_consent: String(lead.marketing), enquiry_consent: 'true', consent_version: '2026-09-11-v1', consent_at: new Date(row.created_at).toISOString(), ...Object.fromEntries(Object.entries(a).map(([k, v]) => [k, label(k as QuestionId, v)])), ...lead.attribution };
        const customFields = Object.entries(fields).filter(([key]) => values[key] !== undefined).map(([key, fieldId]) => ({ id: fieldId, fieldValue: values[key] }));
        const names = leadNames(lead);
        const updateExisting = Boolean(row.ghl_contact_id);
        const response = await fetch(updateExisting
            ? `https://services.leadconnectorhq.com/contacts/${encodeURIComponent(row.ghl_contact_id)}`
            : 'https://services.leadconnectorhq.com/contacts/upsert', {
            method: updateExisting ? 'PUT' : 'POST',
            headers: { Authorization: `Bearer ${ghlToken()}`, Version: updateExisting ? 'v3' : '2021-07-28', 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...(!updateExisting ? { locationId: process.env.GHL_LOCATION_ID } : {}), firstName: names.firstName, lastName: names.lastName, companyName: lead.company, email: lead.email, phone: lead.phone, source: 'Paul Broome Sales Leak Assessment', customFields }),
            signal: AbortSignal.timeout(12000),
        });
        if (!response.ok)
            throw new Error(`CRM status ${response.status}`);
        const data = updateExisting ? null : await response.json();
        const contactId = updateExisting ? row.ghl_contact_id : data?.contact?.id;
        if (!contactId) throw new Error('CRM missing contact ID');
        // No additive interest/consent tags: avoid stale tags and accidental marketing enrolment.
        await sql `UPDATE funnel_leads SET sync_status='synced',ghl_contact_id=${contactId},synced_at=now(),last_sync_error=null WHERE id=${id}`;
    }
    catch (e) {
        await sql `UPDATE funnel_leads SET sync_status='failed',last_sync_error=${e instanceof Error ? e.message : 'CRM sync failed'} WHERE id=${id}`;
    }
}

export async function syncDiagnostic(id: string) {
    const sql = db();
    const rows = await sql `UPDATE diagnostic_sessions SET sync_status='processing',sync_started_at=now(),sync_attempts=sync_attempts+1 WHERE id=${id} AND (sync_status IN ('pending','failed') OR (sync_status='processing' AND sync_started_at < now()-interval '5 minutes')) RETURNING *`;
    if (!rows.length)
        return;
    const row = rows[0];
    try {
        if (!process.env.GHL_PRIVATE_INTEGRATION_KEY || !process.env.GHL_LOCATION_ID)
            throw new Error('CRM not configured');
        const diagnostic = row.payload as DiagnosticSave;
        if (!diagnostic.email && !diagnostic.phone) {
            await sql `UPDATE diagnostic_sessions SET sync_status='awaiting_identity',last_sync_error=null WHERE id=${id}`;
            return;
        }
        const answers = diagnostic.answers as DiagnosticAnswers;
        const fields: Record<string,string> = JSON.parse(process.env.GHL_DIAGNOSTIC_FIELDS || '{}');
        const values: Record<string,string> = {
            diagnostic_submission_id:id,
            diagnostic_status:row.status,
            diagnostic_current_step:String(row.current_step),
            diagnostic_updated_at:new Date(row.updated_at).toISOString(),
            diagnostic_completed_at:row.completed_at ? new Date(row.completed_at).toISOString() : '',
            ...Object.fromEntries(Object.entries(answers).map(([key,value]) => [key,diagnosticValue(value)])),
        };
        const customFields = Object.entries(fields).filter(([key]) => values[key] !== undefined).map(([key,fieldId]) => ({id:fieldId,field_value:values[key]}));
        const names = diagnostic.fullName.trim().split(/\s+/);
        const response = await fetch('https://services.leadconnectorhq.com/contacts/upsert', {
            method:'POST',
            headers:{Authorization:`Bearer ${process.env.GHL_PRIVATE_INTEGRATION_KEY}`,Version:'2021-07-28','Content-Type':'application/json'},
            body:JSON.stringify({locationId:process.env.GHL_LOCATION_ID,firstName:names[0]||undefined,lastName:names.slice(1).join(' ')||undefined,email:diagnostic.email||undefined,phone:diagnostic.phone||undefined,source:'Paul Broome Pre-Call Diagnostic',customFields}),
            signal:AbortSignal.timeout(12000),
        });
        if (!response.ok) throw new Error(`CRM status ${response.status}`);
        const data = await response.json();
        const contactId = data.contact?.id;
        if (!contactId) throw new Error('CRM missing contact ID');
        let noteId = row.ghl_note_id as string | null;
        if (row.status === 'completed' && process.env.GHL_USER_ID && !noteId) {
            const lines = Object.entries(answers).filter(([,value]) => value).map(([key,value]) => `${diagnosticFieldLabels[key as keyof DiagnosticAnswers] || key}: ${diagnosticValue(value)}`);
            const noteResponse = await fetch(`https://services.leadconnectorhq.com/contacts/${contactId}/notes`, {
                method:'POST',
                headers:{Authorization:`Bearer ${process.env.GHL_PRIVATE_INTEGRATION_KEY}`,Version:'v3','Content-Type':'application/json'},
                body:JSON.stringify({userId:process.env.GHL_USER_ID,title:'Pre-call sales diagnostic',body:`Completed pre-call diagnostic\n\n${lines.join('\n')}`,color:'#72E3D6',pinned:false}),
                signal:AbortSignal.timeout(12000),
            });
            if (!noteResponse.ok) throw new Error(`CRM note status ${noteResponse.status}`);
            noteId = (await noteResponse.json()).note?.id || null;
        }
        await sql `UPDATE diagnostic_sessions SET sync_status='synced',ghl_contact_id=${contactId},ghl_note_id=${noteId},synced_at=now(),last_sync_error=null WHERE id=${id}`;
    }
    catch (e) {
        await sql `UPDATE diagnostic_sessions SET sync_status='failed',last_sync_error=${e instanceof Error?e.message:'CRM sync failed'} WHERE id=${id}`;
    }
}
