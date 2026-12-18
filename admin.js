'use strict';
const $=id=>document.getElementById(id);
const label={
  '':'All statuses',all:'All records',pending_review:'Needs review',awaiting_payment:'Awaiting proof',
  confirmed:'Payment confirmed',needs_follow_up:'Needs follow-up',shortlisted:'Shortlisted',not_selected:'Not selected',
  both:'Workshop + Conference',workshop:'Workshop',conference:'Conference',eposter:'E-poster',talk:'3-Minute Talk',
  government:'Government',private:'General public / private sector',student:'Student'
};
const states={attendees:['pending_review','awaiting_payment','confirmed','needs_follow_up'],
  entries:['pending_review','shortlisted','needs_follow_up','not_selected']};
const decisions={attendees:['confirmed','needs_follow_up'],entries:['shortlisted','not_selected','needs_follow_up']};
let kind='attendees',page=1,version=null,reference=null,sequence=0,detailSequence=0;
const message=(msg='',inside=false)=>$(inside?'detail-message':'message').textContent=msg;
function make(tag,text,cls){
  const item=document.createElement(tag); if(text!==undefined)item.textContent=text;
  if(cls)item.className=cls; return item;
}
function option(value,text){return new Option(text,value);}
function formatDate(value){
  if(!value)return '—';
  const parsed=new Date(value); return Number.isNaN(parsed.getTime())?value:new Intl.DateTimeFormat('en-GB',{
    dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Bangkok'}).format(parsed);
}
async function api(action,body={},download=false){
  const response=await fetch('/api/admin/'+action,{method:'POST',headers:{'Content-Type':'application/json'},
    cache:'no-store',body:JSON.stringify(body)});
  if(!response.ok){
    const details=await response.json().catch(()=>({}));
    if(response.status===401&&action!=='login'){if($('detail').open)$('detail').close();showLogin();}
    throw new Error(details.error||'Request could not be completed.');
  }
  if(!download)return response.json();
  const name=/filename="([a-zA-Z0-9_.-]+)"/.exec(response.headers.get('Content-Disposition')||'');
  const object=URL.createObjectURL(await response.blob());
  const link=make('a');link.href=object;link.download=name?.[1]||'HIH-download'; document.body.append(link);
  link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(object),2000);
}
function showLogin(){sequence++;$('dashboard').hidden=true;$('signout').hidden=true;$('rows').replaceChildren();$('login').hidden=false;}
function query(){return {kind,page,search:$('search').value.trim(),state:$('state').value};}
function switchKind(value){
  kind=value;page=1;$('search').value='';
  $('state').replaceChildren(option('',label['']),...states[kind].map(x=>option(x,label[x])));
  for(const key of Object.keys(states))$(key).setAttribute('aria-pressed',String(key===kind));
  refresh();
}
function showDashboard(){$('login').hidden=true;$('signout').hidden=false;$('dashboard').hidden=false;switchKind('attendees');}
async function refresh(){
  const serial=++sequence;message(''); $('prev').disabled=$('next').disabled=true;
  $('rows').replaceChildren();$('result-count').textContent='Loading records…';
  try{
    const result=await api('queue',query());
    if(serial!==sequence)return;
    page=result.page;
    $('counts').replaceChildren();
    for(const name of ['all',...states[kind]]){
      const count=name==='all'?Object.values(result.counts).reduce((a,b)=>a+b,0):(result.counts[name]||0);
      const button=make('button');button.type='button';
      button.append(make('strong',count),make('span',label[name]));
      button.setAttribute('aria-pressed',String($('state').value===(name==='all'?'':name)));
      button.onclick=()=>{$('state').value=name==='all'?'':name;page=1;refresh();};
      $('counts').append(button);
    }
    if(!result.rows.length){
      const tr=make('tr'),td=make('td','No matching records.');td.colSpan=5;tr.append(td);$('rows').append(tr);
    }
    for(const item of result.rows){
      const tr=make('tr'),person=make('td'),status=make('td'),actions=make('td');
      person.append(make('strong',item.name),make('small',item.reference+' · '+item.affiliation));
      const pill=make('span',label[item.state]||item.state,'ops-pill');pill.dataset.state=item.state;status.append(pill);
      const button=make('button','Open','ops-alt');button.setAttribute('aria-label','Open '+item.reference);
      button.onclick=()=>openDetail(item.reference);actions.append(button);
      tr.append(person,make('td',label[item.track]||item.track),status,make('td',formatDate(item.created_at)),actions);$('rows').append(tr);
    }
    $('prev').disabled=page<=1;$('next').disabled=page*25>=result.total;
    $('result-count').textContent=result.total?((page-1)*25+1)+'–'+Math.min(page*25,result.total)+' of '+result.total+' records':'0 records';
  }catch(error){if(serial===sequence){$('result-count').textContent='';message(error.message);}}
}
async function openDetail(ref){
  const serial=++detailSequence;const context=kind;
  try{
    const data=await api('detail',{kind:context,reference:ref});
    if(serial!==detailSequence||context!==kind)return;
    reference=ref;version=data.version; message('',true);
    const r=data.record;
    $('detail-ref').textContent=r.reference;$('detail-title').textContent=r.title||r.name;
    const details={Applicant:r.name,Email:r.email,Institution:r.affiliation,'Programme / track':label[r.track],Status:label[r.state],'Submitted (Bangkok)':formatDate(r.created_at)};
    if(kind==='attendees')Object.assign(details,{Category:label[r.category],Phone:r.phone,'Badge name':r.badge_name,Position:r.job_title,Country:r.country,Fee:'THB '+r.fee_draft.toLocaleString('en-GB'),'Transfer time (Bangkok)':r.transfer_bangkok?.replace('T',' '),'Evidence received (Bangkok)':formatDate(r.received_at),'Receipt requested':r.receipt_requested?'Yes':'No'});
    else Object.assign(details,{Category:label[r.category],Phone:r.phone,Country:r.country,Position:r.job_title,'Badge name':r.badge_name,'Receipt requested':r.receipt_requested==null?'—':r.receipt_requested?'Yes (if attending separately)':'No',Abstract:r.abstract,Coauthors:r.coauthors,Keywords:r.keywords});
    $('fields').replaceChildren(...Object.entries(details).flatMap(([key,val])=>[make('dt',key),make('dd',val||'—')]));
    $('material').replaceChildren();
    if(r.received_at||r.method==='file'){
      const button=make('button',r.received_at?'Download payment evidence':'Download submitted material','ops-alt');
      button.onclick=()=>api('download',{kind:context,reference:ref},true).catch(error=>message(error.message,true));$('material').append(button);
      $('material').append(make('small','Applicant uploads are not scanned. Open only on an approved workstation.'));
    }else if(r.material_url){
      try{
        const url=new URL(r.material_url);
        if(url.protocol==='https:'&&!url.username&&!url.password){
          const link=make('a','Open submitted link ('+url.hostname+')','ops-button');link.href=url.href;
          link.target='_blank';link.rel='noopener noreferrer';$('material').append(link,make('small','Applicant-supplied external link.'));
        }
      }catch{}
    }
    $('review').hidden=kind==='attendees'&&!r.received_at;
    $('decision').replaceChildren(option('','Select a decision'),...decisions[kind].map(x=>option(x,label[x])));
    $('decision').value=decisions[kind].includes(r.state)?r.state:'';
    $('note').value=data.note;
    $('history').replaceChildren(...(data.history.length?data.history.map(x=>make('li',
      formatDate(x.changed_at)+' · '+label[x.state]+(x.note?' · '+x.note:''))):[make('li','No decisions recorded yet.')]));
    if(!$('detail').open)$('detail').showModal();
  }catch(error){message(error.message,$('detail').open);}
}
$('login-form').onsubmit=async ev=>{
  ev.preventDefault();const button=ev.submitter;button.disabled=true;
  try{await api('login',{password:$('password').value});$('password').value='';showDashboard();}
  catch(error){message(error.message);}finally{button.disabled=false;}
};
$('signout').onclick=async()=>{try{await api('logout');showLogin();message('Signed out.');}catch(error){message(error.message);}};
$('filters').onsubmit=ev=>{ev.preventDefault();page=1;refresh();};
$('state').onchange=()=>{page=1;refresh();};
$('attendees').onclick=()=>switchKind('attendees');$('entries').onclick=()=>switchKind('entries');
$('prev').onclick=()=>{page=Math.max(1,page-1);refresh();};$('next').onclick=()=>{page++;refresh();};
$('export').onclick=async()=>{try{await api('export',query(),true);message('CSV downloaded. Keep it in a restricted location.');}catch(error){message(error.message);}};
$('review').onsubmit=async ev=>{
  ev.preventDefault();const button=ev.submitter;button.disabled=true;
  try{
    const ref=reference;
    await api('review',{kind,reference:ref,version,state:$('decision').value,note:$('note').value});
    $('detail').close();await refresh();message('Decision saved for '+ref+'.');
  }catch(error){message(error.message,true);}finally{button.disabled=false;}
};
api('session').then(session=>{if(session.signed_in)showDashboard();else{showLogin();$('setup').hidden=session.configured;}})
  .catch(error=>{showLogin();message(error.message);});
