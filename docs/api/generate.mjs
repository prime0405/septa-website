import { writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { cvLimit, submissionSchemas, uploadSchema } from '../../server/schemas.ts';

const json = schema => ({ 'application/json': { schema } });
const str = { type: 'string' };
const object = properties => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const data = properties => object({ success: { const: true }, data: object(properties) });
const ref = name => ({ $ref: '#/components/schemas/' + name });
const header = (name, schema, required = true) => ({ name, in: 'header', required, schema });
const key = header('Idempotency-Key', { type:'string', format:'uuid', description:'A UUID v4. Reuse it for retries of the same unchanged form and its CV upload.' });
const ok = schema => ({ description:'Success', content:json(schema), headers:{'X-Request-Id':{schema:str}} });
const errorResponses = Object.fromEntries([
  [400,'Malformed JSON or invalid request key'],[403,'Origin or challenge denied, or invalid upload authorization'],
  [405,'Unsupported HTTP method'],[409,'Conflicting submission or file'],[413,'Request too large'],
  [415,'Unsupported media type'],[422,'Invalid field or file'],[429,'Too many attempts'],
  [500,'Unexpected server error'],[503,'Configuration missing or dependency unavailable']
].map(([code,description])=>[code,{
  description, content:json(ref('Error')), headers:{ 'X-Request-Id':{schema:str}, ...(code===429 ? { 'Retry-After':{schema:{type:'integer'}} } : {}) }
}]));
const paths = {};
const get = (path, schema, summary) => {
  paths['/api/v1/'+path] = {get:{summary,security:[],responses:{200:ok(schema),405:errorResponses[405],503:errorResponses[503]}}};
};
get('health', data({status:{const:'ok'}, version:{const:'v1'}, timestamp:{type:'string',format:'date-time'}}), 'Check the API process');
get('readiness', data({status:{const:'ready'}}), 'Check intake configuration, the database and private bucket');
get('config', data({turnstileSiteKey:str}), 'Get the public Turnstile site key');
get('services',data({services:{type:'array',items:object({id:str,contact:{type:['string','null']},request:str})}}),'Get supported service categories');
get('careers/roles',data({roles:{type:'array',items:object({id:str,label:str,type:{enum:['opening','interest']}})}}),'Get approved roles and expressions of interest');

const names = {'contact':'Contact','service-requests':'ServiceRequest','careers/applications':'CareerApplication'};
const examples = {
  Contact:{name:'Synthetic QA',email:'qa@example.invalid',service:'AI product development',message:'Synthetic enquiry',consent:true,website:'',turnstileToken:'{{contactToken}}'},
  ServiceRequest:{fullName:'Synthetic QA',email:'qa@example.invalid',service:'Traditional Product Development',problem:'Synthetic problem',description:'Synthetic project',consent:true,website:'',turnstileToken:'{{serviceToken}}'},
  CareerApplication:{name:'Synthetic QA',email:'qa@example.invalid',role:'Sales Manager',note:'Synthetic application',consent:true,website:'',turnstileToken:'{{careerToken}}'}
};
const fields = {};
for (const [workflow,schema] of Object.entries(submissionSchemas)) {
  const name = names[workflow];
  const { $schema, ...input } = z.toJSONSchema(schema,{io:'input'});
  if (name === 'ServiceRequest') input.allOf = [
    { if: { properties: { service: { const:'Other' } }, required:['service'] },
      then: { required:['relatedService'], properties:{relatedService:{type:'string',pattern:'\\S'}} } }
  ];
  input.properties.email.format = 'email';
  for (const field of ['portfolio','linkedin']) {
    if (input.properties[field]) input.properties[field].description = 'Optional HTTP(S) URL, or an empty string.';
  }
  fields[name] = input;
  paths['/api/v1/'+workflow] = {post:{
    summary:'Submit '+name,security:[], parameters:[key],
    description:'Requires a fresh Turnstile token and consent. A confirmed key and matching payload return the original receipt. A receipt confirms storage and outbox creation. Email runs separately and its status is private.',
    requestBody:{required:true,content:{'application/json':{schema:ref(name),example:examples[name]}}},
    responses:{200:ok(ref('Receipt')),201:ok(ref('Receipt')),...errorResponses}
  }};
}
const { $schema, ...upload } = z.toJSONSchema(uploadSchema,{io:'input'});
fields.UploadRequest=upload;
const grant = data({uploadAuthorization:str,expiresAt:{type:'string',format:'date-time'}});
const uploaded = data({uploadId:{type:'string',format:'uuid'},status:{const:'quarantined'}});
const binary = { schema:{type:'string',format:'binary'},description:'Raw bytes, maximum '+cvLimit+' bytes.' };
paths['/api/v1/careers/uploads'] = {post:{
  summary:'Authorize and upload an optional CV', security:[],
  description:'First send JSON with a career_upload challenge. Then POST the raw file bytes with X-Upload-Authorization and the same Idempotency-Key. Submit uploadId on the career application with a separate career_application challenge. Files stay in quarantine.',
  parameters:[key,header('X-Upload-Authorization',str,false)],
  requestBody:{required:true,content:{
    ...json(ref('UploadRequest')), ...Object.fromEntries([
      'application/octet-stream','application/pdf','application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/rtf','text/rtf','text/plain'
    ].map(mime=>[mime,binary]))
  }},
  responses:{200:ok(uploaded),201:ok({oneOf:[grant,uploaded]}),...errorResponses}
}};
const spec = {
  openapi:'3.1.0',info:{title:'Septa Public Submission API',version:'1.0.0',
    description:'Same-origin API. Submission routes use Turnstile plus a database-backed rate limit and require Idempotency-Key. No applicant or enquiry records are readable through these routes.'},
  servers:[{url:'http://localhost:3000'},{url:'https://{preview}',variables:{preview:{default:'example.invalid'}}}],
  paths,components:{schemas:{...fields,Receipt:data({reference:{type:'string',pattern:'^SEP-(CON|REQ|APP)-[0-9A-F]{24}$'},status:{const:'received'}}),
    Error:object({success:{const:false},error:{type:'object',properties:{code:str,message:str,fields:{type:'object',additionalProperties:str}},required:['code','message'],additionalProperties:false}})}}
};
await writeFile(new URL('openapi.json',import.meta.url),JSON.stringify(spec,null,2)+'\n');

const base='{{baseUrl}}/api/v1/';
const test = script => [{listen:'test',script:{type:'text/javascript',exec:script}}];
const make=(name,path,status,payload, keyName='requestKey')=>{
  const method=payload===undefined?'GET':'POST';
  return {name,request:{method,url:base+path,
    header:method==='GET'?[]:[{key:'Content-Type',value:'application/json'},{key:'Idempotency-Key',value:'{{'+keyName+'}}'}],
    ...(method==='POST'?{body:{mode:'raw',raw:JSON.stringify(payload,null,2)}}:{})},
    event:test(['pm.test("Expected HTTP status", () => pm.response.to.have.status('+status+'));'])};
};
const grantExample=make('Authorize TXT upload','careers/uploads',201,{extension:'txt',size:12,turnstileToken:'{{uploadToken}}'},'careerKey');
grantExample.event[0].script.exec.push('if (pm.response.code === 201) pm.collectionVariables.set("uploadAuthorization",pm.response.json().data.uploadAuthorization);');
const raw={name:'Upload synthetic CV',request:{method:'POST',url:base+'careers/uploads',
  header:[{key:'Content-Type',value:'text/plain'},{key:'Idempotency-Key',value:'{{careerKey}}'},{key:'X-Upload-Authorization',value:'{{uploadAuthorization}}'}],
  body:{mode:'raw',raw:'Synthetic CV'}},event:test(['pm.test("Quarantined",()=>pm.response.to.have.status(201));','if (pm.response.code === 201) pm.collectionVariables.set("uploadId",pm.response.json().data.uploadId);'])};
const saveValid=make('Contact received','contact',201,examples.Contact,'contactKey');
saveValid.event[0].script.exec.push('if (pm.response.code === 201) pm.collectionVariables.set("contactReference", pm.response.json().data.reference);');
const replay=make('Contact replay','contact',200,examples.Contact,'contactKey');
replay.event[0].script.exec.push('if (pm.response.code === 200) pm.test("Same receipt",()=>pm.expect(pm.response.json().data.reference).to.eql(pm.collectionVariables.get("contactReference")));');
const collection={
  info:{name:'Septa public submission workflows',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    description:'Run only against an isolated configured environment. Replace challenge variables with fresh action-specific tokens. Vary request keys between independent runs. The upload group uses one shared careerKey and the sample bytes provided.'},
  variable:Object.entries({baseUrl:'http://localhost:3000',requestKey:'{{\$randomUUID}}',contactKey:'',careerKey:'',contactToken:'',serviceToken:'',careerToken:'',careerWithCvToken:'',uploadToken:'',uploadAuthorization:'',uploadId:''}).map(([key,value])=>({key,value})),
  item:[
    make('Health','health',200),make('Readiness','readiness',200),make('Public config','config',200),make('Services','services',200),make('Career roles','careers/roles',200),
    {name:'Contact and replay',item:[saveValid,replay,make('Reject changed payload for used key','contact',409,{...examples.Contact,message:'Changed synthetic enquiry'},'contactKey')]},
    make('Invalid contact email','contact',422,{...examples.Contact,email:'invalid'}),
    make('Honeypot rejection','contact',403,{...examples.Contact,website:'synthetic honeypot test'}),
    make('Invalid challenge','contact',403,{...examples.Contact,turnstileToken:'invalid'}),
    make('Service request','service-requests',201,examples.ServiceRequest),
    make('Invalid service request','service-requests',422,{...examples.ServiceRequest,service:'Unsupported'}),
    make('Career without CV','careers/applications',201,examples.CareerApplication),
    {name:'Career with CV',item:[grantExample,raw,make('Career with quarantined CV','careers/applications',201,{...examples.CareerApplication,turnstileToken:'{{careerWithCvToken}}',uploadId:'{{uploadId}}'},'careerKey')]},
    make('Reject unsupported extension','careers/uploads',422,{extension:'exe',size:12,turnstileToken:'invalid'}),
    make('Public read denied','careers/applications',405)
  ]
};
await writeFile(new URL('postman.json',import.meta.url),JSON.stringify(collection,null,2)+'\n');
