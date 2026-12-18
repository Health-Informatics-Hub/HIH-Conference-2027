"use strict";
// Browser-only demo backend for static hosting (e.g. Vercel).
// On 127.0.0.1/localhost the real server.py handles /api/*; anywhere else this file answers
// those requests and keeps all data in this browser's IndexedDB. Nothing leaves the device.
(() => {
 const LOCAL = ['127.0.0.1','localhost'].includes(location.hostname) && !new URLSearchParams(location.search).has('demo');
 if (LOCAL) return;

 // ---------- storage ----------
 const DB_NAME = 'hih-demo-2027';
 const blank = () => ({registrations:{}, support:{}, evidence:{}, resume:{}, submissions:{},
   reviews:{attendees:{}, entries:{}}, audit:[], auditSeq:0, tokens:{}, session:null, admin:false});
 let dbPromise = null;
 function openDb(){
   if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
     const req = indexedDB.open(DB_NAME, 1);
     req.onupgradeneeded = () => { req.result.createObjectStore('state'); req.result.createObjectStore('files'); };
     req.onsuccess = () => resolve(req.result);
     req.onerror = () => reject(req.error);
   });
   return dbPromise;
 }
 async function idb(store, mode, action){
   const db = await openDb();
   return new Promise((resolve, reject) => {
     const tx = db.transaction(store, mode), req = action(tx.objectStore(store));
     tx.oncomplete = () => resolve(req?.result);
     tx.onerror = () => reject(tx.error);
   });
 }
 const loadState = async () => Object.assign(blank(), await idb('state','readonly', s => s.get('main')) || {});
 const saveState = state => idb('state','readwrite', s => s.put(state,'main'));
 const putFile = (key, value) => idb('files','readwrite', s => s.put(value,key));
 const getFile = key => idb('files','readonly', s => s.get(key));
 async function resetDemo(){ await idb('state','readwrite', s => s.clear()); await idb('files','readwrite', s => s.clear()); }

 // ---------- helpers ----------
 class Invalid extends Error {}
 class AdminError extends Error { constructor(status, message){ super(message); this.status = status; } }
 const RATES = {workshop:{government:5000,private:6000,student:3000},conference:{government:5000,private:6000,student:2000},both:{government:9000,private:11000,student:4000}};
 const CATEGORIES = ['government','private','student'];
 const FIELDS = {first_name:90,last_name:90,badge_name:100,email:160,phone:40,affiliation:180,job_title:100,country:80,
   abstract_reference:40,allergen:240,dietary_other:160,access_support:260};
 const MULTILINE = new Set(['allergen','dietary_other','access_support']);
 const ENUM = {locale:['th','en'],participation:['attendee','presenter'],workshop_level:['beginner','intermediate','advanced'],
   meal_preference:['standard','vegetarian','vegan','halal','other']};
 const DEMO_EMAIL = /^[a-z0-9._%+\-]{1,90}@[a-z0-9.\-]{1,60}\.invalid$/;
 const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/,'+00:00');
 const nowSec = () => Math.floor(Date.now()/1000);
 const isStr = v => typeof v === 'string';
 const hasControl = (v, allowNewlines) => [...v].some(c => c.charCodeAt(0) < 32 && !(allowNewlines && '\r\n'.includes(c)));
 function token(){ const b = crypto.getRandomValues(new Uint8Array(32)); return btoa(String.fromCharCode(...b)).replace(/\+/g,'-').replace(/\//g,'_').slice(0,43); }
 function hex12(){ return [...crypto.getRandomValues(new Uint8Array(6))].map(x => x.toString(16).padStart(2,'0')).join('').toUpperCase(); }
 function bytes(b64){
   if (!isStr(b64) || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64) || b64.length % 4) return null;
   try { return atob(b64); } catch { return null; }
 }

 // ---------- attendee registration ----------
 function sanitise(raw){
   if (!raw || typeof raw !== 'object') throw new Invalid('bad_request');
   const clean = {};
   for (const [name, limit] of Object.entries(FIELDS)){
     const value = raw[name] ?? '';
     if (!isStr(value) || value.length > limit || hasControl(value, MULTILINE.has(name))) throw new Invalid('invalid_fields');
     clean[name] = value.trim() || null;
   }
   if (['first_name','last_name','affiliation','email','phone','country'].some(k => !clean[k])) throw new Invalid('required_fields');
   if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email)) throw new Invalid('invalid_email');
   clean.email = clean.email.toLowerCase();
   for (const [name, values] of Object.entries(ENUM)){
     const v = raw[name] || null;
     if (v !== null && (!isStr(v) || !values.includes(v))) throw new Invalid('invalid_fields');
     clean[name] = v;
   }
   if (!isStr(raw.pass_type) || !RATES[raw.pass_type] || !isStr(raw.category) || !CATEGORIES.includes(raw.category)) throw new Invalid('invalid_pass');
   clean.pass_type = raw.pass_type; clean.category = raw.category;
   if (raw.notice_ack !== true || !clean.locale || !clean.participation) throw new Invalid('required_fields');
   if (clean.pass_type === 'workshop' && clean.participation === 'presenter') throw new Invalid('invalid_pass');
   if (clean.participation !== 'presenter') clean.abstract_reference = null;
   if (clean.pass_type === 'conference') clean.workshop_level = null;
   if (clean.meal_preference !== 'other') clean.dietary_other = null;
   const support = !!(clean.allergen || clean.access_support);
   if (support && raw.sensitive_consent !== true) throw new Invalid('support_consent_required');
   clean.receipt_requested = raw.receipt_requested === true ? 1 : 0;
   clean.fee_draft = RATES[clean.pass_type][clean.category];
   return [clean, support];
 }
 const REG_KEYS = ['first_name','last_name','badge_name','email','phone','affiliation','job_title','country','locale','category',
   'pass_type','fee_draft','participation','abstract_reference','workshop_level','receipt_requested'];
 function regByEmail(state, email){ return Object.values(state.registrations).find(r => r.email === email) || null; }
 function writeSupport(state, ref, clean, support, stamp){
   delete state.support[ref];
   const logistics = {meal_preference:clean.meal_preference, allergen:clean.allergen, dietary_other:clean.dietary_other, access_support:clean.access_support};
   if (Object.values(logistics).some(Boolean)) state.support[ref] = {...logistics, sensitive_consent_at: support ? stamp : null};
 }
 function create(state, raw, owner){
   const [clean, support] = sanitise(raw);
   const stamp = nowIso();
   const existing = regByEmail(state, clean.email);
   if (existing){
     if (owner !== clean.email) throw new Invalid('duplicate_email');
     if (state.evidence[existing.id]) throw new Invalid('edit_locked');
     for (const k of REG_KEYS) existing[k] = clean[k];
     writeSupport(state, existing.id, clean, support, stamp);
     return [200, {reference:existing.id, updated:true, status:'awaiting_payment', pass_type:clean.pass_type, fee_draft:clean.fee_draft}];
   }
   const ref = 'HIH-' + hex12(), secret = token();
   state.registrations[ref] = {id:ref, created_at:stamp, ...Object.fromEntries(REG_KEYS.map(k => [k, clean[k]]))};
   state.resume[ref] = secret;
   writeSupport(state, ref, clean, support, stamp);
   return [201, {reference:ref, resume_key:secret, status:'awaiting_payment', pass_type:clean.pass_type, fee_draft:clean.fee_draft}];
 }
 async function payment(state, raw, upload, authed){
   if (!raw || typeof raw !== 'object') throw new Invalid('bad_request');
   const ref = raw.reference, key = raw.resume_key;
   const scoped = !!(authed && !key);
   if (!isStr(ref) || !/^HIH-[A-F0-9]{12}$/.test(ref) || (!scoped && (!isStr(key) || !/^[A-Za-z0-9_-]{43}$/.test(key)))) throw new Invalid('invalid_resume');
   const row = state.registrations[ref];
   const allowed = !!row && (scoped ? row.email === authed : state.resume[ref] === key);
   if (!allowed) throw new Invalid('invalid_resume');
   let stamp = state.evidence[ref]?.received_at || null;
   if (upload){
     if (stamp) throw new Invalid('evidence_exists');
     const file = bytes(raw.attachment);
     if (file === null || file.length > 5*1024*1024) throw new Invalid('invalid_evidence');
     const mime = /^%PDF-\d\.\d/.test(file) ? 'application/pdf'
       : file.startsWith('\x89PNG\r\n\x1a\n') && file.slice(12,16) === 'IHDR' ? 'image/png'
       : file.startsWith('\xff\xd8\xff') && file.endsWith('\xff\xd9') ? 'image/jpeg' : '';
     if (!mime || file.length < 24) throw new Invalid('invalid_evidence');
     const transfer = raw.transferred_at;
     if (!isStr(transfer) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(transfer) || Number.isNaN(Date.parse(transfer))) throw new Invalid('invalid_transfer_time');
     if (raw.sample_ack !== true) throw new Invalid('required_fields');
     stamp = nowIso();
     await putFile('evidence:' + ref, {mime, data: raw.attachment});
     state.evidence[ref] = {received_at:stamp, transfer_bangkok:transfer, mime_type:mime};
   }
   return [upload ? 201 : 200, {reference:ref, pass_type:row.pass_type, fee_draft:row.fee_draft,
     status: stamp ? 'pending_review' : 'awaiting_payment', received_at: stamp}];
 }

 // ---------- demo sign-in ----------
 function sessionUser(state){
   const s = state.session;
   return s && s.expires_at > nowSec() ? s.email : null;
 }
 function account(state, user){
   if (!user) return {signed_in:false};
   const row = regByEmail(state, user);
   const reg = row ? {reference:row.id, pass_type:row.pass_type, fee_draft:row.fee_draft,
     status: state.evidence[row.id] ? 'pending_review' : 'awaiting_payment'} : null;
   return {signed_in:true, email:user, registration:reg};
 }
 const EDITABLE = ['first_name','last_name','badge_name','phone','country','affiliation','job_title'];
 const REQUIRED_EDITS = new Set(['first_name','last_name','phone','country','affiliation']);
 function edit(state, user, raw){
   if (!user) throw new Invalid('signin_required');
   const incoming = raw?.fields;
   if (incoming !== undefined && (incoming === null || typeof incoming !== 'object')) throw new Invalid('invalid_fields');
   const row = regByEmail(state, user);
   if (!row) throw new Invalid('invalid_resume');
   if (state.evidence[row.id]) throw new Invalid('edit_locked');
   if (incoming === undefined) return {fields:Object.fromEntries(EDITABLE.map(k => [k, row[k] || '']))};
   const out = {};
   for (const k of EDITABLE){
     const v = incoming[k] ?? '';
     if (!isStr(v) || v.length > FIELDS[k] || hasControl(v, false)) throw new Invalid('invalid_fields');
     if (!v.trim() && REQUIRED_EDITS.has(k)) throw new Invalid('required_fields');
     out[k] = v.trim() || null;
   }
   Object.assign(row, out);
   return {updated:true};
 }
 function savedRegistration(state, user){
   if (!user) throw new Invalid('signin_required');
   const row = regByEmail(state, user);
   if (!row) throw new Invalid('invalid_resume');
   if (state.evidence[row.id]) throw new Invalid('edit_locked');
   const s = state.support[row.id] || {};
   const keys = ['first_name','last_name','badge_name','phone','country','affiliation','job_title','category','pass_type',
     'participation','abstract_reference','workshop_level'];
   return {fields:{...Object.fromEntries(keys.map(k => [k, row[k] ?? null])), receipt_requested:!!row.receipt_requested,
     meal_preference:s.meal_preference ?? null, allergen:s.allergen ?? null, dietary_other:s.dietary_other ?? null,
     access_support:s.access_support ?? null, sensitive_consent:!!s.sensitive_consent_at}};
 }

 // ---------- competition entries ----------
 async function presentations(state, user, raw, listing){
   if (!user) throw new Invalid('signin_required');
   const mine = Object.values(state.submissions).filter(s => s.email === user)
     .sort((a,b) => b.created_at.localeCompare(a.created_at) || b.reference.localeCompare(a.reference));
   if (listing){
     let profile = mine[0] ? {presenter:mine[0].presenter, affiliation:mine[0].affiliation, category:mine[0].category, phone:mine[0].phone,
       country:mine[0].country, job_title:mine[0].job_title, badge_name:mine[0].badge_name} : null;
     const reg = regByEmail(state, user);
     if (!profile && reg) profile = {presenter:reg.first_name+' '+reg.last_name, affiliation:reg.affiliation, category:reg.category,
       phone:reg.phone, country:reg.country, job_title:reg.job_title, badge_name:reg.badge_name};
     return [200, {submissions:mine.slice(0,50).map(({reference,track,title,created_at}) => ({reference,track,title,created_at})), profile:profile || {}}];
   }
   if (!raw || typeof raw !== 'object' || raw.ack !== true) throw new Invalid('invalid_submission');
   const text = {};
   for (const [key, limit] of [['presenter',120],['affiliation',180],['title',220],['abstract',2400],['coauthors',400],['keywords',200]]){
     const v = raw[key] ?? '';
     if (!isStr(v) || v.length > limit || [...v].some(c => c.charCodeAt(0) < 32 && !(key === 'abstract' && '\r\n\t'.includes(c)))) throw new Invalid('invalid_submission');
     text[key] = v.trim();
   }
   if (['presenter','affiliation','title','abstract'].some(k => !text[k])) throw new Invalid('invalid_submission');
   if (!isStr(raw.email) || raw.email.trim().toLowerCase() !== user) throw new Invalid('signin_email_mismatch');
   if (!CATEGORIES.includes(raw.category)) throw new Invalid('invalid_submission');
   const details = {};
   for (const key of ['phone','country','job_title','badge_name','dietary_other','allergen','access_support']){
     const v = raw[key] ?? '';
     if (!isStr(v) || v.length > FIELDS[key] || hasControl(v, MULTILINE.has(key))) throw new Invalid('invalid_submission');
     details[key] = v.trim() || null;
   }
   if (!details.phone || !details.country) throw new Invalid('invalid_submission');
   const meal = raw.meal_preference || null;
   if (meal !== null && !ENUM.meal_preference.includes(meal)) throw new Invalid('invalid_submission');
   if (meal !== 'other') details.dietary_other = null;
   const sensitive = !!(details.allergen || details.access_support);
   if (sensitive && raw.sensitive_consent !== true) throw new Invalid('support_consent_required');
   const track = raw.track, method = raw.method;
   if (!['eposter','talk'].includes(track) || !['file','link'].includes(method)) throw new Invalid('invalid_submission');
   if (mine.some(s => s.track === track)) throw new Invalid('track_already_submitted');
   let filename = null, mime = null, link = null;
   if (method === 'link'){
     link = raw.material_url;
     if (!isStr(link) || link.length < 1 || link.length > 2000 || /[\s\x00-\x1f\\]/.test(link)) throw new Invalid('invalid_material');
     let parsed; try { parsed = new URL(link); } catch { throw new Invalid('invalid_material'); }
     if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password) throw new Invalid('invalid_material');
   } else {
     filename = raw.filename;
     if (!isStr(filename) || filename.length < 1 || filename.length > 160 || /[/\\:\x00-\x1f]/.test(filename)) throw new Invalid('invalid_material');
     const file = bytes(raw.file_data);
     if (file === null || file.length < 32 || file.length > 8*1024*1024) throw new Invalid('invalid_material');
     const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'));
     if (ext === '.pdf' && file.startsWith('%PDF-') && file.slice(-2048).includes('%%EOF')) mime = 'application/pdf';
     else if (ext === '.pptx' && track === 'talk' && file.startsWith('PK\x03\x04') && file.includes('[Content_Types].xml')
       && file.includes('ppt/presentation.xml') && !file.toLowerCase().includes('vbaproject.bin'))
       mime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
     if (!mime) throw new Invalid('invalid_material');
   }
   const reference = (track === 'eposter' ? 'EP-' : '3MT-') + hex12();
   const stamp = new Date().toISOString();
   if (method === 'file') await putFile('material:' + reference, {mime, data: raw.file_data});
   state.submissions[reference] = {reference, created_at:stamp, email:user, track, ...text, method, filename, mime_type:mime,
     material_url:link, category:raw.category, phone:details.phone, country:details.country, job_title:details.job_title,
     badge_name:details.badge_name, meal_preference:meal, dietary_other:details.dietary_other, allergen:details.allergen,
     access_support:details.access_support, sensitive_consent_at: sensitive ? stamp : null, receipt_requested: raw.receipt_requested === true ? 1 : 0};
   return [201, {reference, status:'local_received'}];
 }

 // ---------- admin console ----------
 const ADMIN_STATES = {attendees:['confirmed','needs_follow_up'], entries:['shortlisted','not_selected','needs_follow_up']};
 function adminRows(state, kind){
   if (kind === 'attendees') return Object.values(state.registrations).map(r => {
     const p = state.evidence[r.id], s = state.reviews.attendees[r.id];
     return {reference:r.id, created_at:r.created_at, name:r.first_name+' '+r.last_name, email:r.email, affiliation:r.affiliation,
       track:r.pass_type, category:r.category, fee_draft:r.fee_draft, transfer_bangkok:p?.transfer_bangkok ?? null,
       received_at:p?.received_at ?? null, updated_at:s?.updated_at ?? null, state:s?.state || (p ? 'pending_review' : 'awaiting_payment')};
   });
   return Object.values(state.submissions).map(r => {
     const s = state.reviews.entries[r.reference];
     return {reference:r.reference, created_at:r.created_at, name:r.presenter, email:r.email, affiliation:r.affiliation, track:r.track,
       title:r.title, method:r.method, category:r.category, country:r.country, updated_at:s?.updated_at ?? null, state:s?.state || 'pending_review'};
   });
 }
 const byNewest = (a,b) => b.created_at.localeCompare(a.created_at) || a.reference.localeCompare(b.reference);
 function audit(state, kind, reference, st, note, changed){ state.audit.push({event_id:++state.auditSeq, kind, reference, state:st, note, changed_at:changed}); }
 function excelSafe(v){ return isStr(v) && /^[\s]*[=+\-@＝＋－＠]/.test(v) ? "'" + v : v; }
 function csvCell(v){ if (v === null || v === undefined) return ''; const s = String(v); return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g,'""') + '"' : s; }
 async function admin(state, action, raw){
   if (!raw || typeof raw !== 'object') throw new AdminError(400,'Invalid request.');
   if (action === 'login'){
     if (!isStr(raw.password) || !raw.password.length || raw.password.length > 256) throw new AdminError(400,'Enter your admin password.');
     state.admin = true; return {signed_in:true};
   }
   if (action === 'session') return {signed_in:state.admin, configured:true};
   if (!state.admin) throw new AdminError(401,'Sign in as an administrator to continue.');
   if (action === 'logout'){ state.admin = false; return {signed_in:false}; }
   const kind = raw.kind;
   if (!['attendees','entries'].includes(kind)) throw new AdminError(400,'Unknown queue.');
   const all = adminRows(state, kind);
   if (action === 'queue' || action === 'export'){
     const search = raw.search ?? '', st = raw.state ?? '', page = raw.page ?? 1;
     if (!isStr(search) || search.length > 160 || !isStr(st) || !['','awaiting_payment','pending_review',...ADMIN_STATES[kind]].includes(st)
       || !Number.isInteger(page) || page < 1) throw new AdminError(400,'Invalid search or filter.');
     const needle = search.trim().toLowerCase();
     const fields = kind === 'entries' ? ['reference','name','email','affiliation','title'] : ['reference','name','email','affiliation'];
     const filtered = all.filter(r => (!st || r.state === st) && (!needle || fields.some(f => (r[f] || '').toLowerCase().includes(needle)))).sort(byNewest);
     if (action === 'export'){
       const headers = kind === 'attendees'
         ? ['reference','created_at','name','email','affiliation','track','category','fee_draft','transfer_bangkok','received_at','updated_at','state']
         : ['reference','created_at','name','email','affiliation','track','title','method','category','country','updated_at','state'];
       const lines = [headers.join(','), ...filtered.map(r => headers.map(h => csvCell(excelSafe(r[h]))).join(','))];
       audit(state, kind, '*', 'exported', filtered.length + ' records', new Date().toISOString());
       return {file:{name:'HIH-' + kind + '.csv', type:'text/csv; charset=utf-8', body:'\ufeff' + lines.join('\r\n') + '\r\n'}};
     }
     const counts = {};
     for (const r of all) counts[r.state] = (counts[r.state] || 0) + 1;
     const total = filtered.length, current = Math.min(page, Math.max(1, Math.ceil(total/25)));
     return {counts, total, page:current, rows:filtered.slice((current-1)*25, current*25)};
   }
   const ref = raw.reference;
   if (!isStr(ref) || !/^(?:HIH|EP|3MT)-[A-F0-9]{12}$/.test(ref)) throw new AdminError(400,'Invalid reference.');
   const row = all.find(r => r.reference === ref);
   if (!row) throw new AdminError(404,'Record not found.');
   const review = state.reviews[kind][ref];
   if (action === 'detail'){
     let extra;
     if (kind === 'entries'){
       const p = state.submissions[ref];
       extra = {abstract:p.abstract, coauthors:p.coauthors, keywords:p.keywords, filename:p.filename, material_url:p.material_url,
         phone:p.phone, job_title:p.job_title, badge_name:p.badge_name, receipt_requested:p.receipt_requested};
     } else {
       const r = state.registrations[ref];
       extra = {phone:r.phone, badge_name:r.badge_name, job_title:r.job_title, country:r.country, receipt_requested:r.receipt_requested};
     }
     const history = state.audit.filter(a => a.kind === kind && a.reference === ref && a.state !== 'downloaded')
       .sort((a,b) => b.event_id - a.event_id).slice(0,20).map(({state:s, note, changed_at}) => ({state:s, note, changed_at}));
     return {record:{...row, ...extra}, note:review?.note || '', version:review?.updated_at || null, history};
   }
   if (action === 'review'){
     const st = raw.state, note = raw.note ?? '', version = raw.version ?? null;
     if (!ADMIN_STATES[kind].includes(st) || !isStr(note) || note.length > 1000 || (['needs_follow_up','not_selected'].includes(st) && !note.trim()))
       throw new AdminError(400,'Choose a decision. Follow-up and not selected require a note.');
     if (kind === 'attendees' && !row.received_at) throw new AdminError(409,'No payment evidence has been uploaded.');
     if ((review?.updated_at || null) !== version) throw new AdminError(409,'Another session changed this record. Reopen it before saving.');
     const changed = new Date().toISOString();
     state.reviews[kind][ref] = {state:st, note:note.trim(), updated_at:changed};
     audit(state, kind, ref, st, note.trim(), changed);
     return {saved:true};
   }
   if (action === 'download'){
     const file = await getFile((kind === 'attendees' ? 'evidence:' : 'material:') + ref);
     if (!file) throw new AdminError(404,'No attachment is available.');
     const ext = {'application/pdf':'pdf','image/png':'png','image/jpeg':'jpg',
       'application/vnd.openxmlformats-officedocument.presentationml.presentation':'pptx'}[file.mime] || 'bin';
     audit(state, kind, ref, 'downloaded', '', new Date().toISOString());
     const bin = atob(file.data), body = new Uint8Array(bin.length);
     for (let i = 0; i < bin.length; i++) body[i] = bin.charCodeAt(i);
     return {file:{name:ref + '.' + ext, type:'application/octet-stream', body}};
   }
   throw new AdminError(404,'Unknown operation.');
 }

 // ---------- request routing ----------
 const json = (status, body) => new Response(JSON.stringify(body), {status, headers:{'Content-Type':'application/json'}});
 async function handle(route, raw){
   const state = await loadState();
   const user = sessionUser(state);
   let status = 200, result;
   try {
     if (route.startsWith('/api/admin/')){
       try { result = await admin(state, route.slice('/api/admin/'.length), raw); }
       catch (err){ if (err instanceof AdminError) return json(err.status, {error:err.message}); throw err; }
       await saveState(state);
       if (result?.file) return new Response(result.file.body, {status:200, headers:{'Content-Type':result.file.type,
         'Content-Disposition':'attachment; filename="' + result.file.name + '"'}});
       return json(200, result);
     }
     switch (route){
       case '/api/email-demo/request': {
         const email = isStr(raw?.email) ? raw.email.trim().toLowerCase() : '';
         if (!DEMO_EMAIL.test(email)) throw new Invalid('demo_email_only');
         for (const [t, v] of Object.entries(state.tokens)) if (v.expires_at <= nowSec() || v.email === email) delete state.tokens[t];
         const secret = token(); state.tokens[secret] = {email, expires_at:nowSec() + 600};
         result = {demo_token:secret}; break;
       }
       case '/api/email-demo/verify': {
         const entry = isStr(raw?.token) ? state.tokens[raw.token] : null;
         if (!entry || entry.expires_at <= nowSec()) throw new Invalid('invalid_signin');
         delete state.tokens[raw.token];
         state.session = {email:entry.email, expires_at:nowSec() + 3600};
         result = {signed_in:true}; break;
       }
       case '/api/email-demo/session': result = account(state, user); break;
       case '/api/email-demo/signout': state.session = null; result = {signed_in:false}; break;
       case '/api/email-demo/edit': result = edit(state, user, raw); break;
       case '/api/email-demo/registration': result = savedRegistration(state, user); break;
       case '/api/presentations': case '/api/presentations/list':
         [status, result] = await presentations(state, user, raw, route.endsWith('/list')); break;
       case '/api/registrations':
         if (!user) throw new Invalid('signin_required');
         if (!isStr(raw?.email) || raw.email.trim().toLowerCase() !== user) throw new Invalid('signin_email_mismatch');
         [status, result] = create(state, raw, user); break;
       case '/api/registration-status': [status, result] = await payment(state, raw, false, user); break;
       case '/api/payment-evidence': [status, result] = await payment(state, raw, true, user); break;
       default: return json(404, {error:'not_found'});
     }
   } catch (err){
     if (!(err instanceof Invalid)) return json(503, {error:'storage_failed'});
     const code = err.message;
     const st = ['invalid_resume','invalid_signin','signin_required','signin_email_mismatch'].includes(code) ? 403
       : ['evidence_exists','edit_locked','track_already_submitted','duplicate_email'].includes(code) ? 409 : 400;
     return json(st, {error:code});
   }
   await saveState(state);
   return json(status, result);
 }
 let queue = Promise.resolve();
 const realFetch = window.fetch.bind(window);
 window.fetch = (input, init = {}) => {
   const url = new URL(input instanceof Request ? input.url : String(input), location.href);
   if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init);
   let raw = {};
   try { raw = init.body ? JSON.parse(init.body) : {}; } catch { return Promise.resolve(json(400, {error:'bad_request'})); }
   const run = queue.then(() => handle(url.pathname, raw));
   queue = run.catch(() => {});
   return run.catch(() => json(503, {error:'storage_failed'}));
 };

 // ---------- demo banner ----------
 const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'demo.css?v=demo54'; document.head.append(css);
 function banner(){
   const bar = document.createElement('div'); bar.className = 'demo-banner'; bar.setAttribute('role','note');
   const text = document.createElement('p');
   text.textContent = 'Demo mode: everything you enter stays in this browser only. Use sample data and an email ending in .invalid. Any password opens the admin console.';
   const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Reset demo data';
   reset.addEventListener('click', async () => {
     if (!confirm('Delete all demo data saved in this browser?')) return;
     await resetDemo(); location.replace(location.pathname);
   });
   bar.append(text, reset); document.body.prepend(bar);
 }
 if (document.body) banner(); else document.addEventListener('DOMContentLoaded', banner);
})();
