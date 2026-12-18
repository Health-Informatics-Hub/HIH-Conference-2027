"use strict";
(() => {
 const query=new URLSearchParams(location.search);
 const oldLink=/^#(?:payment(?:\/|$)|signin\/|details$)/.test(location.hash);
 const passFromLink=['both','workshop','conference'].includes(query.get('pass'));
 const route=document.querySelector('#registration-route');
 if(route){
  if(query.get('mode')!=='attend'&&!passFromLink&&!oldLink)return;
  route.hidden=true;
  document.querySelector('#attendee-flow').hidden=false;
 }
 const RATES={workshop:{government:5000,private:6000,student:3000},conference:{government:5000,private:6000,student:2000},both:{government:9000,private:11000,student:4000}};
 const PASSES=[
  {id:'both',days:4,title:'Workshop + conference',date:'27–30 Apr 2027',desc:'Access to both tracks over four days'},
  {id:'workshop',days:2,title:'Workshop only',date:'27–28 Apr 2027',desc:'Hands-on training in health data and AI'},
  {id:'conference',days:2,title:'Conference only',date:'29–30 Apr 2027',desc:'Talks, panels and research presentations'}
 ];
 const CATEGORIES={government:'Government',private:'General public / private sector',student:'Student'};
 const root=document.querySelector('#pass-options'),category=document.querySelector('#pass-category'),summary=document.querySelector('#pass-summary'),open=document.querySelector('#pass-continue'),panel=document.querySelector('#application-step'),review=document.querySelector('#pass-review'),close=document.querySelector('#pass-close');
 const requestedPass=new URLSearchParams(location.search).get("pass");
 const defaultPass=PASSES.some(pass=>pass.id===requestedPass)?requestedPass:PASSES[0].id;
 let selected=defaultPass,finished=false;

 const money=n=>new Intl.NumberFormat('en-GB').format(n);
 const amt=n=>'THB '+money(n);
 const make=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt)e.textContent=txt;return e;};
 function price(pass){return category.value?amt(RATES[pass.id][category.value]):('THB ')+money(Math.min(...Object.values(RATES[pass.id])))+'–'+money(Math.max(...Object.values(RATES[pass.id])))+('');}
 function updatePrices(){for(const label of root.children){const pass=PASSES.find(p=>p.id===label.dataset.pass);label.querySelector('.pass-price').textContent=price(pass);label.querySelector('.pass-rate-label').textContent='Draft fee';}}
 function updateSummary(){const pass=PASSES.find(p=>p.id===selected);open.disabled=!(pass&&category.value);
  summary.textContent=finished?('Preview complete. Nothing was submitted.'):pass&&category.value?
  ('Selected: ')+pass.title+' · '+CATEGORIES[category.value]+' · '+price(pass):
  ('Select your organisation type to continue. You can change the preselected programme.');
 }
 function labelContent(){const old=category.value;kinds();category.value=old;root.replaceChildren();PASSES.forEach(pass=>{
   const label=make('label','pass-card'),input=make('input'),body=make('span','pass-content');label.dataset.pass=pass.id;input.type='radio';input.name='pass';input.value=pass.id;input.checked=selected===pass.id;input.setAttribute('aria-label',pass.title);
   body.append(make('span','pass-days',pass.days+(' days')),make('span','pass-name',pass.title),make('span','pass-date',pass.date),make('span','pass-desc',pass.desc),make('span','pass-rate-label'),make('strong','pass-price'));
   label.append(input,body);root.append(label);});updatePrices();updateSummary();close.setAttribute('aria-label','Back to programme selection');}
 function kinds(){category.replaceChildren();category.append(new Option('Select organisation type',''));for(const [key,names] of Object.entries(CATEGORIES))category.append(new Option(names,key));}
 function renderReview(){const pass=PASSES.find(p=>p.id===selected);review.replaceChildren();for(const [key,val] of [['Programme',pass.title],['Dates',pass.date],['Organisation type',CATEGORIES[category.value]],['Draft fee',price(pass)]]){const row=make('div');row.append(make('dt','',key),make('dd','',val));review.append(row);}}
 root.addEventListener('change',e=>{if(e.target.name==='pass'){selected=e.target.value;finished=false;updateSummary();}});
 category.addEventListener('change',()=>{finished=false;updatePrices();updateSummary();});
 const form=document.querySelector('#registration-form'),error=document.querySelector('#application-error'),save=document.querySelector('#save-registration');
 const fields=form.elements, support=document.querySelector('#support-fields'),dietary=document.querySelector('#dietary-field'),level=document.querySelector('#level-field');
 const messages={
   duplicate_email:'This sample email is already registered. Use a different sample email.',
   invalid_email:'Check the email address.',
   required_fields:'Complete the required fields.',
   support_consent_required:'Please consent before saving allergy or accessibility details.',
   invalid_fields:'Check each field and its length.',
   invalid_pass:'Check your selected pass and attendee category.',
   edit_locked:'Your evidence has been submitted. Programme and attendee details are locked.',
   network:'Could not reach storage. Start the website using start-preview.cmd.'
 };
 function syncForm(){
   support.hidden=!fields.sensitive_consent.checked;
   fields.allergen.disabled=support.hidden;fields.access_support.disabled=support.hidden;
   if(support.hidden){fields.allergen.value='';fields.access_support.value='';}
   dietary.hidden=fields.meal_preference.value!=='other';fields.dietary_other.disabled=dietary.hidden;
   level.hidden=selected==='conference';fields.workshop_level.disabled=level.hidden;
 }

 form.addEventListener('change',syncForm);
 const firstStep=document.querySelector('#selection-step'),stepTitle=document.querySelector('#pass-modal-title');
 function goStep(details,updateURL=true){
   if(!authUser){openEmailGate();return;}
   hidePayment();
   emailEntry.hidden=true;
   if(details&&!(selected&&category.value))details=false;
   firstStep.hidden=details;panel.hidden=!details;
   if(details){syncForm();renderReview();}
   paintSteps(details?2:1);
   if(updateURL){const hash=details?'#details':'';if(location.hash!==hash)history.pushState(null,'',location.pathname+location.search+hash);}
   const target=details?stepTitle:document.querySelector('#pass-heading');
   target.tabIndex=-1;target.focus({preventScroll:true});stepNav.scrollIntoView({block:'start'});
 }
 open.addEventListener('click',()=>{if(!open.disabled){finished=false;updateSummary();goStep(true);}});

 // Step navigator shown at the top of steps 1-3. Steps 1-2 reopen a saved registration until evidence is submitted.
 const stepNav=make('nav','wizard-steps');stepNav.setAttribute('aria-label','Registration steps');
 const stepButtons=['Programme','Attendee details','Payment evidence','Review and confirm'].map((text,i)=>{
   const b=make('button','wizard-step');b.type='button';b.dataset.step=String(i+1);
   b.append(make('span','wizard-step-num',String(i+1)),make('span','wizard-step-label',text));stepNav.append(b);return b;});
 const stepNote=make('p','wizard-steps-note','Programme and attendee details are locked after evidence is submitted.');stepNav.append(stepNote);
 let loadedFor=null;
 function paintSteps(current){
   const reg=authUser?.registration, locked=(reg||payment)?.status==='pending_review';
   const reach=[!!authUser&&!locked,!!authUser&&!locked&&!!(reg||selected&&category.value),!!(reg||payment),evidenceReady()];
   stepButtons.forEach((b,i)=>{const here=i+1===current;b.disabled=!here&&!reach[i];
     if(here)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');});
   stepNote.hidden=!locked;
   [firstStep.querySelector('.guide-body'),panel.querySelector('.wizard-form-card'),pay.querySelector('.wizard-form-card'),reviewStep.querySelector('.wizard-form-card')][current-1].prepend(stepNav);
 }
 async function loadSaved(){
   const reg=authUser?.registration;
   if(!reg||loadedFor===reg.reference)return true;
   try{
     const saved=(await payApi('/api/email-demo/registration',{})).fields;
     selected=saved.pass_type;finished=false;labelContent();category.value=saved.category;updatePrices();updateSummary();
     form.reset();
     for(const [name,value] of Object.entries(saved)){
       const field=fields[name];if(!field||name==='participation')continue;
       if(field.type==='checkbox')field.checked=!!value;else field.value=value??'';
     }
     fields.email.value=authUser.email;
     syncForm();loadedFor=reg.reference;return true;
   }catch(err){
     if(err.message==='edit_locked'){reg.status='pending_review';paintPayment();paintSteps(3);}
     payError.textContent=editMessage(err.message);return false;
   }
 }
 stepNav.addEventListener('click',async e=>{
   const b=e.target.closest('.wizard-step');
   if(!b||b.disabled||b.hasAttribute('aria-current'))return;
   const step=Number(b.dataset.step);
   if(step===4){showReview();return;}
   if(step===3){if(!reviewStep.hidden)backToPayment();else if(authUser?.registration)payView(authUser.registration,'');return;}
   if(!await loadSaved())return;
   goStep(step===2);
 });
 close.addEventListener('click',()=>{if(!save.disabled)goStep(false);});

 const pay=document.querySelector('#payment-step'), payTitle=document.querySelector('#payment-title');
 const resumeForm=document.querySelector('#resume-form'), resumeInput=document.querySelector('#resume-url');
 const payDetails=document.querySelector('#payment-details'), uploadForm=document.querySelector('#evidence-form');
 const payError=document.querySelector('#payment-error'), privateLink=document.querySelector('#private-link');
 const copied=document.querySelector('#copied-resume');
 let payment=null, key='', paymentEpoch=0;
 const payMsg={
   invalid_resume:'Invalid link or registration not found. Use the private link saved after registration.',
   invalid_evidence:'Choose a PDF, JPG or PNG file up to 5 MB.',
   request_too_large:'The attached file exceeds the size limit.',
   invalid_transfer_time:'Enter a valid transfer date and time.',
   evidence_exists:'Evidence is already attached. Check the status.',
   required_fields:'Complete the required fields and confirm that the file is a sample.',
   offline:'Cannot reach the local prototype. Try again.'
 };
 const payErrorText=code=>(payMsg[code]||payMsg.offline);
 function paintPayment(){
   if(!payment)return;
   const pass=PASSES.find(p=>p.id===payment.pass_type);
   document.querySelector('#pay-ref').textContent=payment.reference;
   document.querySelector('#pay-track').textContent=pass?.title||'';
   document.querySelector('#pay-fee').textContent=amt(payment.fee_draft);
   const uploaded=payment.status==='pending_review';
   document.querySelector('#pay-status').textContent=uploaded?('Awaiting review'):('Awaiting proof of payment');
   editBtn.hidden=uploaded||!authUser;
   uploadForm.hidden=uploaded||!editArea.hidden;
   document.querySelector('#evidence-confirmed').hidden=!uploaded;
 }
 function payView(data=null,secret='',setHistory=true){
   paymentEpoch++;
   payment=data;key=secret;resetEdit();
   firstStep.hidden=true;panel.hidden=true;pay.hidden=false;emailEntry.hidden=true;reviewStep.hidden=true;
   payDetails.hidden=!data;resumeForm.hidden=!!data;
   payError.textContent='';copied.textContent='';
   resumeForm.reset();uploadForm.reset();
   const link=new URL('register.html',location.href);
   link.hash=data&&secret?'payment/'+data.reference+'/'+secret:'payment';
   privateLink.value=data&&secret?link.href:'';privateLink.type='password';
   document.querySelector('#resume-box').hidden=!secret;
   if(setHistory&&location.hash!=='#payment')history.pushState(null,'',location.pathname+location.search+'#payment');
   paintPayment();paintSteps(3);
   payTitle.focus({preventScroll:true});stepNav.scrollIntoView({block:'start'});
 }
 function hidePayment(){
   paymentEpoch++;
   payment=null;key='';resetEdit();pay.hidden=true;reviewStep.hidden=true;privateLink.value='';privateLink.type='password';
   uploadForm.reset();resumeForm.reset();payError.textContent='';copied.textContent='';
 }
 async function payApi(route,data){
   const resp=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
   const payload=await resp.json();
   if(!resp.ok)throw new Error(payload.error||'offline');
   return payload;
 }
 function getCredentials(hash){
   const m=/^#payment\/(HIH-[A-F0-9]{12})\/([A-Za-z0-9_-]{43})$/.exec(hash);
   if(!m)throw new Error('invalid_resume');
   return {reference:m[1],resume_key:m[2]};
 }
 async function openPrivateLink(hash){
   const epoch=paymentEpoch;
   try{
     const credentials=getCredentials(hash);
     const result=await payApi('/api/registration-status',credentials);
     if(epoch===paymentEpoch)payView(result,credentials.resume_key,false);
   }catch(e){if(epoch===paymentEpoch)payError.textContent=payErrorText(e.message);}
 }
 function applyPaymentHash(){
   if(!location.hash.startsWith('#payment'))return false;
   const hash=location.hash;
   if(hash!=='#payment')history.replaceState(null,'',location.pathname+location.search+'#payment');
   payView(null,'',false);
   if(hash!=='#payment')openPrivateLink(hash);
   return true;
 }
 document.querySelector('#resume-entry').addEventListener('click',e=>{e.preventDefault();payView();});
 document.querySelector('#exit-payment').addEventListener('click',()=>{hidePayment();location.assign('index.html');});
 resumeForm.addEventListener('submit',async e=>{
   e.preventDefault();
   try{
     const url=new URL(resumeInput.value.trim(),location.href);
     if(url.origin!==location.origin||!url.pathname.endsWith('/register.html'))throw new Error('invalid_resume');
     await openPrivateLink(url.hash);
   }catch(e){payError.textContent=payErrorText(e.message);}
 });
 document.querySelector('#show-resume').addEventListener('click',()=>{privateLink.type=privateLink.type==='password'?'text':'password';});
 document.querySelector('#copy-resume').addEventListener('click',async ()=>{
   try{await navigator.clipboard.writeText(privateLink.value);copied.textContent='Private link copied.';}
   catch{privateLink.type='text';privateLink.focus();privateLink.select();copied.textContent='Copy the selected link.';}
 });
 // Step 3 only collects the evidence; step 4 shows everything and sends it after confirmation.
 const reviewStep=document.querySelector('#review-step'),reviewTitle=document.querySelector('#review-title');
 const reviewError=document.querySelector('#review-error'),confirmBtn=document.querySelector('#review-confirm');
 const MEALS={standard:'Standard',vegetarian:'Vegetarian',vegan:'Vegan',halal:'Halal',other:'Other'};
 function evidenceFile(){
   const file=uploadForm.elements.evidence.files[0];
   return file&&file.size>=24&&file.size<=5*1024*1024&&/\.(pdf|jpe?g|png)$/i.test(file.name)?file:null;
 }
 function evidenceReady(){return !!(payment&&payment.status!=='pending_review'&&evidenceFile()&&uploadForm.checkValidity());}
 function fillList(list,rows){
   list.replaceChildren();
   for(const [label,value] of rows){const row=make('div');row.append(make('dt','',label),make('dd','',value||'—'));list.append(row);}
 }
 async function showReview(){
   payError.textContent='';
   if(!payment||payment.status==='pending_review')return;
   if(!evidenceFile()){payError.textContent=payErrorText('invalid_evidence');return;}
   if(!uploadForm.reportValidity())return;
   const epoch=paymentEpoch,field=uploadForm.elements,file=evidenceFile();
   let saved=null;
   if(authUser?.registration?.reference===payment.reference){
     try{saved=(await payApi('/api/email-demo/registration',{})).fields;}
     catch(err){if(err.message==='edit_locked'){await refreshPayment();return;}}
   }
   if(epoch!==paymentEpoch)return;
   const pass=PASSES.find(p=>p.id===payment.pass_type);
   fillList(document.querySelector('#review-programme'),[
     ['Registration reference',payment.reference],['Programme',pass?.title],['Dates',pass?.date],
     ...(saved?[['Organisation type',CATEGORIES[saved.category]]]:[]),['Draft fee',amt(payment.fee_draft)]]);
   document.querySelector('#review-attendee-block').hidden=!saved;
   if(saved)fillList(document.querySelector('#review-attendee'),[
     ['Name',[saved.first_name,saved.last_name].filter(Boolean).join(' ')],['Badge name',saved.badge_name],
     ['Email',authUser.email],['Phone',saved.phone],['Country',saved.country],
     ['Organisation / institution',saved.affiliation],['Job title / programme',saved.job_title],
     ['Meal preference',saved.meal_preference==='other'?'Other: '+(saved.dietary_other||''):MEALS[saved.meal_preference]],
     ['Allergy or accessibility details',saved.allergen||saved.access_support?'Provided':'None'],
     ['Receipt requested',saved.receipt_requested?'Yes':'No']]);
   const when=field.transferred_at.value.replace('T',' ');
   fillList(document.querySelector('#review-evidence'),[
     ['Transfer date and time',when+' (Thailand time)'],['File',file.name+' · '+(file.size<1024*1024?Math.max(1,Math.round(file.size/1024))+' KB':(file.size/1024/1024).toFixed(1)+' MB')],
     ['Sample file confirmed','Yes']]);
   reviewError.textContent='';
   pay.hidden=true;reviewStep.hidden=false;paintSteps(4);
   reviewTitle.focus({preventScroll:true});stepNav.scrollIntoView({block:'start'});
 }
 function backToPayment(){
   reviewStep.hidden=true;pay.hidden=false;paintSteps(3);
   payTitle.focus({preventScroll:true});stepNav.scrollIntoView({block:'start'});
 }
 async function refreshPayment(){
   const data=payment,secret=key,epoch=paymentEpoch;
   try{
     const newest=await payApi('/api/registration-status',secret?{reference:data.reference,resume_key:secret}:{reference:data.reference});
     if(epoch===paymentEpoch){if(authUser?.registration)authUser.registration=newest;payView(newest,secret,false);}
   }catch{if(epoch===paymentEpoch)payError.textContent=payErrorText('offline');}
 }
 uploadForm.addEventListener('submit',e=>{e.preventDefault();showReview();});
 uploadForm.addEventListener('change',()=>{if(payment)paintSteps(3);});
 document.querySelector('#review-back').addEventListener('click',backToPayment);
 confirmBtn.addEventListener('click',async()=>{
   const data=payment, secret=key, epoch=paymentEpoch, field=uploadForm.elements, file=evidenceFile();
   if(!data||data.status==='pending_review'||!file)return;
   reviewError.textContent='';confirmBtn.disabled=true;
   try{
     const attachment=await new Promise((resolve,reject)=>{
       const reader=new FileReader();
       reader.onload=()=>resolve(String(reader.result).split(',')[1]);
       reader.onerror=reject;reader.readAsDataURL(file);
     });
     const result=await payApi('/api/payment-evidence',{reference:data.reference,resume_key:secret,attachment,
       transferred_at:field.transferred_at.value,sample_ack:field.sample_ack.checked});
     if(epoch===paymentEpoch){
       if(authUser?.registration)authUser.registration=result;
       payView(result,secret,false);document.querySelector('#evidence-confirmed').scrollIntoView({block:'nearest'});
     }
   }catch(err){
     if(epoch===paymentEpoch){
       if(err.message==='evidence_exists')await refreshPayment();
       else reviewError.textContent=payErrorText(err.message);
     }
   }finally{confirmBtn.disabled=false;}
 });


 const emailEntry=document.querySelector('#email-entry'),authForm=document.querySelector('#email-login-form');
 const authError=document.querySelector('#email-auth-error'),inbox=document.querySelector('#email-demo-inbox');
 const account=document.querySelector('#email-account'),emailLink=document.querySelector('#email-demo-link');
 let authUser=null,authEpoch=0;
 const authMessages={
   demo_email_only:'Use a sample address ending in .invalid, e.g. attendee@example.invalid.',
   invalid_signin:'This link is invalid, expired or already used. Request a new link.',
   signin_required:'Your session has expired. Please sign in again.',
   signin_email_mismatch:'The application email must match your sign-in email.',
   offline:'The sign-in service is unavailable. Try again.'
 };
 function authMessage(code){return(authMessages[code]||authMessages.offline);}
 function openEmailGate(){
   hidePayment();
   firstStep.hidden=true;panel.hidden=true;emailEntry.hidden=false;account.hidden=true;
 }
 function setAccount(data){
   authUser=data?.signed_in?data:null;
   account.hidden=!authUser;
   document.querySelector('#signed-in-address').textContent=authUser?.email||'';
   fields.email.readOnly=!!authUser;
   if(authUser)fields.email.value=authUser.email;
   else fields.email.value='';
 }
 async function getAccount(){return await payApi('/api/email-demo/session',{});}
 function authLanding(data){
   setAccount(data);
   if(!authUser){openEmailGate();return;}
   if(authUser.registration){payView(authUser.registration,'',false);return;}
   goStep(false,false);
 }

 const editBtn=document.querySelector('#open-registration-edit');
 const editArea=document.querySelector('#registration-edit');
 const editForm=document.querySelector('#edit-registration-form');
 const editError=document.querySelector('#edit-error');
 const editSaved=document.querySelector('#edit-saved-status');
 const editCancel=document.querySelector('#cancel-registration-edit');
 const editMsg={
   edit_locked:'Your evidence has been submitted. Self-service editing is locked.',
   invalid_fields:'Check the format and length of the values entered.',
   required_fields:'Complete all required fields.',
   signin_required:'Sign in again using the same email address.',
   not_found:'The preview server is out of date. Close start-preview.cmd and open it again.'
 };
 function editMessage(err){return(editMsg[err]||authMessages.offline);}
 function resetEdit(){
   editArea.hidden=true;editForm.reset();editError.textContent='';editSaved.textContent='';
 }
 editBtn.addEventListener('click',async()=>{
   resetEdit();
   editBtn.disabled=true;
   const epoch=paymentEpoch;
   try{
     const out=await payApi('/api/email-demo/edit',{});
     if(epoch!==paymentEpoch)return;
     for(const [name,value] of Object.entries(out.fields))if(editForm.elements[name])editForm.elements[name].value=value;
     uploadForm.hidden=true;
     editArea.hidden=false;
     editForm.elements.first_name.focus();
   }catch(ex){if(epoch===paymentEpoch)editSaved.textContent=editMessage(ex.message);}
   finally{editBtn.disabled=false;}
 });
 function closeEdit(){
   resetEdit();
   paintPayment();
   editBtn.focus();
 }
 editCancel.addEventListener('click',closeEdit);
 editForm.addEventListener('submit',async e=>{
   e.preventDefault();editError.textContent='';
   const epoch=paymentEpoch,button=editForm.querySelector('button[type=submit]');button.disabled=true;
   try{
     await payApi('/api/email-demo/edit',{fields:Object.fromEntries(new FormData(editForm))});
     if(epoch===paymentEpoch){closeEdit();editSaved.textContent='Changes saved.';}
   }catch(ex){if(epoch===paymentEpoch)editError.textContent=editMessage(ex.message);}
   finally{button.disabled=false;}
 });

 function fragmentSignin(){
   const hash=location.hash;
   if(!hash.startsWith('#signin/'))return null;
   history.replaceState(null,'',location.pathname+location.search);
   return hash.slice(8);
 }
 async function startAuth(){
   const token=fragmentSignin(), epoch=++authEpoch;
   if(!token&&location.hash==='#payment'){
     payView(null,'',false);
     try{
       const data=await getAccount();
       if(epoch===authEpoch&&data?.signed_in&&data.registration)authLanding(data);
     }catch{}
     return;
   }
   if(!token&&applyPaymentHash())return;
   openEmailGate();
   try{
     if(token)await payApi('/api/email-demo/verify',{token});
     const data=await getAccount();
     if(epoch===authEpoch)authLanding(data);
   }catch(e){if(epoch===authEpoch)authError.textContent=authMessage(e.message);}
 }
 authForm.addEventListener('submit',async e=>{
   e.preventDefault();authError.textContent='';inbox.hidden=true;emailLink.removeAttribute('href');
   const submit=authForm.querySelector('button');
   submit.disabled=true;
   try{
     const result=await payApi('/api/email-demo/request',{email:document.querySelector('#email-login-address').value});
     emailLink.href='#signin/'+result.demo_token;inbox.hidden=false;emailLink.focus();
   }catch(err){authError.textContent=authMessage(err.message);}
   finally{submit.disabled=false;}
 });
 emailLink.addEventListener('click',e=>{
   e.preventDefault();
   const token=new URL(emailLink.href).hash.slice(8);
   inbox.hidden=true;emailLink.removeAttribute('href');
   authError.textContent='';
   history.replaceState(null,'',location.pathname+location.search+'#signin/'+token);
   startAuth();
 });
 document.querySelector('#email-old-resume').addEventListener('click',e=>{e.preventDefault();payView();});
 document.querySelector('#email-logout').addEventListener('click',async ()=>{
   try{await payApi('/api/email-demo/signout',{});}
   catch{payError.textContent=authMessage('offline');return;}
   authEpoch++;setAccount(null);form.reset();authForm.reset();inbox.hidden=true;emailLink.removeAttribute('href');
   selected=defaultPass;finished=false;loadedFor=null;labelContent();history.replaceState(null,'',location.pathname+location.search);openEmailGate();
 });
 addEventListener('popstate',()=>{
   const reg=authUser?.registration;
   if(location.hash==='#payment'&&reg){payView(reg,'',false);return;}
   if(applyPaymentHash())return;
   if(reg&&loadedFor===reg.reference){goStep(location.hash==='#details',false);return;}
   if(authUser)authLanding(authUser);else openEmailGate();
 });

const helpCopy={"category":"Select the government, private-sector or student category used for your registration fee.","programme":"Choose one programme: workshops on 27–28 April, conference on 29–30 April, or both on 27–30 April.","first_name":"Enter your given name as it should appear in the register. Omit the title and surname.","last_name":"Enter the surname you use for registration.","badge_name":"Leave blank to use your registered name. Fill this only if you want a different name on your badge.","email":"Enter a contact email. This prototype does not send messages.","phone":"Enter a phone number where we can reach you during the event. Include the country code for international numbers.","country":"Enter your country, e.g. Thailand. Do not enter a passport number.","affiliation":"Enter the full organisation or university name. Use Independent if not affiliated.","job_title":"Enter your job title or programme, e.g. Data Analyst or MSc Health Informatics.","participation":"Choose Presenter only if you have submitted or were invited to present. This does not submit an abstract.","abstract_reference":"Enter the reference from the abstract system, if available.","workshop_level":"Used to plan workshop activities, not to determine eligibility.","receipt_requested":"Select if you need reimbursement paperwork. No tax ID or address is collected now.","meal_preference":"Choose your meal preference. Use the separate allergen field for food allergies.","dietary_other":"Describe your meal preference briefly. Do not include medical information.","sensitive_consent":"Optional. Select only if you want your allergy or accessibility details to be stored.","allergen":"List items to avoid, e.g. peanuts or shrimp. No medical certificate is needed.","access_support":"Describe accommodations, such as step-free access or front-row seating, without disclosing a diagnosis.","notice_ack":"Acknowledge that the sample registration will be saved on this computer. This is not a live application."};
 const helpWidgets=[];

 const guide=make('dialog','field-guide');guide.id='field-guide';
 guide.setAttribute('aria-labelledby','field-guide-title');guide.setAttribute('aria-describedby','field-guide-text');
 const guideContent=make('div','field-guide-content');
 const guideTitle=make('h3','','');guideTitle.id='field-guide-title';
 const guideText=make('p','','');guideText.id='field-guide-text';
 const guideClose=make('button','button primary','');guideClose.type='button';guideClose.id='field-guide-close';guideClose.autofocus=true;
 guideContent.append(guideTitle,guideText,guideClose);guide.append(guideContent);document.body.append(guide);
 let activeHelp=null;
 function renderGuide(){
   if(!activeHelp)return;
   const {btn,note}=activeHelp;
   guideTitle.textContent=btn.getAttribute('aria-label');
   guideText.textContent=note.textContent;
   guideClose.textContent='Close';
 }
 guideClose.addEventListener('click',()=>guide.close());
 guide.addEventListener('click',e=>{if(e.target===guide)guide.close()});
 guide.addEventListener('close',()=>{const previous=activeHelp;activeHelp=null;if(previous){previous.btn.setAttribute('aria-expanded','false');previous.btn.focus()}});

 function installHelp(anchor,key,container){
   const field=helpCopy[key];if(!anchor||!field)return;
   const btn=make('button','field-help-button','?'), note=make('small','field-help-text'),id='help-'+key;
      btn.type='button';btn.setAttribute('aria-controls','field-guide');btn.setAttribute('aria-haspopup','dialog');btn.setAttribute('aria-expanded','false');
   note.id=id;note.hidden=true;
   btn.addEventListener('click',()=>{activeHelp={btn,note};renderGuide();btn.setAttribute('aria-expanded','true');guide.showModal()});
if(container){container.append(btn);container.parentElement.append(note);}
   else{
     const wrapper=make('div','field-help-wrap field-help-inline');
     const row=make('div','field-help-row');
     const control=anchor.querySelector('input:not([type=checkbox]),select,textarea');
     anchor.parentNode.insertBefore(wrapper,anchor);
     wrapper.append(row);
     row.append(anchor,btn);
     if(control){
       control.id=control.id||'reg-field-'+key;
       anchor.htmlFor=control.id;
       wrapper.append(control);
     }
     wrapper.append(note);
   }
   if(key==='category')category.setAttribute('aria-describedby',id);
   else if(key==='programme')root.setAttribute('aria-describedby',id);
   else fields[key]?.setAttribute('aria-describedby',id);
   helpWidgets.push({anchor,btn,note,field});
 }
 installHelp(category.closest('label'),'category');
 const legend=document.querySelector('#programme-legend');installHelp(legend,'programme',legend);
 for(const key of Object.keys(helpCopy)){if(fields[key])installHelp(fields[key].closest('label'),key);}
 function translateHelp(){
   for(const {anchor,btn,note,field} of helpWidgets){
     const label=anchor.querySelector('[data-locale="en"]')?.textContent?.trim()||'';
     btn.setAttribute('aria-label',('Help: ')+label);
     note.textContent=field;
   }
 }
 form.addEventListener('submit',async e=>{
   e.preventDefault();if(save.disabled||!form.reportValidity())return;
   save.disabled=true;error.textContent='';
   const data=Object.fromEntries(new FormData(form));
   for(const k of ['receipt_requested','notice_ack','sensitive_consent'])data[k]=fields[k].checked;
   data.locale='en';data.pass_type=selected;data.category=category.value;
   try{
     const response=await fetch('/api/registrations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
     const result=await response.json();
     if(!response.ok){if(result.error==='signin_required'||result.error==='signin_email_mismatch'){setAccount(null);openEmailGate();authError.textContent=authMessage(result.error);}else error.textContent=(messages[result.error]||messages.network);return;}
     if(!result.resume_key&&!result.updated){error.textContent=messages.network;return;}
     form.reset();loadedFor=null;if(authUser)authUser.registration=result;payView(result,result.resume_key||'');
   }catch(_){error.textContent=messages.network;}
   finally{save.disabled=false;}
 });
 labelContent();translateHelp();startAuth();
})();