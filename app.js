"use strict";
const days=document.querySelector('#days'), schedule=document.querySelector('#schedule');
let activeDay=0;
const agendaTracks=[
 {key:'workshop',en:'Workshop'},
 {key:'conference',en:'Conference'}
];
const agendaGlyphs={
 workshop:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6m-3-4v4M10 8l-2 2 2 2m4-4 2 2-2 2"/>',
 conference:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M6 10v1a6 6 0 0 0 12 0v-1m-6 7v4m-3 0h6"/>',
 collaboration:'<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="m10.8 7.3-4.6 8.5m7-8.5 4.6 8.5m-10.3 2.2h9"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
 break:'<path d="M4 8h13v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zm13 1h2a2 2 0 0 1 0 4h-2M3 21h17M8 3v2m4-2v2"/>',
 lunch:'<path d="M4 3v5a3 3 0 0 0 6 0V3M7 3v18M19 21V3c-3 2-4 5-4 9h4"/>',
 poster:'<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="9" cy="9" r="1"/><path d="m5 17 5-5 3 3 3-4 4 5"/>',
 document:'<path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6m-6 4h6"/>'
};
function agendaIcon(kind){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 svg.setAttribute('viewBox','0 0 24 24');
 svg.setAttribute('aria-hidden','true');
 svg.setAttribute('focusable','false');
 svg.setAttribute('class','agenda-icon');
 svg.innerHTML=agendaGlyphs[kind]; // Internal, static icon paths only.
 return svg;
}
function agendaText(tag,cls,content){
 const node=document.createElement(tag);
 node.className=cls;
 node.textContent=content;
 return node;
}
function trackFor(i){return agendaTracks[i<2?0:1];}
function drawDay(index){
 if(!days||!schedule)return;
 activeDay=index;
 const item=PROGRAM[index], track=trackFor(index);
 [...days.children].forEach((b,i)=>{
  b.setAttribute('aria-pressed',String(i===index));
  b.querySelector('.agenda-day-number').textContent='Day '+(i+1);
  b.querySelector('.agenda-day-date').textContent=PROGRAM[i].date;
  b.querySelector('.agenda-day-track').textContent=trackFor(i).en;
 });
 schedule.dataset.track=track.key;
 const head=document.createElement('header');
 head.className='agenda-panel-head';
 const headIcon=document.createElement('span');headIcon.className='agenda-panel-icon';headIcon.append(agendaIcon(track.key));
 const copy=document.createElement('div');copy.className='agenda-heading-copy';
 const meta=agendaText('p','agenda-panel-meta','Day '+(index+1)+' · '+item.date+' · '+track.en);
 const title=agendaText('h3','agenda-panel-title',item.title);
 copy.append(meta,title);
 const tz=agendaText('span','agenda-tz','UTC+7');tz.prepend(agendaIcon('clock'));
 head.append(headIcon,copy,tz);
 const timeline=document.createElement('ol');timeline.className='agenda-timeline';timeline.setAttribute('role','list');
 item.sessions.forEach(([clock,label,lead])=>{
  const kind=label==='Lunch'?'lunch':label==='Break'?'break':/e-poster/i.test(label)?'poster':/MoU/.test(label)?'document':/discussion|panel/i.test(label)?'collaboration':track.key;
  const row=document.createElement('li'); row.className='session agenda-session'; row.dataset.kind=kind;
  const time=document.createElement('span');time.className='agenda-time';
  const range=clock.split('–');
  if(range.length===2){
   const times=range.map(value=>{const el=document.createElement('time');el.dateTime=value;el.textContent=value;return el;});
   time.append(times[0],'–',times[1]);
  } else {time.textContent=clock;}
  const mark=document.createElement('span');mark.className='agenda-session-mark';mark.append(agendaIcon(kind));
  const cell=agendaText('span','agenda-session-title',label);
  if(lead)cell.append(agendaText('small','agenda-session-lead',lead));
  row.append(time,mark,cell);
  timeline.append(row);
 });
 schedule.replaceChildren(head,timeline);
}

if(days && typeof PROGRAM!=='undefined') PROGRAM.forEach((_,i)=>{
 const b=document.createElement('button');b.type='button';b.dataset.track=trackFor(i).key;b.setAttribute('aria-controls','schedule');
 const mark=document.createElement('span');mark.className='agenda-day-icon';mark.append(agendaIcon(trackFor(i).key));
 const top=document.createElement('span');top.className='agenda-day-top';top.append(mark,agendaText('span','agenda-day-number',''));
 b.append(top,agendaText('span','agenda-day-date',''),agendaText('span','agenda-day-track',''));
 b.addEventListener('click',()=>drawDay(i));days.append(b);
});
if(days) drawDay(0);
if(document.body.classList.contains('hih-motion-home')){
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 if('IntersectionObserver' in window){
  const seen=new IntersectionObserver(entries=>{
   for(const {isIntersecting,target} of entries){
    if(!isIntersecting)continue;
    if(!reduced.matches)target.classList.add('hih-revealed');
    seen.unobserve(target);
   }
  },{threshold:.1});
  document.querySelectorAll('#about .hub-identity,#about .about-copy,#about .hub-metrics > div,#about .hub-mission h3,#about .mission-grid article,#program .wrap > .eyebrow,#program h2,#program #days,#speakers .speaker-intro > .eyebrow,#speakers h2,#speakers .speaker-card,#faq h2,#faq details').forEach((el,i)=>{
   el.style.setProperty('--hih-stagger',String((i%3)*65)+'ms');
   seen.observe(el);
  });
 }
 days?.addEventListener('click',e=>{
  if(reduced.matches||!e.target.closest('button'))return;
  schedule.classList.remove('hih-agenda-change');
  requestAnimationFrame(()=>requestAnimationFrame(()=>schedule.classList.add('hih-agenda-change')));
 });
}


/* Speaker bios are summaries; draft session topics remain separate. */
(()=>{
 const popup=document.querySelector('#speaker-profile');
 if(!popup||typeof popup.showModal!=='function')return;
  const bios=[{"role": "Principal Researcher · KISTI", "bio": "The EpiSight project lists Ahn as a KISTI researcher. His work spans bioinformatics and high-performance computing for health research. Publications from KISTI include work applying AI to support public-health monitoring."}, {"role": "Postdoctoral Researcher · KISTI", "bio": "The EpiSight project and published papers identify Kim as a KISTI researcher in Daejeon. Her published work uses population data to study health behaviours, including weight-control behaviour in adolescents and associations between sleep, sedentary behaviour and fatty liver disease in Korean adults."}, {"role": "Senior Researcher · KISTI", "bio": "The EpiSight programme lists Kim as a KISTI senior researcher on the South Korean team of the ASEAN–South Korea data collaboration. An individual KISTI profile confirming further education and career details was not found."}, {"role": "Professor of Respiratory Epidemiology", "bio": "Based at the School of Public Health, Quint leads a group that links and analyses routinely collected electronic health records to study respiratory conditions such as chronic obstructive pulmonary disease and asthma."}, {"role": "Associate Professor · Department of Bioengineering", "bio": "Ballester works at the intersection of computational methods, machine learning, drug discovery and cancer research. Imperial’s profile lists his Royal Society Wolfson Fellowship."}, {"role": "Clinical Associate Professor in Digital Health", "bio": "Neves is based at the School of Public Health and directs the Global Digital Health Unit. Her team studies how digital technologies can improve healthcare delivery and support public health."}, {"role": "Thailand · Draft programme", "bio": "Opens the workshop and introduces the programme and its health-data goals."}, {"role": "Thailand · Draft programme", "bio": "Listed for the opening ceremony and invited to the Thailand collaboration panel."}, {"role": "Thailand · Draft programme", "bio": "The programme lists two sessions on Thailand’s big-data landscape and its application to healthcare service planning."}, {"role": "Thailand · Draft programme", "bio": "The programme lists a session on AI in Thai healthcare, including model validation and clinical implementation."}, {"role": "Thailand · Draft programme", "bio": "The programme lists a session on NHSO claims data for epidemiology, health services research and health policy."}];
const q=selector=>popup.querySelector(selector);
 let opener=null;
 const close=q('.bio-close');
 const name=q('#bio-name');
 const pic=q('.bio-photo');
 const heading=q('.bio-kicker');
 const role=q('.bio-role');
 const org=q('.bio-org');
 const summary=q('#bio-summary');
 const sessions=q('.bio-sessions');

 document.querySelectorAll('.speaker-card').forEach(card=>{
  const i=Number(card.dataset.speaker)-1;
  const link=card.querySelector('.speaker-credit'),info=bios[i];
  if(!link||!info)return;
  link.setAttribute('aria-haspopup','dialog');
  link.setAttribute('aria-controls',popup.id);
  card.classList.add('speaker-card-clickable');
  card.addEventListener('click',event=>{
   if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   if(event.target.closest('a, button, input, select, textarea, summary, [role="button"]'))return;
   const selection=window.getSelection();
   if(selection&&!selection.isCollapsed&&card.contains(selection.anchorNode))return;
   link.click();
  });
  link.addEventListener('click',event=>{
   if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   event.preventDefault();
   const korea=i<3, uk=i>=3&&i<6;
   opener=link;
   name.textContent=card.querySelector('h3').textContent;
   const thumb=card.querySelector('figure img');
   pic.hidden=!thumb;popup.classList.toggle('bio-no-photo',!thumb);
   if(thumb){pic.src=thumb.getAttribute('src');pic.alt=thumb.alt;}else{pic.removeAttribute('src');pic.alt='';}
   heading.textContent='Speaker profile';
   close.textContent='Close';
   role.textContent=info.role;
   org.textContent=korea?'Korea Institute of Science and Technology Information (KISTI)':uk?'Imperial College London':card.querySelector('.speaker-org').textContent.trim();
   const brand=card.querySelector('.speaker-mark'); if(brand)org.append(brand.cloneNode(true));
   summary.textContent=info.bio;
   const key=name.textContent.trim().toLowerCase();
   const rows=typeof PROGRAM==='undefined'?[]:PROGRAM.flatMap((day,number)=>day.sessions
      .filter(([, , credit])=>credit?.toLowerCase().includes(key))
      .map(([time,title,credit])=>{
       const item=document.createElement('li');
       item.append(agendaText('p','bio-session-time','Day '+(number+1)+' · '+day.date+' · '+time+' (UTC+7)'),
         agendaText('strong','bio-session-title',title));
       if(/panel/i.test(title))item.append(agendaText('small','bio-session-credits',credit));
       return item;
      }));
   if(!rows.length)rows.push(agendaText('li','bio-session-title','No individual session is listed yet.'));
   sessions.replaceChildren(...rows);
   popup.showModal();
  });
 });
 close.addEventListener('click',()=>popup.close());
 popup.addEventListener('click',event=>{if(event.target===popup)popup.close()});
 popup.addEventListener('close',()=>{opener?.focus();opener=null;});
})();

// A local copy can include the staff directory; shared checkouts use the overview.
const centreLink=document.querySelector('#about-more');
if(centreLink&&['http:','https:'].includes(location.protocol)){
 const localCentre=new URL('hih-center/en.html',location.href);
 fetch(localCentre,{method:'HEAD',cache:'no-store'}).then(response=>{
  if(response.ok&&response.headers.get('Content-Type')?.startsWith('text/html'))centreLink.href=localCentre.href;
 }).catch(()=>{});
}
