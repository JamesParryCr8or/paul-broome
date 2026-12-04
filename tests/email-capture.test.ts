import test from 'node:test';
import assert from 'node:assert/strict';
import { POST as saveEmail } from '../app/api/leads/email/route';
import { POST as savePhone } from '../app/api/leads/contact/route';
import { POST as finish } from '../app/api/leads/route';
import { verifyGhlContactId } from '../lib/server';
import { signPhoneProof } from '../lib/phone-verification';
import { questions } from '../lib/quiz';

test('email saves a CRM contact before phone and its token cannot bypass SMS verification', async () => {
  const env = ['GHL_PRIVATE_ACCESS_TOKEN','GHL_LOCATION_ID','TWILIO_ACCOUNT_SID','TWILIO_AUTH_TOKEN','TWILIO_VERIFY_SERVICE_SID','LEAD_CAPTURE_ENABLED','DATABASE_URL'] as const;
  const previous = env.map(key=>process.env[key]);
  const originalFetch=globalThis.fetch;
  const calls:{url:string;body:Record<string,unknown>}[]=[];
  let deliverable=true;
  process.env.GHL_PRIVATE_ACCESS_TOKEN='test-ghl';
  process.env.GHL_LOCATION_ID='test-location';
  process.env.TWILIO_ACCOUNT_SID='ACtest';
  process.env.TWILIO_AUTH_TOKEN='test-secret';
  process.env.TWILIO_VERIFY_SERVICE_SID='VAtest';
  process.env.LEAD_CAPTURE_ENABLED='true';
  delete process.env.DATABASE_URL;
  globalThis.fetch=async (input,init)=>{
    calls.push({url:String(input),body:JSON.parse(String(init?.body||'{}'))});
    if (String(input).includes('/email/verify')) return Response.json({result:deliverable?'deliverable':'undeliverable'});
    return Response.json({contact:{id:'email-contact'},succeeded:true});
  };
  const request=(path:string,body:unknown)=>new Request('https://example.com'+path,{
    method:'POST',headers:{origin:'https://example.com','Content-Type':'application/json'},body:JSON.stringify(body),
  });
  try {
    const id='095e903d-b4ca-435c-8a1d-2007548b68c1';
    const answers=Object.fromEntries(questions.map(question=>[question.id,question.options[0].value]));
    const identity={id,firstName:'Mary Ann',lastName:'Smith Jones',email:'lead@example.com',consent:true,website:'',answers};
    const response=await saveEmail(request('/api/leads/email',identity));
    assert.equal(response.status,200);
    const saved=await response.json();
    assert.equal(saved.emailContactId,'email-contact');
    const initial=calls.find(call=>call.url.endsWith('/contacts/upsert'))!.body;
    assert.equal(initial.firstName,'Mary Ann');
    assert.equal(initial.lastName,'Smith Jones');
    assert.equal(Object.hasOwn(initial,'phone'),false);
    assert.equal(calls.some(call=>call.url.includes('/workflow/')),false);
    assert.equal(verifyGhlContactId('email:'+id,saved.emailContactId,saved.emailContactToken),true);
    assert.equal(verifyGhlContactId(id,saved.emailContactId,saved.emailContactToken),false);
    const phone='+447400123456';
    const payload={...identity,name:'Mary Ann Smith Jones',phone,marketing:false,emailContactId:saved.emailContactId,emailContactToken:saved.emailContactToken};
    assert.equal((await savePhone(request('/api/leads/contact',payload))).status,403);
    assert.equal((await finish(request('/api/leads',{...payload,attribution:{},contactId:saved.emailContactId,contactToken:saved.emailContactToken}))).status,403);
    const completed=await savePhone(request('/api/leads/contact',{...payload,phoneProof:signPhoneProof(id,phone)}));
    assert.equal(completed.status,200);
    const verified=await completed.json();
    assert.equal(verified.contactId,saved.emailContactId);
    assert.equal(verifyGhlContactId(id,verified.contactId,verified.contactToken),true);
    assert.equal(calls.filter(call=>call.url.endsWith('/contacts/upsert')).length,1);
    const update=calls.find(call=>call.url.endsWith('/contacts/email-contact')&&call.body.phone)!;
    assert.equal(update.body.phone,phone);
    assert.equal(update.body.firstName,'Mary Ann');
    deliverable=false;
    assert.equal((await saveEmail(request('/api/leads/email',identity))).status,422);
    assert.equal(calls.filter(call=>call.url.endsWith('/contacts/upsert')).length,1);
  } finally {
    globalThis.fetch=originalFetch;
    env.forEach((key,index)=>{if(previous[index]===undefined)delete process.env[key];else process.env[key]=previous[index];});
  }
});
