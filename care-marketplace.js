/* DORMEDS Care Marketplace: nearby care, price comparison, route estimates, lab requests and recovery plans. */
(() => {
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=v=>String(v||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const money=v=>v==null?'Price to be confirmed':'₹'+Number(v).toLocaleString('en-IN',{maximumFractionDigits:2});
const P=DormedsApp.prototype;if(P.__dmCareMarketplace)return;P.__dmCareMarketplace=true;
P._dmCareVisit='home';P._dmCareRows=[];P._dmCareLocation=null;P._dmCareLabVisit='home';P._dmCareSelectedLab=null;
const css='.c-home button.card,.c-home button.dm-care-card{color:var(--text-primary)}.dm-care-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}.dm-care-card{border:1px solid var(--border);background:var(--bg-card);border-radius:var(--r-xl);padding:16px;min-width:0}.dm-care-muted{color:var(--text-secondary);font-size:var(--text-xs)}.dm-care-chip{display:inline-flex;padding:5px 9px;border-radius:30px;background:var(--bg-surface);font-size:11px;margin:3px}.dm-care-map{width:100%;height:170px;border:0;border-radius:var(--r-lg);margin-top:10px}.dm-care-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}.dm-care-actions .btn{flex:1}.dm-care-rating{color:#D99B00;font-weight:700}.dm-care-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}.dm-care-form .inp-grp{margin:0}';
if(!document.getElementById('dm-care-css')){const st=document.createElement('style');st.id='dm-care-css';st.textContent=css;document.head.appendChild(st);}
P._dmCareDistance=function(a,b,c,d){const r=x=>x*Math.PI/180,dl=r(c-a),dn=r(d-b),h=Math.sin(dl/2)**2+Math.cos(r(a))*Math.cos(r(c))*Math.sin(dn/2)**2;return 6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));};
P._dmCareRoute=async function(from,to){try{const r=await fetch('https://router.project-osrm.org/route/v1/driving/'+from.lon+','+from.lat+';'+to.lon+','+to.lat+'?overview=false');if(!r.ok)throw Error();const q=(await r.json()).routes?.[0];if(!q)throw Error();return {km:q.distance/1000,mins:Math.max(1,Math.round(q.duration/60))};}catch(_){return null;}};
P._dmCarePanel=function(kind){return '<section class="dm-care-card" style="margin:14px 0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><div><h3>'+(kind==='physio'?'📍 Nearby Physiotherapy Centres':'🧪 Nearby Diagnostic Labs')+'</h3><p class="dm-care-muted">Active DORMEDS partners · customer ratings · listed prices · road ETA</p></div><select class="inp" id="dm-care-radius" onchange="A.findCareCentres(\''+kind+'\')" style="max-width:120px"><option value="5">5 km</option><option value="10" selected>10 km</option><option value="20">20 km</option><option value="50">50 km</option></select></div><button class="btn btn-p btn-block" style="margin-top:12px" onclick="A.findCareCentres(\''+kind+'\')">📍 Find centres near selected location</button><div id="dm-care-results" style="margin-top:12px"><p class="dm-care-muted">Find centres near your selected location.</p></div></section>';};
P.findCareCentres=async function(kind){const root=document.getElementById('dm-care-results');if(!root)return;const selected=this.getPartnerLocation?.();if(selected){this._dmCareLocation={lat:selected.lat,lon:selected.lon};await this._dmLoadCareCentres(kind);return;}if(!navigator.geolocation){root.textContent='Location is not supported by this browser.';return;}root.textContent='Getting your location…';navigator.geolocation.getCurrentPosition(async pos=>{this._dmCareLocation={lat:pos.coords.latitude,lon:pos.coords.longitude};await this._dmLoadCareCentres(kind);},e=>{root.textContent=e.code===1?'Location permission denied. Allow location access and retry.':'Unable to get GPS location. Check settings and retry.';},{enableHighAccuracy:true,timeout:18000,maximumAge:120000});};
P._dmLoadCareCentres=async function(kind){const root=document.getElementById('dm-care-results');if(!root||!this._dmCareLocation)return;root.textContent='Loading active centres and published services…';try{const {data,error}=await window.supabase.from('service_centres').select('id,name,category,address,phone,latitude,longitude,services,service_centre_services(id,service_name,charge,home_collection_fee,home_visit_fee,active),service_centre_reviews(rating)').eq('category',kind).not('auth_user_id','is',null).eq('subscription_status','active').gte('subscription_end',today());if(error)throw error;let rows=(data||[]).filter(c=>c.category===kind).filter(c=>c.latitude!=null&&c.longitude!=null&&Number.isFinite(Number(c.latitude))&&Number.isFinite(Number(c.longitude))).map(c=>{const rs=(c.service_centre_reviews||[]).map(r=>Number(r.rating)).filter(n=>n>=1&&n<=5);return Object.assign({},c,{lat:Number(c.latitude),lon:Number(c.longitude),distance:this._dmCareDistance(this._dmCareLocation.lat,this._dmCareLocation.lon,Number(c.latitude),Number(c.longitude)),servicesList:(c.service_centre_services||[]).filter(s=>s.active),rating:rs.length?rs.reduce((a,b)=>a+b,0)/rs.length:null,ratingCount:rs.length});}).filter(c=>c.distance<=Number(document.getElementById('dm-care-radius')?.value||10)).sort((a,b)=>a.distance-b.distance).slice(0,8);const hoursPromise=rows.length&&typeof window.supabase.rpc==='function'?Promise.resolve().then(()=>window.supabase.rpc('dormeds_centre_opening_status',{p_ids:rows.map(c=>c.id)})).catch(()=>({data:[]})):Promise.resolve({data:[]});const [routes,hours]=await Promise.all([Promise.all(rows.map(c=>this._dmCareRoute(this._dmCareLocation,{lat:c.lat,lon:c.lon}))),hoursPromise]);const statusById=new Map((Array.isArray(hours?.data)?hours.data:[]).map(x=>[x.centre_id,x.open_now]));rows=rows.map(c=>Object.assign(c,{openNow:statusById.get(c.id)}));if(document.getElementById('dm-care-results')!==root||!location.hash.startsWith('#/customer/'+(kind==='physio'?'bptbook':'labbook')))return;this._dmCareRows=rows.map((c,i)=>Object.assign(c,{route:routes[i]}));this._dmCareKind=kind;this.renderCareCentres(kind);}catch(e){console.error(e);root.textContent='Could not load partner centres: '+(e.message||'Please retry.');}};
P.renderCareCentres=function(kind){const root=document.getElementById('dm-care-results');if(!root)return;const rows=this._dmCareKind===kind?(this._dmCareRows||[]):[];if(!rows.length){root.innerHTML='<p>No subscribed centres with map coordinates were found in this radius. Try a wider radius or ask the centre to update its location.</p>';return;}const testId=document.getElementById('dm-lab-test')?.value,test=(this.db.get('lab_tests')||[]).find(t=>t.id===testId);root.innerHTML='<p class="dm-care-muted">Road ETA is an estimate, not live traffic. If routing is unavailable, only straight-line distance is shown.</p><div class="dm-care-grid">'+rows.map(c=>{const ss=c.servicesList||[],matches=test?ss.filter(s=>norm(s.service_name)===norm(test.name)||norm(s.service_name).includes(norm(test.name))||norm(test.name).includes(norm(s.service_name))):ss;const fee=matches.length?matches.map(s=>'<div class="dm-care-chip">'+esc(s.service_name)+' · '+money(kind==='physio'?(s.home_visit_fee==null?null:Number(s.charge||0)+Number(s.home_visit_fee)):s.charge)+(kind==='lab'&&s.home_collection_fee!=null?' · Home fee '+money(s.home_collection_fee):'')+'</div>').join(''):'<span class="dm-care-muted">No matching service price listed</span>';const eta=c.route?c.route.mins+' min · '+c.route.km.toFixed(1)+' km by road':c.distance.toFixed(1)+' km straight-line · road ETA unavailable';return '<article class="dm-care-card"><div style="display:flex;justify-content:space-between;gap:8px"><strong>'+esc(c.name)+'</strong><span class="dm-care-rating">'+(c.rating==null?'☆ Not rated':'★ '+c.rating.toFixed(1)+' ('+c.ratingCount+')')+'</span></div><p style="margin-top:6px"><strong>'+(c.openNow===true?'Open now':c.openNow===false?'Closed now':'Hours not set / unavailable')+'</strong></p><p class="dm-care-muted" style="margin-top:6px">📍 '+esc(c.address||'Address not listed')+'</p><p style="font-size:12px;margin-top:6px">🚗 '+esc(eta)+'</p><div style="margin-top:8px">'+fee+'</div><div class="dm-care-actions"><a class="btn btn-g btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&origin='+this._dmCareLocation.lat+','+this._dmCareLocation.lon+'&destination='+c.lat+','+c.lon+'&travelmode=driving">Directions ↗</a><button class="btn btn-p btn-sm" onclick="A.chooseCareCentre(\''+kind+'\',\''+c.id+'\')">Select</button></div><iframe class="dm-care-map" loading="lazy" title="Map for '+esc(c.name)+'" src="https://www.google.com/maps?q='+c.lat+','+c.lon+'&output=embed"></iframe>'+(c.phone?'<a class="dm-care-muted" href="tel:'+esc(c.phone)+'">Call '+esc(c.phone)+'</a>':'')+'</article>';}).join('')+'</div><p class="dm-care-muted">Ratings shown are DORMEDS reviews from completed bookings only. Centres without reviews are not rated.</p>';};
P.chooseCareCentre=function(kind,id){const c=(this._dmCareRows||[]).find(x=>x.id===id);if(!c)return;if(kind==='physio'){if(!c.servicesList.length)return this.toast('This centre has not published therapies yet.','warning');this._dmCarePhysioCentre=c;const root=document.getElementById('dm-care-results');root.innerHTML='<div class="dm-care-card"><button class="btn btn-g btn-sm" onclick="A.renderCareCentres(\'physio\')">← Back</button><h3 style="margin:12px 0">'+esc(c.name)+' · Choose therapy</h3><div class="dm-care-grid">'+c.servicesList.map((s,i)=>'<button class="dm-care-card" style="text-align:left;cursor:pointer" onclick="A.chooseCareTherapy('+i+')"><strong>'+esc(s.service_name)+'</strong><p style="color:var(--primary);margin-top:8px">'+money(this._dmCareVisit==='home'?(s.home_visit_fee==null?null:Number(s.charge||0)+Number(s.home_visit_fee)):s.charge)+' per session</p><span class="dm-care-muted">Select →</span></button>').join('')+'</div></div>';return;}const testId=document.getElementById('dm-lab-test')?.value,test=(this.db.get('lab_tests')||[]).find(t=>t.id===testId);if(!test)return this.toast('Choose a lab test first.','error');const s=c.servicesList.find(x=>norm(x.service_name)===norm(test.name)||norm(x.service_name).includes(norm(test.name))||norm(test.name).includes(norm(x.service_name)));if(!s)return this.toast('This lab has not listed a matching test price.','warning');this._dmCareSelectedLab={centre:c,service:s,test:test};const el=document.getElementById('dm-lab-selected');if(el)el.textContent=c.name+' · '+test.name+' · '+money(s.charge);this.toast('Lab selected. Complete patient details below.','success');};
P.chooseCareTherapy=function(i){const c=this._dmCarePhysioCentre,s=c?.servicesList?.[i];if(!s)return;this._dmNearbySelected=this._dmNearbySelected||{};this._dmNearbySelected.physio={id:c.id,name:c.name,address:c.address,phone:c.phone,lat:c.lat,lon:c.lon,selectedService:s.service_name,charge:this._dmCareVisit==='home'?(s.home_visit_fee==null?null:Number(s.charge||0)+Number(s.home_visit_fee)):s.charge,visitType:this._dmCareVisit};this._dmPhysioVisitType=this._dmCareVisit;location.hash='#/customer/bptbook/details';};
const oldBpt=P.cBptBook;P.cBptBook=function(stage){if(stage==='details')return oldBpt.call(this,stage);this._dmCareVisit=this._dmCareVisit||'home';return '<div class="c-home"><h2 style="font-size:var(--text-xl)">🧘 Find Physiotherapy Care</h2><p class="dm-care-muted">Compare nearby centres, listed therapy fees, verified ratings and road travel estimates.</p><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0"><button class="card" onclick="A.setCareVisit(\'home\')" style="padding:15px;border:2px solid '+(this._dmCareVisit==='home'?'var(--primary)':'var(--border)')+'">🏠 Home Visit</button><button class="card" onclick="A.setCareVisit(\'clinic\')" style="padding:15px;border:2px solid '+(this._dmCareVisit==='clinic'?'var(--primary)':'var(--border)')+'">🏥 Clinic Visit</button></div>'+this._dmCarePanel('physio')+'<div class="dm-care-card"><h3>Recovery plan & cost estimate</h3><p class="dm-care-muted">After assessment, your physiotherapist can publish an individual plan with estimated sessions, monthly cost and reassessment date. Recovery is individual; the plan is reviewed and extended or changed by your clinician, not predicted automatically.</p><button class="btn btn-g btn-sm" onclick="location.hash=\'#/customer/physio-bookings\'">View my plans</button></div></div>';};
P.setCareVisit=function(v){this._dmCareVisit=v==='clinic'?'clinic':'home';this._dmNearbySelected=this._dmNearbySelected||{};delete this._dmNearbySelected.physio;this.route();};
const oldLabCheckout=P.cLabCheckout;P.cLabCheckout=function(testId){const t=this.db.getOne('lab_tests',testId);if(!t)return oldLabCheckout.call(this,testId);this._dmCareLabTestId=testId;this._dmCareLabVisit=this._dmCareLabVisit||'home';return '<div class="c-home" style="max-width:900px;margin:auto"><button class="btn btn-g btn-sm" onclick="location.hash=\'#/customer/labbook\'">← All tests</button><h2 style="margin:14px 0">🧪 '+esc(t.name)+'</h2><p class="dm-care-muted">Compare partner lab prices and choose home sample collection or lab visit.</p><div class="dm-care-card"><strong>Catalogue reference: '+money(t.price)+'</strong><p class="dm-care-muted">Final partner price is the lab-published price shown below.</p></div><div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:14px 0"><button class="card" onclick="A.setLabCollection(\'home\')" style="padding:14px;border:2px solid '+(this._dmCareLabVisit==='home'?'var(--primary)':'var(--border)')+'">🏠 Home sample collection</button><button class="card" onclick="A.setLabCollection(\'clinic\')" style="padding:14px;border:2px solid '+(this._dmCareLabVisit==='clinic'?'var(--primary)':'var(--border)')+'">🏥 Visit laboratory</button></div><label>Compare test at partner labs</label><select class="inp" id="dm-lab-test" onchange="A.renderCareCentres(\'lab\')"><option value="'+esc(t.id)+'" selected>'+esc(t.name)+'</option></select>'+this._dmCarePanel('lab')+'<div class="dm-care-card"><h3>Patient & appointment details</h3><p class="dm-care-muted">Select a laboratory above. Home collection fee is shown only when the lab has configured it; otherwise the lab confirms the fee before acceptance.</p><div class="dm-care-form" style="margin-top:12px"><div class="inp-grp"><label>Patient full name *</label><input class="inp" id="dm-lab-name" maxlength="120" value="'+esc(this.user?.name||'')+'"/></div><div class="inp-grp"><label>Mobile number *</label><input class="inp" id="dm-lab-phone" inputmode="numeric" maxlength="10" placeholder="10-digit mobile"/></div><div class="inp-grp"><label>Appointment date *</label><input class="inp" type="date" id="dm-lab-date" min="'+today()+'" value="'+today()+'"/></div><div class="inp-grp"><label>Slot start *</label><input class="inp" type="time" id="dm-lab-start" value="08:00"/></div><div class="inp-grp"><label>Slot end *</label><input class="inp" type="time" id="dm-lab-end" value="09:00"/></div></div><div id="dm-lab-selected" class="dm-care-muted" style="margin:10px 0">No lab selected.</div><button class="btn btn-g btn-sm" onclick="A.loadCareLabSlots()">Load available lab slots</button><div id="dm-lab-slots" style="margin:8px 0"></div><div id="dm-lab-home-address" style="'+(this._dmCareLabVisit==='home'?'':'display:none')+'"><label>Complete home address *</label><textarea class="inp" id="dm-lab-address" rows="2" placeholder="House, street, area, city, PIN code"></textarea><label style="display:block;margin-top:8px">Landmark</label><input class="inp" id="dm-lab-landmark" placeholder="Nearby landmark"/></div><button class="btn btn-p btn-block" style="margin-top:14px" onclick="A.confirmCareLabBooking()">Confirm lab booking request</button><p class="dm-care-muted" style="margin-top:8px">Status remains Pending Confirmation until the lab accepts. Payment is pending until collected and verified.</p></div></div>';};
P.setLabCollection=function(v){this._dmCareLabVisit=v==='clinic'?'clinic':'home';this._dmCareSelectedLab=null;this._dmCareSlot=null;this.route();};
P.loadCareLabSlots=async function(){const s=this._dmCareSelectedLab,date=document.getElementById('dm-lab-date')?.value,root=document.getElementById('dm-lab-slots');if(!s||!date||date<today()){if(root)root.textContent='Select a lab and valid date first.';return;}root.textContent='Loading available slots…';const {data,error}=await window.supabase.rpc('get_available_care_slots',{p_centre_id:s.centre.id,p_date:date});if(error){root.textContent=error.message;return;}this._dmCareLabSlots=data||[];this._dmCareSlot=null;if(!this._dmCareLabSlots.length){root.textContent='No slots published for this date. Choose another date.';return;}root.innerHTML=this._dmCareLabSlots.map((x,i)=>'<button class="btn btn-g btn-sm" style="margin:4px" onclick="A.selectCareLabSlot('+i+')">'+esc(String(x.slot_start).slice(0,5))+'–'+esc(String(x.slot_end).slice(0,5))+'</button>').join('');};P.selectCareLabSlot=function(i){const s=this._dmCareLabSlots?.[i];if(!s)return;this._dmCareLabSlot=s;const root=document.getElementById('dm-lab-slots');if(root)root.innerHTML=this._dmCareLabSlots.map((x,j)=>'<button class="btn '+(i===j?'btn-p':'btn-g')+' btn-sm" style="margin:4px" onclick="A.selectCareLabSlot('+j+')">'+esc(String(x.slot_start).slice(0,5))+'–'+esc(String(x.slot_end).slice(0,5))+'</button>').join('');};P.confirmCareLabBooking=async function(){const s=this._dmCareSelectedLab;if(!s)return this.toast('Select a nearby lab with a listed test first.','error');const val=id=>document.getElementById(id)?.value?.trim()||'',name=val('dm-lab-name'),phone=val('dm-lab-phone'),date=val('dm-lab-date'),slot=this._dmCareLabSlot,address=val('dm-lab-address'),landmark=val('dm-lab-landmark');if(!name||! /^[6-9]\d{9}$/.test(phone)||!date||date<today()||!slot)return this.toast('Enter valid patient details, date and select an available slot.','error');if(this._dmCareLabVisit==='home'&&!address)return this.toast('Enter the home collection address.','error');const {data,error}=await window.supabase.rpc('create_lab_booking',{p_centre_id:s.centre.id,p_test_name:s.service.service_name,p_patient_name:name,p_patient_phone:'+91'+phone,p_collection_method:this._dmCareLabVisit,p_home_address:this._dmCareLabVisit==='home'?address:null,p_landmark:this._dmCareLabVisit==='home'?landmark:null,p_appointment_date:date,p_slot_start:slot.slot_start,p_slot_end:slot.slot_end});if(error)return this.toast(error.message,'error');const root=document.querySelector('.c-home');if(root)root.innerHTML='<div class="dm-care-card" style="text-align:center;padding:28px"><div style="font-size:40px">✅</div><h2>Lab booking request submitted</h2><p>Booking ID: <strong>'+esc(data.booking_code)+'</strong></p><p>Status: <strong>Pending Confirmation</strong></p><p>'+esc(s.centre.name)+' · '+esc(s.test.name)+'</p><p>'+esc(date)+' · '+esc(String(slot.slot_start).slice(0,5))+'–'+esc(String(slot.slot_end).slice(0,5))+'</p><p>Collection: '+(this._dmCareLabVisit==='home'?'Home sample collection':'Visit laboratory')+'</p><p>Estimated total: '+money(data.total_charge)+'</p><p class="dm-care-muted">The laboratory must accept the request. Payment remains pending until verified.</p><button class="btn btn-p" onclick="location.hash=\'#/customer/services\'">Back to services</button></div>';this.toast('Lab request sent to the laboratory.','success');};

const oldCentre=P.viewServiceCentreBookings;
if(typeof oldCentre==='function')P.viewServiceCentreBookings=async function(app){
 const context=await oldCentre.call(this,app);if(!context)return;
 const host=app.querySelector('.main-body.page');if(!host)return;
 const {profile,centre,editing}=context;
 const isPhysio=centre.category==='physio';
 const {data:labs,error:labsError}=!editing&&!isPhysio?await window.supabase.from('lab_bookings').select('*').eq('centre_id',profile.centre_id).order('created_at',{ascending:false}):{data:[],error:null};
 const physio=(context.bookings||[]).filter(b=>['accepted','completed'].includes(b.status)),physioError=context.error;
 if(!host.isConnected||this.user?.id!==profile.user_id)return;const box=document.createElement('section');box.className='dm-care-card';
 if(!isPhysio)box.innerHTML='<h2>🧪 Lab booking requests</h2><form class="dm-lab-search" onsubmit="event.preventDefault();A.searchCentreLabBooking(this)"><label>Search booking ID<input class="inp" name="code" placeholder="LAB-..." required maxlength="80"></label><button class="btn btn-p">Search</button><button type="button" class="btn btn-g" onclick="A.clearCentreLabSearch(this.form)">Clear</button></form><div data-lab-search-result role="status"></div><div data-lab-list>'+(labsError?'<p>Unable to load laboratory requests. Refresh to retry.</p>':((labs||[]).map(staffLabCard).join('')||'<p class="dm-care-muted">No lab requests yet.</p>'))+'</div>';
 if(isPhysio)box.innerHTML='<h2>🩺 Publish recovery plan</h2><p class="dm-care-muted">Only after assessment. Recovery is individual; review and revise this estimate as the patient progresses.</p><div class="dm-care-form"><div class="inp-grp"><label>Accepted patient booking</label><select class="inp" id="dm-plan-booking">'+(physio||[]).filter(b=>b.status==='accepted'||b.status==='completed').map(b=>'<option value="'+b.id+'">'+esc(b.patient_name)+' · '+esc(b.therapy)+' · '+esc(b.booking_code)+'</option>').join('')+'</select></div><div class="inp-grp"><label>Duration (weeks)</label><input class="inp" id="dm-plan-weeks" type="number" min="1" max="52" value="4"/></div><div class="inp-grp"><label>Sessions per week</label><input class="inp" id="dm-plan-frequency" type="number" min="1" max="7" value="2"/></div><div class="inp-grp"><label>Fee per session (₹)</label><input class="inp" id="dm-plan-fee" type="number" min="0" step="1"/></div><div class="inp-grp"><label>Start date</label><input class="inp" id="dm-plan-start" type="date" min="'+today()+'" value="'+today()+'"/></div><div class="inp-grp"><label>Reassessment date</label><input class="inp" id="dm-plan-review" type="date"/></div></div><div class="inp-grp" style="margin-top:10px"><label>Goals / clinician notes</label><textarea class="inp" id="dm-plan-goals" rows="2"></textarea></div><button class="btn btn-p" style="margin-top:12px" onclick="A.createCarePlan()">Publish plan</button>';
 if(isPhysio&&physioError)box.innerHTML+='<p>Unable to load recovery plan patients. Refresh to retry.</p>';if(!editing)host.appendChild(box);const serviceCharge=app.querySelector('#centre-service-charge');if(serviceCharge&&!app.querySelector('#centre-home-visit-fee')&&!app.querySelector('#centre-home-collection-fee'))serviceCharge.insertAdjacentHTML('afterend',isPhysio?'<label style="display:block;margin-top:8px">Home visit surcharge (₹)</label><input class="inp" id="centre-home-visit-fee" type="number" min="0" step="0.01" placeholder="Physiotherapy home visit fee"/>':'<label style="display:block;margin-top:8px">Home sample collection fee (₹)</label><input class="inp" id="centre-home-collection-fee" type="number" min="0" step="0.01" placeholder="Laboratory home collection fee"/>');
 if(!isPhysio&&!this._careLabChannel)this._careLabChannel=window.supabase.channel('centre-labs-'+profile.centre_id).on('postgres_changes',{event:'INSERT',schema:'public',table:'lab_bookings',filter:'centre_id=eq.'+profile.centre_id},()=>{if(location.hash==='#/service-centre/bookings')this.viewServiceCentreBookings(document.getElementById('app'));}).subscribe();
 return context;
};
P.completeCareBooking=async function(type,id){const fn=type==='lab'?'set_lab_booking_status':'set_physio_booking_status';const {error}=await window.supabase.rpc(fn,{p_booking_id:id,p_status:'completed'});if(error)return this.toast(error.message,'error');this.toast('Service marked delivered. Booking is completed once payment is also verified.','success');this.viewServiceCentreBookings(document.getElementById('app'));};
P.updateCareLabRequest=async function(id,status){if(!['accepted','rejected'].includes(status))return this.toast('Invalid booking decision.','error');const {error}=await window.supabase.rpc('set_lab_booking_status',{p_booking_id:id,p_status:status});if(error)return this.toast(error.message,'error');this.toast(status==='accepted'?'Lab booking confirmed.':'Lab booking rejected.','success');this.viewServiceCentreBookings(document.getElementById('app'));};
P.markCareLabPaid=async function(id){if(!window.confirm('Confirm that payment was actually received and verified.'))return;const {error}=await window.supabase.rpc('set_lab_payment_paid',{p_booking_id:id});if(error)return this.toast(error.message,'error');this.toast('Lab payment marked received.','success');this.viewServiceCentreBookings(document.getElementById('app'));};
P.createCarePlan=async function(){const val=id=>document.getElementById(id)?.value||'',booking=val('dm-plan-booking'),weeks=Number(val('dm-plan-weeks')),freq=Number(val('dm-plan-frequency')),fee=Number(val('dm-plan-fee')),start=val('dm-plan-start'),review=val('dm-plan-review'),goals=val('dm-plan-goals').trim();if(!booking||!Number.isInteger(weeks)||weeks<1||weeks>52||!Number.isInteger(freq)||freq<1||freq>7||!Number.isFinite(fee)||fee<0||!start||start<today()||!goals)return this.toast('Complete all plan fields with valid values.','error');const profile=await this._refreshAuthenticatedProfile();const {data:bookingRow,error:bookingError}=await window.supabase.from('physio_bookings').select('customer_id,status').eq('id',booking).eq('centre_id',profile.centre_id).maybeSingle();if(bookingError||!bookingRow||!['accepted','completed'].includes(bookingRow.status))return this.toast('Choose an accepted patient booking first.','error');const {error}=await window.supabase.from('physio_treatment_plans').insert({booking_id:booking,centre_id:profile.centre_id,patient_id:bookingRow.customer_id,duration_weeks:weeks,sessions_per_week:freq,estimated_sessions:weeks*freq,session_charge:fee,estimated_total:weeks*freq*fee,starts_on:start,review_due:review||null,clinician_goals:goals,status:'active'});if(error)return this.toast(error.message,'error');this.toast('Clinician-led recovery plan published.','success');this.viewServiceCentreBookings(document.getElementById('app'));};
const oldCustomer=P.loadCustomerPhysioBookings;if(typeof oldCustomer==='function')P.loadCustomerPhysioBookings=async function(){await oldCustomer.call(this);const root=document.getElementById('my-physio-bookings');if(!root)return;const {data,error}=await window.supabase.from('physio_treatment_plans').select('id,duration_weeks,sessions_per_week,estimated_sessions,session_charge,estimated_total,starts_on,review_due,clinician_goals,status,service_centres(name)').eq('patient_id',this.user.id).order('created_at',{ascending:false});const box=document.createElement('section');box.className='dm-care-card';box.innerHTML='<h3>📅 My recovery & cost plan</h3><p class="dm-care-muted">Clinician-approved estimate. Recovery time varies; the physiotherapist reassesses progress and may revise the number of sessions.</p>'+(error?'<p>'+esc(error.message)+'</p>':(data||[]).map(p=>'<article class="dm-care-card"><strong>'+esc(p.service_centres?.name||'Physiotherapy centre')+' · '+esc(p.status)+'</strong><p>'+p.duration_weeks+' weeks · '+p.sessions_per_week+' sessions/week · '+p.estimated_sessions+' estimated sessions</p><p>Estimated total: <strong>'+money(p.estimated_total)+'</strong> ('+money(p.session_charge)+' per session)</p><p>Starts: '+esc(p.starts_on)+' · Reassessment: '+esc(p.review_due||'To be scheduled')+'</p><p class="dm-care-muted">'+esc(p.clinician_goals)+'</p></article>').join('')||'<p class="dm-care-muted">No plan published yet. Book an assessment first.</p>');root.appendChild(box);await this.loadCareCustomerBookings('physio');await this.loadCareNotifications(root);};
console.info('DORMEDS Care Marketplace loaded.');
P.submitCareReview=async function(type,id,centreId){const rating=Number(document.getElementById('dm-review-rating-'+id)?.value),review=document.getElementById('dm-review-text-'+id)?.value?.trim()||null;if(!Number.isInteger(rating)||rating<1||rating>5)return this.toast('Choose a rating from 1 to 5.','error');const {error}=await window.supabase.from('service_centre_reviews').insert({centre_id:centreId,customer_id:this.user.id,booking_type:type,booking_id:id,rating,review});if(error)return this.toast(error.message,'error');this.toast('Thank you for rating the completed service.','success');this.loadCareCustomerBookings();};

const oldAddService=P.addCentreService;
P.addCentreService=async function(){
 const profile=await this._refreshAuthenticatedProfile(),name=document.getElementById('centre-service-name')?.value?.trim();
 const raw=id=>document.getElementById(id)?.value??'',num=x=>x===''?null:Number(x);
 const {data:centre,error:categoryError}=await window.supabase.from('service_centres').select('category,auth_user_id').eq('id',profile?.centre_id).maybeSingle();
 if(categoryError||centre?.auth_user_id!==profile?.user_id||!['physio','lab'].includes(centre?.category))return this.toast('Centre category could not be verified.','error');
 const charge=num(raw('centre-service-charge')),homeVisit=centre.category==='physio'?num(raw('centre-home-visit-fee')):null,homeLab=centre.category==='lab'?num(raw('centre-home-collection-fee')):null;
 if(!name||[charge,homeVisit,homeLab].some(x=>x!==null&&(!Number.isFinite(x)||x<0)))return this.toast('Enter a service name and valid non-negative prices.','error');
 const {error}=await window.supabase.from('service_centre_services').upsert({centre_id:profile.centre_id,service_name:name,charge,home_visit_fee:homeVisit,home_collection_fee:homeLab,active:true},{onConflict:'centre_id,service_name'});
 if(error)return this.toast(error.message,'error');this.toast('Service and visit fees saved.','success');this.viewServiceCentreBookings(document.getElementById('app'));
};
const bucket='dormeds-lab-reports';
const uuidRe=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reportName=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$/i;
const formatStamp=value=>value?new Date(value).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',dateStyle:'medium',timeStyle:'short'})+' IST':'';
const labRow=(title,value)=>value==null||value===''?'':'<div><dt>'+title+'</dt><dd>'+esc(value)+'</dd></div>';
const labItems=b=>Array.isArray(b.test_items)&&b.test_items.length?b.test_items:[{name:b.test_name,price:b.test_price,service_id:'single'}];
const testKey=item=>item.service_id==='single'?'single':uuidRe.test(item.service_id||'')?item.service_id.toLowerCase():null;
const reportPanel=(b,staff=false)=>`
 <section class="dm-report" data-booking="${esc(b.id)}" data-report-panel data-staff="${staff?'yes':'no'}" data-edit="${staff&&['accepted','completed'].includes(b.status)?'yes':'no'}">
  <div class="dm-report-head"><h4>${staff?'Upload & manage test results':'Test results & reports'}</h4><button type="button" class="btn btn-g btn-sm" onclick="A.loadLabReports(this.closest('[data-report-panel]'))">Refresh reports</button></div>
  ${staff&&!['accepted','completed'].includes(b.status)?'<p>Confirm this booking before uploading reports.</p>':''}
  ${labItems(b).map(item=>`<article class="dm-report-test" data-test="${esc(testKey(item)||'invalid')}" data-test-name="${esc(item.name)}">
    <strong>${esc(item.name)}</strong><div data-files role="status">Loading report status when opened…</div>
    ${staff&&['accepted','completed'].includes(b.status)&&testKey(item)?`<form onsubmit="event.preventDefault();A.uploadLabReport(this)">
      <label>Upload final report (PDF, JPG or PNG, max 5 MB each)<input class="inp" type="file" name="report" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" multiple required></label>
      <button class="btn btn-p btn-sm">Upload & notify patient</button><button type="button" class="btn btn-g btn-sm" onclick="delete this.form.dataset.replace;this.form.reset();this.form.querySelector('p').textContent='Replacement cleared.'">Clear selection / replacement</button><p role="status"></p>
    </form>`:''}
  </article>`).join('')}
  <article class="dm-report-test" data-test="legacy" data-test-name="Earlier booking reports" hidden><strong>Earlier booking reports (not linked to an individual test)</strong><div data-files role="status"></div></article>
 </section>`;
const reportPath=(panel,group,file)=>{
 const id=panel.dataset.booking,key=group.dataset.test;
 if(!uuidRe.test(id)||!reportName.test(file))return null;
 if(key==='legacy')return file.endsWith('.pdf')?id+'/'+file:null;
 return key==='single'||uuidRe.test(key)?id+'/'+key+'/'+file:null;
};
const reportFolder=(panel,group)=>group.dataset.test==='legacy'?panel.dataset.booking:panel.dataset.booking+'/'+group.dataset.test;
P.loadLabReportPanels=function(host){return Promise.all(Array.from(host.querySelectorAll?.('[data-report-panel]')||[]).map(p=>this.loadLabReports(p)));};
P.loadLabReports=async function(panel){
 const uid=this.user?.id,seq=panel._reportSeq=(panel._reportSeq||0)+1;
 if(!uid||!uuidRe.test(panel.dataset.booking))return;
 const valid=()=>this.user?.id===uid&&panel._reportSeq===seq&&panel.isConnected!==false;
 await Promise.all(Array.from(panel.querySelectorAll('[data-test]')).map(async group=>{
  const key=group.dataset.test,root=group.querySelector('[data-files]');
  if(key==='invalid'){root.textContent='Test identifier unavailable. Contact the laboratory.';return;}
  root.textContent='Loading reports…';
  try{
   const files=[];let offset=0;
   for(;;){
    const {data,error}=await window.supabase.storage.from(bucket).list(reportFolder(panel,group),{limit:100,offset,sortBy:{column:'name',order:'asc'}});
    if(error)throw error;
    files.push(...(data||[]).filter(f=>reportPath(panel,group,f.name)));
    if(!data||data.length<100)break;
    offset+=data.length;
   }
   if(!valid())return;
   if(key==='legacy')group.hidden=!files.length;
   root.innerHTML=files.length?`<p class="dm-report-ready">${files.length} report(s) available</p>`+files.map((f,i)=>`
    <div class="dm-report-file"><span>Report ${i+1} · ${esc(formatStamp(f.created_at))}</span><div class="dm-care-actions">
      <button type="button" class="btn btn-p btn-sm" data-file="${esc(f.name)}" onclick="A.openLabReport(this,false)">View report</button>
      <button type="button" class="btn btn-g btn-sm" data-file="${esc(f.name)}" onclick="A.openLabReport(this,true)">Download</button>
      ${panel.dataset.edit==='yes'&&key!=='legacy'?`<button type="button" class="btn btn-g btn-sm" data-file="${esc(f.name)}" onclick="A.notifyExistingLabReport(this)">Notify patient</button><button type="button" class="btn btn-g btn-sm" data-file="${esc(f.name)}" onclick="A.replaceLabReport(this)">Replace</button><button type="button" class="btn btn-g btn-sm" data-file="${esc(f.name)}" onclick="A.removeLabReport(this)">Remove</button>`:''}
    </div></div>`).join(''):'<p>Report awaited</p>';
  }catch{if(valid()){if(key==='legacy')group.hidden=false;root.textContent='Reports unavailable. Refresh to retry.';}}
 }));
};
const detectReport=async file=>{
 const a=new Uint8Array(await file.slice(0,8).arrayBuffer());
 if(a.length>=5&&String.fromCharCode(...a.slice(0,5))==='%PDF-')return {ext:'pdf',mime:'application/pdf'};
 if(a.length>=3&&a[0]===255&&a[1]===216&&a[2]===255)return {ext:'jpg',mime:'image/jpeg'};
 if(a.length===8&&[137,80,78,71,13,10,26,10].every((v,i)=>a[i]===v))return {ext:'png',mime:'image/png'};
 return null;
};
P.openLabReport=async function(button,download){
 const panel=button.closest('[data-report-panel]'),group=button.closest('[data-test]'),path=reportPath(panel,group,button.dataset.file);
 if(!path||button.disabled||!this.user?.id)return;
 const uid=this.user.id;
 const tab=download?null:window.open('about:blank','_blank');
 if(!download&&!tab)return this.toast('Allow pop-ups to view the report, or use Download.','warning');
 if(tab){tab.opener=null;tab.document.body.textContent='Loading private report…';}
 button.disabled=true;let url;
 try{
  const {data,error}=await window.supabase.storage.from(bucket).download(path);
  const type=data&&await detectReport(data);
  if(error||!type||!path.endsWith('.'+type.ext)||this.user?.id!==uid)throw new Error();
  url=URL.createObjectURL(new Blob([data],{type:type.mime}));
  if(download){
   const a=document.createElement('a');a.href=url;a.download='DORMEDS-'+(group.dataset.testName||'report').replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,70)+'-'+button.dataset.file;a.click();
   setTimeout(()=>URL.revokeObjectURL(url),60000);
  }else{tab.location.href=url;const timer=setInterval(()=>{if(tab.closed){clearInterval(timer);URL.revokeObjectURL(url);}},2000);}
 }catch{if(url)URL.revokeObjectURL(url);tab?.close();this.toast('Could not open this report. Please retry.','error');}
 finally{button.disabled=false;}
};
P.notifyExistingLabReport=async function(button){
 const path=reportPath(button.closest('[data-report-panel]'),button.closest('[data-test]'),button.dataset.file);
 if(!path||button.disabled)return;
 button.disabled=true;
 try{const {error}=await window.supabase.rpc('dormeds_notify_lab_report',{p_path:path});if(error)throw error;this.toast('Patient notification recorded.','success');}
 catch{this.toast('Notification failed. Try again.','error');}finally{button.disabled=false;}
};
P.uploadLabReport=async function(form){
 const panel=form.closest('[data-report-panel]'),group=form.closest('[data-test]'),files=Array.from(form.elements.report.files),msg=form.querySelector('p'),btn=form.querySelector('button');
 if(btn.disabled||!files.length||!this.user?.id||panel.dataset.edit!=='yes')return;
 if(form.dataset.replace&&files.length!==1){msg.textContent='Select exactly one replacement report.';return;}
 const uid=this.user.id;
 btn.disabled=true;let uploaded=0,notified=0,failed=0;
 try{
  const validated=await Promise.all(files.map(async file=>({file,type:file.size<=5242880?await detectReport(file):null})));
  if(validated.some(x=>!x.type)){msg.textContent='Choose valid PDF/JPG/PNG files up to 5 MB each.';return;}
  if(!window.confirm('Share '+files.length+' report(s) for '+group.dataset.testName+'? Verify the patient, booking and test first.'))return;
  msg.textContent='Uploading…';
  for(const {file,type} of validated){
   if(this.user?.id!==uid)break;
   const path=reportPath(panel,group,crypto.randomUUID()+'.'+type.ext);
   if(!path||group.dataset.test==='legacy'){failed++;continue;}
   const {error}=await window.supabase.storage.from(bucket).upload(path,file,{contentType:type.mime,upsert:false,cacheControl:'0'});
   if(error){failed++;continue;}uploaded++;
   const {error:notifyError}=await window.supabase.rpc('dormeds_notify_lab_report',{p_path:path});if(!notifyError)notified++;
  }
  if(this.user?.id!==uid)return;
  // Replace only after successful new upload; never overwrite an existing object.
  if(form.dataset.replace&&uploaded===1&&failed===0&&files.length===1){
   const old=reportPath(panel,group,form.dataset.replace);
   if(!old)throw new Error('Invalid replacement target');
   const {data,error}=await window.supabase.storage.from(bucket).remove([old]);
   if(error||!data?.length){msg.textContent='New report uploaded. Old report could not be removed; both are retained.';await this.loadLabReports(panel);return;}
  }
  form.reset();delete form.dataset.replace;msg.textContent=uploaded+' report(s) uploaded. '+(failed?failed+' failed. ':'')+(uploaded===0?'No report shared.':uploaded>notified?'Notification pending — use Notify patient.':'Patient notified.');
  await this.loadLabReports(panel);
 }catch{msg.textContent=uploaded?'Some reports uploaded. Refresh to verify before retrying.':'Upload failed. Check access and connection.';}
 finally{btn.disabled=false;}
};
P.replaceLabReport=function(button){
 const group=button.closest('[data-test]'),form=group.querySelector('form');
 if(!form)return this.toast('This report can no longer be changed.','warning');
 if(!window.confirm('Replace this exact report? Choose one new file, then press Upload & notify patient.'))return;
 form.dataset.replace=button.dataset.file;form.querySelector('p').textContent='Replacement selected: old report is removed only after new upload succeeds. Use Cancel replacement to upload normally.';form.elements.report.click();
};
P.removeLabReport=async function(button){
 const panel=button.closest('[data-report-panel]'),group=button.closest('[data-test]'),path=reportPath(panel,group,button.dataset.file);
 if(!path||group.dataset.test==='legacy'||button.disabled||!window.confirm('Remove this report? The patient will no longer be able to access it.'))return;
 button.disabled=true;
 try{const {data,error}=await window.supabase.storage.from(bucket).remove([path]);if(error||!data?.length)throw error;this.toast('Report removed.','success');await this.loadLabReports(panel);}
 catch{this.toast('Unable to remove report.','error');}finally{button.disabled=false;}
};
const staffLabCard=b=>`
 <details class="dm-lab-record" data-record="${esc(b.id)}" ontoggle="if(this.open)A.loadLabReportPanels(this)">
  <summary><span class="dm-lab-line"><strong>${esc(b.booking_code)}</strong><b>${esc(P.careBookingStatus(b))}</b></span><strong>${esc(b.patient_name)} · ${esc(b.test_name)}</strong><span>${esc(b.appointment_date)} · ${esc(String(b.slot_start||'').slice(0,5))} · ${esc(b.payment_status)}</span><span class="dm-lab-open">View booking & manage reports</span></summary>
  <div class="dm-lab-body"><h4>Patient & appointment</h4><dl>
  ${labRow('Booking ID',b.booking_code)}${labRow('Patient',b.patient_name)}${labRow('Mobile',b.patient_phone)}${labRow('Centre',b.centre_name)}${labRow('Collection',b.collection_method==='home'?'Home collection':'Lab visit')}${labRow('Address',b.home_address||b.centre_address)}${labRow('Landmark',b.landmark)}${labRow('Date',b.appointment_date)}${labRow('Time',[b.slot_start,b.slot_end].filter(Boolean).map(t=>String(t).slice(0,5)).join('–')+' IST')}${labRow('Booked on',formatStamp(b.created_at))}${labRow('Service delivered',formatStamp(b.completed_at))}
  </dl><h4>Tests & payment</h4><dl>${labItems(b).map(t=>labRow(esc(t.name),t.price==null?'Included':money(t.price))).join('')}${labRow('Collection fee',money(b.collection_fee))}${labRow('Total',money(b.total_charge))}${labRow('Payment method',b.payment_method)}${labRow('Payment status',b.payment_status)}${labRow('Booking status',P.careBookingStatus(b))}</dl>
  <div class="dm-care-actions">
  ${b.status==='pending_confirmation'?'<button class="btn btn-p btn-sm" onclick="A.updateCareLabRequest(\''+b.id+'\',\'accepted\')">Accept</button> <button class="btn btn-g btn-sm" onclick="A.updateCareLabRequest(\''+b.id+'\',\'rejected\')">Reject</button>':''}
  ${b.status==='accepted'?'<button class="btn btn-s btn-sm" onclick="A.completeCareBooking(\'lab\',\''+b.id+'\')">Mark completed</button>':''}
  ${b.payment_status==='pending'&&['accepted','completed'].includes(b.status)?'<button class="btn btn-s btn-sm" onclick="A.markCareLabPaid(\''+b.id+'\')">Mark paid</button>':''}</div>
  ${reportPanel(b,true)}</div></details>`;
P.clearCentreLabSearch=function(form){const parent=form.parentElement;form.reset();parent.querySelector('[data-lab-search-result]').innerHTML='';parent.querySelector('[data-lab-list]').hidden=false;form._searchSeq=(form._searchSeq||0)+1;};
P.searchCentreLabBooking=async function(form){
 const code=form.elements.code.value.trim().toUpperCase(),root=form.parentElement.querySelector('[data-lab-search-result]'),list=form.parentElement.querySelector('[data-lab-list]'),uid=this.user?.id,seq=form._searchSeq=(form._searchSeq||0)+1;
 if(!code||!uid)return;
 root.textContent='Searching…';list.hidden=true;
 const active=()=>form.isConnected!==false&&this.user?.id===uid&&form._searchSeq===seq;
 try{
  const profile=await this._refreshAuthenticatedProfile();
  if(!profile||profile.role!=='service_centre'||!profile.centre_id)throw new Error();
  const {data:b,error}=await window.supabase.from('lab_bookings').select('*').eq('centre_id',profile.centre_id).eq('booking_code',code).maybeSingle();
  if(!active())return;if(error)throw error;
  root.innerHTML=b&&b.centre_id===profile.centre_id?staffLabCard(b):'<p>No booking found for this centre.</p>';
  const card=root.querySelector?.('.dm-lab-record');if(card){card.open=true;await this.loadLabReportPanels(card);}
 }catch{if(active())root.textContent='Unable to search bookings. Retry.';}
};
const labHistoryCard=b=>{
 const c=b.service_centres||{},name=b.centre_name||c.name||'Partner laboratory';
 const phone=b.centre_phone||c.phone||'',tel=phone.replace(/[^0-9+]/g,'');
 const address=b.centre_address||c.address;
 const coords=c.latitude!=null&&c.longitude!=null?c.latitude+','+c.longitude:null;
 const query=coords||[name,address].filter(Boolean).join(', ');
 const status=P.careBookingStatus(b);
 const home=b.collection_method==='home',active=['pending_confirmation','accepted'].includes(b.status);
 const time=[b.slot_start,b.slot_end].filter(Boolean).map(t=>t.slice(0,5)).join('–');
 const date=b.appointment_date?new Date(b.appointment_date+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'';
 const items=Array.isArray(b.test_items)&&b.test_items.length?b.test_items:[{name:b.test_name,price:b.test_price}];
 const paid=b.payment_status==='paid',due=paid||['cancelled','rejected'].includes(b.status)?'₹0':b.payment_status==='refunded'?'Refunded':money(b.total_charge);
 return `<details class="dm-lab-record" data-record="${esc(b.id)}" ontoggle="if(this.open)A.loadLabReportPanels(this)">
  <summary>
   <span class="dm-lab-line"><small>${esc(b.booking_code)}</small><b>${esc(status)}</b></span>
   <strong>${esc(b.test_name)}</strong>
   <span>${esc(name)} · ${home?'Home collection':'Lab visit'}</span>
   <span>${esc(date)} · ${esc(time)} IST</span>
   <span class="dm-lab-line"><b>${esc(money(b.total_charge))}</b><span class="dm-lab-open">View details & results</span></span>
  </summary>
  <div class="dm-lab-body">
   <h4>Booking confirmation</h4>
   <dl>${labRow('Booking ID',b.booking_code)}${labRow('Status',status)}${labRow('Booked on',formatStamp(b.created_at))}${labRow('Service delivered on',formatStamp(b.completed_at))}
   ${labRow('Patient',b.patient_name)}${labRow('Mobile',b.patient_phone)}${home?labRow('Collection address',b.home_address)+labRow('Landmark',b.landmark):''}</dl>
   <h4>${esc(name)}</h4>
   <p>${esc(address||'Centre address unavailable')}</p><p>${esc(phone||'Contact number unavailable')}</p>
   <div class="dm-care-actions">
    ${/^\+?\d{7,15}$/.test(tel)?'<a class="btn btn-p btn-sm" href="tel:'+tel+'">Call lab</a>':''}
    ${coords||address||b.centre_name||c.name?'<a class="btn btn-p btn-sm" target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&amp;query='+esc(encodeURIComponent(query))+'">Google Maps ↗</a>':''}
   </div>
   <h4>Tests & payment</h4>
   <dl>${items.map(item=>labRow(esc(item.name),item.price==null?'Included in total':money(item.price))).join('')}
   ${home?labRow('Collection fee',money(b.collection_fee)):''}
   ${labRow('Total charge',money(b.total_charge))}${labRow('Payment method',b.payment_method?.replaceAll('_',' ')||(home?'Pay at home':'Pay at centre'))}
   ${labRow('Payment status',b.payment_status)}${labRow('Amount due',due)}</dl>
   ${reportPanel(b)}
   ${active&&b.payment_status==='pending'?'<button class="btn btn-g btn-sm" onclick="A.cancelCareBooking(\'lab\',\''+esc(b.id)+'\')">Cancel booking</button>':''}
   ${b.status==='rejected'?'<button class="btn btn-p btn-sm" onclick="location.hash=\'#/customer/labbook\'">Select another lab or slot</button>':''}
  </div>
 </details>`;
};
P.cLabBookings=function(){setTimeout(()=>this.loadCareCustomerBookings('lab'),0);return '<div class="c-home"><h2>'+ (this._labReportsOnly?'My Lab Reports':'My Laboratory Bookings')+'</h2><div class="dm-care-actions"><button class="btn '+(!this._labReportsOnly?'btn-p':'btn-g')+'" onclick="A.setLabReportMode(false)">My Bookings</button><button class="btn '+(this._labReportsOnly?'btn-p':'btn-g')+'" onclick="A.setLabReportMode(true)">My Lab Reports</button></div><div id="my-lab-bookings">Loading bookings…</div><button class="btn btn-p" onclick="location.hash=\'#/customer/labbook\'">Book another test</button></div>';};
P.setLabReportMode=function(mode){this._labReportsOnly=mode; if(location.hash==='#/customer/lab-bookings')this.route();else location.hash='#/customer/lab-bookings';};
P.loadCareCustomerBookings=async function(kind=location.hash.includes('/lab-bookings')?'lab':'physio'){
 const root=document.getElementById(kind==='lab'?'my-lab-bookings':'my-physio-bookings');if(!root)return;
 const isLab=kind==='lab',uid=this.user.id;
 const request=root._request=(root._request||0)+1;
 const [{data:labs,error:labError},{data:physio,error:physioError},{data:reviews}]=await Promise.all([
  isLab?window.supabase.from('lab_bookings').select('*,service_centres(name,address,phone,latitude,longitude)').eq('customer_id',this.user.id).order('created_at',{ascending:false}):Promise.resolve({data:[],error:null}),
  !isLab?window.supabase.from('physio_bookings').select('id,booking_code,centre_id,centre_name,therapy,status,payment_status').eq('customer_id',this.user.id).eq('status','completed').eq('payment_status','paid'):Promise.resolve({data:[],error:null}),
  window.supabase.from('service_centre_reviews').select('booking_id,booking_type').eq('customer_id',this.user.id)
 ]);
 if(!root.isConnected||this.user?.id!==uid||root._request!==request)return;
 const rated=new Set((reviews||[]).map(r=>r.booking_type+':'+r.booking_id));
 const box=document.createElement('section');box.className='dm-care-card';
 const records=(labs||[]).filter(b=>b.customer_id===uid);
 const current=records.filter(b=>['pending_confirmation','accepted'].includes(b.status)||(b.status==='completed'&&!this.isCareBookingComplete(b)&&b.payment_status!=='refunded'));
 const past=records.filter(b=>!current.includes(b));
 const group=(title,rows)=>rows.length?'<h3>'+title+'</h3>'+rows.map(labHistoryCard).join(''):'';
 let html=isLab?(labError?'<p>Could not load bookings. Please refresh to retry.</p>':
 (this._labReportsOnly?group('My lab reports — open a booking to view results',records):group('Current bookings',current)+group('Booking history',past))||'<p>No laboratory bookings yet.</p>'):'';
 if(!isLab||!this._labReportsOnly)html+='<hr/><h3>⭐ Rate a completed service</h3><p class="dm-care-muted">Only completed and paid bookings can be rated. Ratings feed into centre comparisons.</p>';
 (physio||[]).filter(b=>this.isCareBookingComplete(b)).forEach(b=>{if(!rated.has('physio:'+b.id))html+='<article class="dm-care-card"><strong>'+esc(b.centre_name)+' · '+esc(b.therapy)+'</strong><select class="inp" id="dm-review-rating-'+b.id+'"><option value="">Choose rating</option><option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option><option value="3">★★★ Average</option><option value="2">★★ Poor</option><option value="1">★ Very poor</option></select><textarea class="inp" id="dm-review-text-'+b.id+'" rows="2" placeholder="Optional review" style="margin-top:8px"></textarea><button class="btn btn-p btn-sm" style="margin-top:8px" onclick="A.submitCareReview(\'physio\',\''+b.id+'\',\''+b.centre_id+'\')">Submit rating</button></article>';});
 if(!this._labReportsOnly)records.filter(b=>this.isCareBookingComplete(b)).forEach(b=>{if(!rated.has('lab:'+b.id))html+='<article class="dm-care-card"><strong>'+esc(b.centre_name)+' · '+esc(b.test_name)+'</strong><select class="inp" id="dm-review-rating-'+b.id+'"><option value="">Choose rating</option><option value="5">★★★★★ Excellent</option><option value="4">★★★★ Good</option><option value="3">★★★ Average</option><option value="2">★★ Poor</option><option value="1">★ Very poor</option></select><textarea class="inp" id="dm-review-text-'+b.id+'" rows="2" placeholder="Optional review" style="margin-top:8px"></textarea><button class="btn btn-p btn-sm" style="margin-top:8px" onclick="A.submitCareReview(\'lab\',\''+b.id+'\',\''+b.centre_id+'\')">Submit rating</button></article>';});
 if(physioError)html+='<p>'+esc(physioError.message)+'</p>';box.innerHTML=html;if(!root.isConnected)return;const openId=root.querySelector('.dm-lab-record[open]')?.dataset.record;const old=root.querySelector('[data-care-history]');if(old)old.remove();box.dataset.careHistory=kind;
 if(isLab)root.innerHTML='';root.appendChild(box);if(isLab){
 for(const row of box.querySelectorAll('.dm-lab-record'))if(row.dataset.record===openId)row.open=true;
 this._subscribePhysioNotifications();await this.loadCareNotifications(root);}
};

})();
