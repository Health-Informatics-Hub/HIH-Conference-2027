"use strict";
(() => {
 const $=s=>document.querySelector(s), form=$('#present-form'), f=form.elements;
 const status=$('#submit-status'), login=$('#submit-login'), auth=$('#submit-auth'), workspace=$('#submit-workspace');
 const tokenButton=$('#submit-token'), account=$('#submit-account');
 let token=null, loadedUser=null, busy=false;
 const profileFields=['presenter','affiliation','category','job_title','phone','country','badge_name'];
 function fillProfile(profile){
   for(const key of profileFields)if(!f[key].value && profile?.[key])f[key].value=profile[key];
 }
 const human={signin_required:'Sign in again before submitting.',invalid_submission:'Check the required details and file or link.',support_consent_required:'Agree to store allergy or accessibility details before submitting them.',invalid_material:'Use a valid PDF, or a PPTX for 3-Minute Talk, up to 8 MB. Links must use HTTPS.',request_too_large:'The file exceeds the 8 MB preview limit.',invalid_email:'Use a sample email ending in .invalid.',track_already_submitted:'This email has already entered this track. Each email can enter each track once.',storage_failed:'Local storage is unavailable. Try again.',offline:'The local preview server is not ready. Please reopen it with start-preview.cmd.'};
 const report=(s,bad=false)=>{status.textContent=s;status.dataset.error=bad?'1':'0';};
 const reportError=e=>report(human[e.message]||'Could not complete that step. Check the details and try again.',true);
 async function api(path, data={}){
   let r,out;
   try{r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});out=await r.json();}
   catch{throw new Error('offline');}
   if(!r.ok)throw new Error(out.error||'offline');
   return out;
 }
 const label=track=>track==='eposter'?'E-poster':'3-Minute Talk';
 function sync(){
   const track=f.track.value, link=f.method.value==='link';
   $('#submit-track-title').textContent=track?label(track)+' details':'Presentation details';
   $('#submit-file-box').hidden=link;f.attachment.disabled=link;f.attachment.required=!link;
   $('#submit-link-box').hidden=!link;f.material_url.disabled=!link;f.material_url.required=link;
   f.attachment.accept=track==='talk'?'.pdf,.pptx':'.pdf';
   $('#submit-format').textContent=track==='talk'?'PPTX or PDF, up to 8 MB.':'PDF, up to 8 MB.';
   const other=f.meal_preference.value==='other', consent=f.sensitive_consent.checked;
   $('#submission-dietary').hidden=!other;f.dietary_other.disabled=!other;
   $('#submission-support').hidden=!consent;f.allergen.disabled=!consent;f.access_support.disabled=!consent;
   if(!consent){f.allergen.value='';f.access_support.value='';}
   if(!other)f.dietary_other.value='';
 }
 function dropEnteredTrack(){
   if(!f.track.selectedOptions[0]?.disabled)return;
   f.track.value='';f.attachment.value='';sync();report(human.track_already_submitted,true);
 }
 function applyHash(){
   const t=location.hash.slice(1);
   if(['eposter','talk'].includes(t)){if(f.track.value!==t)f.attachment.value='';f.track.value=t;sync();dropEnteredTrack();}
 }
 function historyRows(items){
   const ul=$('#submit-references');ul.replaceChildren();
   for(const item of items){
     const row=document.createElement('li');
     row.textContent=item.reference+' · '+label(item.track)+' · '+item.title+' · Received in preview';
     ul.append(row);
   }
   $('#submit-history').hidden=!items.length;
   const entered=new Set(items.map(item=>item.track));
   for(const option of f.track.options)if(option.value){option.disabled=entered.has(option.value);option.textContent=label(option.value)+(option.disabled?' (already entered)':'');}
   dropEnteredTrack();
 }
 async function refresh(){
   const u=await api('/api/email-demo/session');
   loadedUser=u.signed_in?u.email:null;
   auth.hidden=!!loadedUser;workspace.hidden=!loadedUser;account.textContent=loadedUser||'';f.email.value=loadedUser||'';
   if(loadedUser){
     const info=await api('/api/presentations/list');
     fillProfile(info.profile);
     historyRows(info.submissions);
   }
   else historyRows([]);
 }
 login.addEventListener('submit',async e=>{
   e.preventDefault();if(busy)return;busy=true;token=null;tokenButton.hidden=true;report('');
   const button=login.querySelector('button');button.disabled=true;
   try{token=(await api('/api/email-demo/request',{email:login.elements.email.value})).demo_token;tokenButton.hidden=false;tokenButton.focus();}
   catch(err){reportError(err);}finally{busy=false;button.disabled=false;}
 });
 tokenButton.addEventListener('click',async ()=>{
   if(!token||busy)return;busy=true;tokenButton.disabled=true;
   try{await api('/api/email-demo/verify',{token});token=null;tokenButton.hidden=true;await refresh();(profileFields.map(key=>f[key]).find(field=>field.required&&!field.value)||f.track).focus();}
   catch(err){reportError(err);}finally{busy=false;tokenButton.disabled=false;}
 });
 $('#submit-signout').addEventListener('click',async ()=>{
   if(busy)return;busy=true;
   try{await api('/api/email-demo/signout');form.reset();applyHash();sync();await refresh();report('');}
   catch(err){reportError(err);}finally{busy=false;}
 });
 form.addEventListener('change', e=>{if(e.target===f.track)f.attachment.value='';sync();});
 form.addEventListener('submit',async e=>{
   e.preventDefault();if(!loadedUser||busy)return;busy=true;report('');
   const button=form.querySelector('button[type=submit]');button.disabled=true;
   try{
     const data=Object.fromEntries(new FormData(form));delete data.attachment;data.ack=f.ack.checked;data.sensitive_consent=f.sensitive_consent.checked;data.receipt_requested=f.receipt_requested.checked;
     if(data.method==='file'){
       const file=f.attachment.files[0];
       if(!file||file.size>8*1024*1024)throw new Error('request_too_large');
       data.filename=file.name;
       data.file_data=await new Promise((resolve,reject)=>{
         const reader=new FileReader();reader.onerror=()=>reject(new Error('invalid_material'));
         reader.onload=()=>resolve(String(reader.result).split(',',2)[1]);reader.readAsDataURL(file);
       });
     }
     const out=await api('/api/presentations',data);
     form.reset();f.email.value=loadedUser;fillProfile(data);sync();
     report('Saved locally. Your demo submission reference is '+out.reference+'.');
     try{historyRows((await api('/api/presentations/list')).submissions);}catch{}
   }catch(err){reportError(err);}
   finally{busy=false;button.disabled=false;}
 });
 addEventListener('hashchange',applyHash);applyHash();sync();refresh().catch(reportError);
})();
