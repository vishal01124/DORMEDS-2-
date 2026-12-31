/* Shared centre-first booking flow. Extends the existing care marketplace. */
(() => {
'use strict';
const P=DormedsApp.prototype;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const istNow=()=>new Date(Date.now()+330*60000).toISOString().slice(0,16);
const dateToday=()=>istNow().slice(0,10);
const preferredTimes=d=>Array.from({length:48},(_,i)=>{const fmt=n=>String(Math.floor(n/2)).padStart(2,'0')+':'+(n%2?'30':'00');return {slot_start:fmt(i),slot_end:fmt(i+1)};}).filter(s=>d+'T'+s.slot_start>istNow());
const preferredOptions=d=>'<option value="">Select preferred time (IST)</option>'+preferredTimes(d).map(s=>'<option value="'+s.slot_start+'">'+s.slot_start+'–'+s.slot_end+'</option>').join('');
const path=k=>'#/customer/'+(k==='physio'?'bptbook':'labbook');
const amount=(s,k,v)=>s.charge==null||v==='home'&&s[k==='physio'?'home_visit_fee':'home_collection_fee']==null?null:Number(s.charge)+(v==='home'?Number(s[k==='physio'?'home_visit_fee':'home_collection_fee']):0);
const pay=v=>v==='home'?'Pay at Home':'Pay at Centre';
const visit=(k,v)=>v==='home'?(k==='physio'?'Home Visit':'Home Sample Collection'):(k==='physio'?'Clinic Visit':'Lab Visit');
const money=n=>'₹'+Number(n).toFixed(2);
const val=id=>document.getElementById(id)?.value?.trim()||'';
const error=(a,msg)=>a.toast(msg,'error');
const oldBpt=P.cBptBook;
P.cBptBook=function(stage){return stage==='therapy'||stage==='details'?this.cCareStage('physio',stage):oldBpt.call(this,stage);};
P.cLabBook=function(stage){if(stage==='therapy'||stage==='details')return this.cCareStage('lab',stage);return '<div class="c-home"><h2>🧪 Book Laboratory Tests</h2><div class="dm-care-grid" style="margin:14px 0">'+['home','clinic'].map(v=>'<button class="card" style="padding:14px;border:2px solid '+(this._dmCareLabVisit===v?'var(--primary)':'var(--border)')+'" onclick="A.setLabCollection(\''+v+'\')">'+visit('lab',v)+'</button>').join('')+'</div>'+this._dmCarePanel('lab')+'<button class="btn btn-p" onclick="location.hash=\'#/customer/lab-bookings\'">View My Bookings</button></div>';};
P.cLabCheckout=function(){return this.cLabBook();};
P.chooseCareCentre=function(kind,id){
 const c=(this._dmCareRows||[]).find(row=>row.id===id);
 if(!c||this._dmCareKind!==kind||(c.category&&c.category!==kind))return error(this,'Select a centre from the current list.');
 if(!c.servicesList.length)return error(this,'No services published by this centre.');
 this._bookingChoice={kind,centre:c,visit:kind==='physio'?this._dmCareVisit:this._dmCareLabVisit};this._bookingDraft=null;
 location.hash=path(kind)+'/therapy';
};
const labTotals=x=>{
 const tests=x.tests||[];
 const cents=n=>Math.round(Number(n)*100);
 const subtotal=tests.reduce((n,s)=>n+cents(s.charge),0);
 const fee=x.visit==='home'?tests.reduce((n,s)=>Math.max(n,cents(s.home_collection_fee)),0):0;
 return {subtotal:subtotal/100,fee:fee/100,total:(subtotal+fee)/100};
};
const labSummary=x=>{
 const {subtotal,fee,total}=labTotals(x);
 return '<p>'+x.tests.length+' selected · Tests '+money(subtotal)+(x.visit==='home'?' · Collection '+money(fee):'')+'</p><strong>Total '+money(total)+'</strong>';
};
P.toggleLabTest=function(i,checked){
 const x=this._bookingChoice,s=x?.centre.servicesList[i];
 if(x?.kind!=='lab'||!s||amount(s,'lab',x.visit)==null)return;
 const ids=new Set((x.tests||[]).map(t=>t.id));
 if(checked)ids.add(s.id);else ids.delete(s.id);
 x.tests=x.centre.servicesList.filter(t=>ids.has(t.id));
 x.service=null;this._bookingDraft=null;
 document.getElementById('lab-total').innerHTML=labSummary(x);
 document.getElementById('lab-next').disabled=!x.tests.length;
};
P.continueLabTests=function(){
 const x=this._bookingChoice;
 if(x?.kind!=='lab'||!x.tests?.length)return error(this,'Select at least one test.');
 x.service={id:x.tests[0].id,service_name:x.tests.map(t=>t.service_name).join(', ')};
 x.charge=labTotals(x).total;
 location.hash=path('lab')+'/details';
};
P.cCareStage=function(k,stage){
 const x=this._bookingChoice;
 if(!x||x.kind!==k||stage==='details'&&!x.service)return '<div class="c-home"><h2>Choose a centre and service first</h2><button class="btn btn-p" onclick="location.hash=\''+path(k)+'\'">Find centres</button></div>';
 const c=x.centre;
 const top='<div class="c-home"><button class="btn btn-g btn-sm" onclick="location.hash=\''+path(k)+(stage==='details'?'/therapy':'')+'\'">← Back</button><h2 style="margin:12px 0">'+esc(c.name)+'</h2><p>'+esc(c.address)+' · '+esc(c.phone||'Contact unavailable')+'</p><p>'+visit(k,x.visit)+'</p>';
 if(stage==='therapy'&&k==='lab'){
  x.tests=x.tests||[];
  return top+'<h3 style="margin:14px 0">Choose one or more tests</h3>'+
   (x.visit==='home'?'<p>One home collection fee applies, using the highest selected fee.</p>':'')+
   '<div class="dm-care-grid">'+c.servicesList.map((s,i)=>{
    const available=amount(s,k,x.visit)!=null;
    return '<label class="dm-care-card" style="display:block;cursor:pointer"><input type="checkbox" '+
     (available?'':'disabled ')+(x.tests.some(t=>t.id===s.id)?'checked ':'')+
     'onchange="A.toggleLabTest('+i+',this.checked)"> <strong>'+esc(s.service_name)+'</strong><p>'+
     (available?money(s.charge)+(x.visit==='home'?' · Collection '+money(s.home_collection_fee)+' · Single-test total '+money(amount(s,k,x.visit)):''):'Visit price not published')+'</p></label>';
   }).join('')+'</div><div class="dm-care-card"><div id="lab-total" aria-live="polite">'+labSummary(x)+
   '</div><button id="lab-next" class="btn btn-p btn-block" '+(x.tests.length?'':'disabled')+' onclick="A.continueLabTests()">Continue to patient details</button></div></div>';
 }
 if(stage==='therapy')return top+'<h3 style="margin:14px 0">Choose '+(k==='physio'?'therapy':'test')+'</h3><div class="dm-care-grid">'+c.servicesList.map((s,i)=>{const n=amount(s,k,x.visit);return '<button class="dm-care-card" style="text-align:left" '+(n===null?'disabled':'')+' onclick="A.choosePublishedService('+i+')"><strong>'+esc(s.service_name)+'</strong><p>'+ (n===null?'Visit price not published':money(n))+'</p></button>';}).join('')+'</div></div>';
 this._bookingDraft=null;this._bookingSlot=null;this._bookingSlots=[];
 const field=(label,id,type='text',extra='')=>'<div class="inp-grp"><label for="'+id+'">'+label+'</label><input class="inp" id="'+id+'" type="'+type+'" '+extra+'/></div>';
 const appointment='<section style="margin:18px 0 10px;color:var(--text-primary)">'+
  '<label for="care-date"><strong>Appointment date (IST) *</strong></label>'+
  '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">'+
  '<input type="date" class="inp" id="care-date" required min="'+dateToday()+'" value="'+dateToday()+'" style="flex:1 1 190px;min-width:0;max-width:100%;color-scheme:'+(document.documentElement?.dataset.theme==='light'?'light':'dark')+'" onchange="A.changeCareDate()">'+
  [0,1].map(i=>'<button type="button" class="btn btn-g" style="border:1px solid var(--border);color:var(--text-primary)" onclick="A.changeCareDate('+i+')">'+(i?'Tomorrow':'Today')+'</button>').join('')+
  '</div></section>';
 if(k==='lab'&&typeof setTimeout==='function')setTimeout(()=>{
  if(this._bookingChoice===x&&document.getElementById('care-slots')?.dataset.initial==='yes')this.loadPublishedSlots();
 },0);
 return top+'<section class="dm-care-card" style="margin-top:12px"><h3>'+esc(x.service.service_name)+' · '+money(x.charge)+'</h3><form id="care-details" onsubmit="event.preventDefault();A.reviewCareBooking()" oninput="A.invalidateCareReview()"><div class="dm-care-form">'+field('Patient Full Name *','care-name','text','required maxlength="120" value="'+esc(this.user?.name||'')+'"')+field('Mobile Number *','care-phone','tel','required inputmode="tel" autocomplete="tel" placeholder="10 digits or +91" value="'+esc(this.user?.phone||'')+'"')+(k==='physio'?field('Age *','care-age','number','required min="1" max="120"')+'<div class="inp-grp"><label for="care-condition">Medical condition / reason *</label><textarea required class="inp" id="care-condition" maxlength="1000"></textarea></div><div class="inp-grp"><label for="care-notes">Additional notes (optional)</label><textarea class="inp" id="care-notes" maxlength="1000"></textarea></div>':'')+(x.visit==='home'?'<div class="inp-grp"><label for="care-address">Complete residential address *</label><textarea required class="inp" id="care-address" maxlength="1000"></textarea></div>'+field('Area / PIN code *','care-pin','text','required inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}"')+field('Landmark','care-landmark','text','maxlength="200"'):'')+'</div>'+appointment+(k==='physio'?'<div class="inp-grp" style="margin:10px 0"><label for="care-preferred-time">Preferred appointment time (IST) *</label><select id="care-preferred-time" class="inp" required>'+preferredOptions(dateToday())+'</select><p>The centre confirms or changes your requested time. These are request times, not guaranteed availability.</p></div>':'<button type="button" class="btn btn-g" onclick="A.loadPublishedSlots()">Show available slots</button><div id="care-slots" tabindex="-1" data-initial="yes" aria-live="polite" style="margin:10px 0">Loading available slots…</div>')+'<p>Payment: '+pay(x.visit)+' · Pending</p><button class="btn btn-p btn-block" type="submit">Review booking</button></form><div id="care-review" style="margin-top:14px"></div></section></div>';
};
P.choosePublishedService=function(i){const x=this._bookingChoice,s=x?.centre.servicesList[i];if(!s)return;const n=amount(s,x.kind,x.visit);if(n===null)return error(this,'Select a service with published charges.');x.service=s;x.charge=n;location.hash=path(x.kind)+'/details';};
const clearCareError=()=>{
 const old=document.getElementById('care-validation');
 if(!old)return;
 const field=document.getElementById(old.dataset.field);
 field?.removeAttribute('aria-invalid');
 field?.removeAttribute('aria-describedby');
 old.remove();
};
const showCareError=(id,message)=>{
 const field=document.getElementById(id);
 const notice=document.createElement('p');
 notice.id='care-validation';notice.dataset.field=id;notice.setAttribute('role','alert');
 notice.style.cssText='margin:8px 0;padding:10px 12px;border-radius:10px;background:#fff1f2;color:#9f1239;font-size:14px;line-height:1.5';
 notice.textContent=message;
 field.setAttribute('aria-invalid','true');
 field.setAttribute('aria-describedby',notice.id);
 field.insertAdjacentElement(id==='care-slots'?'beforebegin':'afterend',notice);
 field.focus({preventScroll:true});
 notice.scrollIntoView({block:'center'});
};
const indianMobile=value=>value.replace(/[\s()-]/g,'').replace(/^(?:\+?91|0)(?=\d{10}$)/,'');
P.invalidateCareReview=function(){clearCareError();this._bookingDraft=null;const el=document.getElementById('care-review');if(el)el.innerHTML='';};
P.clearCareSlots=function(){this.invalidateCareReview();this._bookingSlot=null;this._bookingSlots=[];const preferred=document.getElementById('care-preferred-time');if(preferred)preferred.innerHTML=preferredOptions(val('care-date'));const el=document.getElementById('care-slots');if(el)el.textContent='Load slots for the new date.';};
P.changeCareDate=function(offset){
 const input=document.getElementById('care-date');
 input.min=dateToday();
 if(offset===0||offset===1)input.value=new Date(Date.now()+(330+1440*offset)*60000).toISOString().slice(0,10);
 if(this._bookingChoice?.kind==='lab')return this.loadPublishedSlots();
 this.clearCareSlots();
};
P.loadPublishedSlots=async function(){
 this.clearCareSlots();
 const x=this._bookingChoice,d=val('care-date'),el=document.getElementById('care-slots');
 if(!x||!el)return;
 el.dataset.initial='no';
 const request=this._slotRequest=(this._slotRequest||0)+1;
 if(!d||d<dateToday()){el.textContent='Choose today or a future date.';return;}
 el.textContent='Loading available slots…';
 try{
  const {data,error:e}=await window.supabase.rpc('get_available_care_slots',{p_centre_id:x.centre.id,p_date:d});
  if(e)throw e;
  if(request!==this._slotRequest||this._bookingChoice!==x||val('care-date')!==d||document.getElementById('care-slots')!==el)return;
  this._bookingSlots=data||[];this._bookingSlotDate=d;this.renderPublishedSlots();
 }catch{
  if(request===this._slotRequest)el.textContent='Could not load times. Press Show available slots to retry.';
 }
};
P.renderPublishedSlots=function(){
 const el=document.getElementById('care-slots');if(!el)return;
 const d=this._bookingSlotDate,slots=this._bookingSlots;
 const day=new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
 const hint=d===dateToday()?'Only upcoming times are shown. Select Tomorrow for the next day.':'Choose another date to see more times.';
 el.innerHTML='<strong>'+esc(day)+' · IST</strong><p style="margin:6px 0">'+
  (slots.length?slots.length+' available '+(slots.length===1?'slot':'slots'):'No slots available')+'. '+hint+'</p>'+
  '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,125px),1fr));gap:8px">'+slots.map((s,i)=>{
   const active=s===this._bookingSlot;
   return '<button type="button" aria-pressed="'+active+'" class="btn btn-sm '+(active?'btn-p':'btn-g')+'" style="min-height:44px;border:1px solid var(--border);'+(active?'':'color:var(--text-primary);background:var(--bg-input)')+'" onclick="A.selectPublishedSlot('+i+')">'+esc(s.slot_start.slice(0,5))+'–'+esc(s.slot_end.slice(0,5))+'</button>';
  }).join('')+'</div>';
};
P.selectPublishedSlot=function(i){this.invalidateCareReview();this._bookingSlot=this._bookingSlots[i];this.renderPublishedSlots();};
P.reviewCareBooking=function(){
 const x=this._bookingChoice,d=val('care-date'),s=x?.kind==='physio'?preferredTimes(d).find(t=>t.slot_start===val('care-preferred-time')):this._bookingSlot,name=val('care-name'),phone=indianMobile(val('care-phone')),age=Number(val('care-age')),condition=val('care-condition'),notes=val('care-notes'),pin=val('care-pin'),address=val('care-address'),landmark=val('care-landmark');
 this.invalidateCareReview();
 if(!x?.service)return error(this,'Go back and select a service first.');
 if(!name)return showCareError('care-name','Enter the patient’s full name.');
 if(!/^[6-9]\d{9}$/.test(phone))return showCareError('care-phone','Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9. The +91 prefix is optional.');
 if(x.kind==='physio'){
  if(!Number.isInteger(age)||age<1||age>120)return showCareError('care-age','Enter an age from 1 to 120.');
  if(!condition)return showCareError('care-condition','Enter the reason for physiotherapy.');
 }
 if(x.visit==='home'){
  if(!address)return showCareError('care-address','Enter the complete home address.');
  if(!/^[1-9]\d{5}$/.test(pin))return showCareError('care-pin','Enter a valid six-digit PIN code.');
 }
 if(!d||d<dateToday())return showCareError('care-date','Choose today or a future appointment date.');
 const slotField=x.kind==='lab'?'care-slots':'care-preferred-time';
 if(!s)return showCareError(slotField,'Select an appointment time for this date.');
 if(x.kind==='lab'&&d!==this._bookingSlotDate)return showCareError(slotField,'Reload the available slots and choose a time for this date.');
 if(d+'T'+s.slot_start.slice(0,5)<=istNow())return showCareError(slotField,'This time has passed. Select a later time or choose another date.');
 const payload={p_centre_id:x.centre.id,p_patient_name:name,p_patient_phone:'+91'+phone,p_home_address:x.visit==='home'?address+', PIN '+pin:null,p_landmark:x.visit==='home'?landmark||null:null,p_appointment_date:d,p_slot_start:s.slot_start,p_slot_end:s.slot_end};
 if(x.kind==='physio')Object.assign(payload,{p_therapy:x.service.service_name,p_visit_type:x.visit,p_patient_age:age,p_medical_condition:condition,p_patient_notes:notes||null,p_payment_method:x.visit==='home'?'pay_at_home':'pay_at_centre'});
 else Object.assign(payload,{p_test_name:x.service.service_name,p_collection_method:x.visit});
 this._bookingDraft={payload:Object.freeze(payload),kind:x.kind,testIds:x.tests?.map(t=>t.id),serviceId:x.service.id,charge:x.charge,summary:[['Patient',name+' · '+phone],['Centre',x.centre.name],...(x.tests?.length?[...x.tests.map(t=>['Test',t.service_name+' · '+money(t.charge)]),...(x.visit==='home'?[['Collection fee',money(labTotals(x).fee)]]:[])]:[['Service',x.service.service_name]]),['Visit',visit(x.kind,x.visit)],['Address',payload.p_home_address||x.centre.address],['Landmark',landmark||'—'],['Appointment',d+' · '+s.slot_start.slice(0,5)+'–'+s.slot_end.slice(0,5)],['Charges',money(x.charge)],['Payment',pay(x.visit)+' · Pending']]};
 const el=document.getElementById('care-review');el.innerHTML='<h3>Booking summary</h3>'+this._bookingDraft.summary.map(r=>'<p><strong>'+esc(r[0])+':</strong> '+esc(r[1])+'</p>').join('')+'<p>Booking ID will be generated after successful submission.</p><button id="care-confirm" class="btn btn-p btn-block" onclick="A.submitReviewedBooking()">Confirm booking</button>';el.scrollIntoView({block:'nearest'});
};
P.submitReviewedBooking=async function(){
 const draft=this._bookingDraft,btn=document.getElementById('care-confirm'),root=document.getElementById('care-review');if(!draft||this._bookingBusy||!btn)return;
 this._bookingBusy=true;btn.disabled=true;btn.textContent='Submitting…';
 try{
 const {data,error:e}=draft.kind==='lab'&&draft.testIds?.length>1
 ?await window.supabase.rpc('confirm_lab_tests',{p_service_ids:draft.testIds,p_expected_charge:draft.charge,p_payload:draft.payload})
 :await window.supabase.rpc('confirm_care_booking',{p_kind:draft.kind,p_service_id:draft.serviceId,p_expected_charge:draft.charge,p_payload:draft.payload});
 if(e?.code==='PGRST202'&&draft.testIds?.length>1)throw new Error('Multi-test booking is not enabled yet. Choose a single test or contact DORMEDS.');
 if(e||!data?.booking_code)throw e||new Error('No booking confirmation returned. Check booking history before retrying.');
 if(document.getElementById('care-review')!==root)return;
 document.querySelector('.c-home').innerHTML='<div class="dm-care-card"><h2>Booking request submitted</h2><p>Booking ID: <strong>'+esc(data.booking_code)+'</strong></p><p>Status: Pending Confirmation</p>'+draft.summary.map(r=>'<p>'+esc(r[0])+': '+esc(r[0]==='Charges'?money(data.charge??data.total_charge):r[1])+'</p>').join('')+'<button class="btn btn-p" onclick="location.hash=\'#/customer/'+(draft.kind==='physio'?'physio-bookings':'lab-bookings')+'\'">View My Bookings</button></div>';
 this._bookingDraft=null;this._bookingChoice=null;
 }catch(e){error(this,e.message||'Booking failed.');if(btn.isConnected){btn.disabled=false;btn.textContent='Confirm booking';}}finally{this._bookingBusy=false;}
};
P.cancelCareBooking=async function(kind,id){
 if(!window.confirm('Cancel this upcoming unpaid appointment?'))return;
 const {error:e}=await window.supabase.rpc('cancel_care_booking',{p_kind:kind,p_booking_id:id});if(e)return error(this,e.message);
 this.toast('Booking cancelled.','success');if(kind==='lab')await this.loadCareCustomerBookings('lab');else await this.loadCustomerPhysioBookings();
};
P.isCentreNotice=n=>/^New (lab booking|physiotherapy) request$/i.test(n.title)||/^Patient cancelled booking /i.test(n.body);
P.loadCareNotifications=async function(host){
 if(!host||!this.user?.id)return;
 const uid=this.user.id,el=host.querySelector('#care-notifications')||document.createElement('section');el.id='care-notifications';el.className='dm-care-card';if(!el.isConnected){if(host.id==='my-lab-bookings')host.appendChild(el);else host.prepend(el);}
 let query=window.supabase.from('user_notifications').select('id,title,body,read_at,created_at').eq('user_id',uid);
 if(host.id==='my-physio-bookings')query=query.or('title.ilike.%physiotherapy%,body.ilike.%PHY-%');
 if(host.id==='my-lab-bookings')query=query.or('title.ilike.%lab%,body.ilike.%LAB-%');
 const {data:rows,error:e}=await query.order('created_at',{ascending:false}).limit(50);
 const data=(rows||[]).filter(n=>this.isCentreNotice(n)===(window.DORMEDS_STAFF_PORTAL===true));
 if(!el.isConnected||this.user?.id!==uid)return;
 el.innerHTML='<h3>Notifications ('+(data||[]).filter(n=>!n.read_at).length+' unread)</h3><button class="btn btn-g btn-sm" onclick="A.loadCareNotifications(document.getElementById(\'care-notifications\').parentElement)">Refresh</button>'+(e?'<p>'+esc(e.message)+'</p>':(data||[]).map(n=>'<article style="margin:8px 0"><strong>'+esc(n.title)+'</strong><p>'+esc(n.body)+'</p><small>'+esc(new Date(n.created_at).toLocaleString())+'</small> '+(!n.read_at?'<button class="btn btn-g btn-sm" onclick="A.readCareNotification(\''+esc(n.id)+'\')">Mark as read</button>':'Read')+'</article>').join('')||'<p>No notifications yet.</p>');
};
P.readCareNotification=async function(id){const {error:e}=await window.supabase.rpc('dormeds_mark_notification_read',{p_id:id});if(e)return error(this,e.message);this.loadCareNotifications(document.getElementById('care-notifications')?.parentElement);};
const centreView=P.viewServiceCentreBookings;
P.viewServiceCentreBookings=async function(app){
 try {
 const context=await centreView.call(this,app);if(!context)return;
 const {profile,centre:c,editing}=context;
 const host=app.querySelector('.main-body.page');if(!host||!host.isConnected||this.user?.id!==profile.user_id)return;
 if(!editing){
   const alerts=document.createElement('div');host.appendChild(alerts);
   await this.loadCareNotifications(alerts);return;
 }
 const headline=app.querySelector('.main-head h1');if(headline)headline.textContent=c.name+' — Profile & Services';
 const el=document.createElement('section');el.className='dm-care-card';el.innerHTML='<h3>Centre profile</h3><div class="dm-care-form"><label>Name<input class="inp" id="care-centre-name" value="'+esc(c.name)+'"></label><label>Address<input class="inp" id="care-centre-address" value="'+esc(c.address)+'"></label><label>Contact<input class="inp" id="care-centre-phone" value="'+esc(c.phone)+'"></label></div><button class="btn btn-p" id="dm-save-profile" onclick="A.saveCareCentreProfile()">Save profile</button><p id="dm-profile-result" role="status"></p>';host.querySelector('#dm-profile-host')?.appendChild(el);
 }catch(e){console.error('Centre dashboard failed',e?.code||e?.name||'unknown');if(location.hash.startsWith('#/service-centre')){const host=app.querySelector('.main-body.page');if(host){const msg=document.createElement('p');msg.textContent='Some centre sections could not load. Refresh to retry.';host.appendChild(msg);}else this.viewStaffStatus('Unable to open Centre Admin','Please retry. If the problem persists, ask Super Admin to verify your approval and centre assignment.',true);}}
};
P.saCareBookings=async function(){
 const results=await Promise.all(['physio_bookings','lab_bookings'].map(t=>window.supabase.from(t).select('*').order('created_at',{ascending:false}).limit(200)));
 if(results.some(r=>r.error))return '<p>Unable to load care bookings: '+esc(results.find(r=>r.error).error.message)+'</p>';
 return results.map((r,i)=>{
 const category=i?'Laboratory':'Physiotherapy',kind=i?'lab':'physio',bookings=r.data||[],centres=[...new Set(bookings.map(b=>b.centre_name))].filter(Boolean);
 return '<div class="card" style="padding:16px;margin-bottom:16px"><h2>'+category+' booking activity</h2><p>Latest 200 bookings</p><label>Filter centre <select class="inp" onchange="A.filterCareBookings(this.value,\''+kind+'\')"><option value="">All centres</option>'+centres.map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('')+'</select></label><div style="overflow:auto"><table class="sa-table"><thead><tr><th>Booking</th><th>Centre</th><th>Service</th><th>Appointment</th><th>Status</th><th>Payment</th></tr></thead><tbody>'+bookings.map(b=>'<tr data-care-kind="'+kind+'" data-care-centre="'+esc(b.centre_name)+'"><td>'+esc(b.booking_code)+'</td><td>'+esc(b.centre_name)+'</td><td>'+esc(b.therapy||b.test_name)+'</td><td>'+esc(b.appointment_date+' '+b.slot_start)+'</td><td>'+esc(this.careBookingStatus(b))+'</td><td>'+esc(b.payment_status)+' · '+esc(b.charge??b.total_charge??'—')+'</td></tr>').join('')+'</tbody></table></div></div>';
 }).join('');
};
P.filterCareBookings=function(name,kind){document.querySelectorAll('[data-care-centre]').forEach(row=>{if(row.dataset.careKind===kind)row.hidden=Boolean(name&&row.dataset.careCentre!==name);});};
P.saveCareCentreProfile=async function(){
 if(this._savingCentreProfile)return;
 const button=document.getElementById('dm-save-profile'),message=document.getElementById('dm-profile-result');
 const payload={p_name:val('care-centre-name'),p_address:val('care-centre-address'),p_phone:val('care-centre-phone')};
 if(!Object.values(payload).every(Boolean))return error(this,'Enter name, address and phone.');
 this._savingCentreProfile=true;
 if(button){button.disabled=true;button.textContent='Saving…';}
 if(message)message.textContent='';
 try{
  const {error:e}=await window.supabase.rpc('dormeds_update_centre_profile',payload);
  if(e)throw e;
  if(location.hash!=='#/service-centre/profile'||button!==document.getElementById('dm-save-profile'))return;
  location.hash='#/service-centre/bookings';
  this.toast('Centre profile saved.','success');
 }catch(e){
  if(message)message.textContent=e.message||'Could not confirm save. Please retry.';
  else error(this,'Unable to confirm profile save.');
 }finally{
  this._savingCentreProfile=false;
  if(button){button.disabled=false;button.textContent='Save profile';}
 }
};
})();
