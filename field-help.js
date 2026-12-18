'use strict';
(() => {
  const help = {
    'email-login-address':'Enter a sample email ending in .invalid to open the simulated sign-in link.',
    'resume-url':'Paste the private link copied after saving an attendee registration. Do not share it.',
    'private-link':'Copy this private link if you want to return to the payment step later.',
    first_name:'Enter your given name as it should appear in the attendee register.',
    last_name:'Enter your surname as it should appear in the attendee register.',
    badge_name:'Provide a preferred badge name only if it differs from your registered name.',
    email:'Use your email to sign in. The local preview does not send messages.',
    affiliation:'Enter the full name of your organisation or university. If unaffiliated, enter Independent.',
    job_title:'Enter a job title or programme of study, if applicable.',
    phone:'Enter a reachable number with the country code, such as +66 for Thailand.',
    country:'Enter your country, for example Thailand. No passport number is needed.',
    transferred_at:'For the sample transfer, enter the date and time in Thailand time (UTC+7).',
    evidence:'Upload a sample PDF, JPG or PNG up to 5 MB. Do not use a real bank slip in this preview.',
    sample_ack:'Confirm this file is synthetic and contains no actual payment or personal information.',
    presenter:'Enter the full name of the person who will present the work.',
    category:'Select Government, General public / private sector, or Student. This does not register you as an attendee.',
    track:'E-poster accepts a PDF; 3-Minute Talk accepts PPTX or PDF. Both accept a view-only HTTPS link.',
    title:'Enter the title as it should appear in the competition programme if selected.',
    abstract:'Briefly describe the aim, approach and key findings or expected outcomes. Do not include identifiable data.',
    coauthors:'List other contributors in author order, if applicable.',
    keywords:'Enter a few terms describing the work, separated by commas.',
    method:'Upload an allowed file or provide a view-only HTTPS link. Choose one option.',
    attachment:'Upload a PDF for E-poster, or PPTX/PDF for 3-Minute Talk. The preview limit is 8 MB.',
    material_url:'Use a view-only HTTPS link and make sure the review team has permission to open it.',
    meal_preference:'Select a meal option if needed. Add food allergies only in the separate consent-based field.',
    dietary_other:'Describe your meal preference without including health details.',
    sensitive_consent:'Optional. Enable this only if you want to share food allergy or accessibility details.',
    allergen:'List ingredients the event team should avoid. Do not include medical documents.',
    access_support:'Describe adjustments that help you participate, such as step-free access, without including a diagnosis.',
    receipt_requested:'This is for planning only. The competition form does not collect payment or issue receipts.',
    ack:'Confirm you are using sample material only. This preview is not an open call.'
  };
  const make=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text)e.textContent=text;return e;};
  const dialog=make('dialog','field-tip-dialog');dialog.id='extra-field-guide';
  dialog.setAttribute('aria-labelledby','extra-guide-title');
  dialog.setAttribute('aria-describedby','extra-guide-text');
  const inner=make('div','field-tip-body');
  const title=make('h3','');title.id='extra-guide-title';
  const text=make('p','');text.id='extra-guide-text';
  const close=make('button','button primary','Close');close.type='button';close.autofocus=true;
  inner.append(title,text,close);dialog.append(inner);document.body.append(dialog);
  let active=null;
  close.addEventListener('click',()=>dialog.close());
  dialog.addEventListener('click',ev=>{if(ev.target===dialog)dialog.close();});
  dialog.addEventListener('close',()=>{if(active){active.setAttribute('aria-expanded','false');active.focus();active=null;}});
  let n=0;
  for(const field of document.querySelectorAll('main input:not([type=hidden]),main select,main textarea')){
    const key=Object.hasOwn(help,field.id)?field.id:field.name;
    if(!Object.hasOwn(help,key)||field.closest('.field-help-inline'))continue;
    const label=field.labels?.[0];if(!label||label.closest('.field-help-row,.field-tip-row'))continue;
    const keepControl=['checkbox','radio'].includes(field.type) || !label.contains(field);
    const caption=[...label.childNodes].filter(x=>!(x.nodeType===1&&x.matches('input,select,textarea,small'))).map(x=>x.textContent.trim()).filter(Boolean).join(' ');
    if(!caption)continue;
    const row=make('div','field-tip-row');
    label.before(row);row.append(label);
    if(!keepControl){
      const small=label.querySelector('small');
      field.id ||= 'hih-help-input-'+(++n);
      label.htmlFor=field.id;
      const wrapper=make('div','field-tip-field');
      // Keep conditional upload visibility on the replacement wrapper.
      if(label.id==='submit-file-box'||label.id==='submit-link-box'){
        wrapper.id=label.id;wrapper.hidden=label.hidden;label.removeAttribute('id');label.hidden=false;
      }
      row.before(wrapper);wrapper.append(row,field);
      if(small)wrapper.append(small);
    }
    const btn=make('button','field-help-button','?');btn.type='button';
    btn.setAttribute('aria-label','Help: '+caption);
    btn.setAttribute('aria-haspopup','dialog');
    btn.setAttribute('aria-controls',dialog.id);
    btn.setAttribute('aria-expanded','false');
    row.append(btn);
    btn.addEventListener('click',()=>{
      active=btn;title.textContent=caption;text.textContent=help[key];
      btn.setAttribute('aria-expanded','true');dialog.showModal();
    });
  }
})();
