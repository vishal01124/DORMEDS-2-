/* Centre onboarding: self-request and Super Admin invitations, backed by owner-only RPCs. */
(()=>{
'use strict';
const P=DormedsApp.prototype;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byId=id=>document.getElementById(id);
const field=(label,name,type='text',opts='')=>'<label style="display:block;margin:10px 0">'+label+'<input class="inp" style="width:100%" name="'+name+'" type="'+type+'" '+opts+'></label>';
const details=()=>field('Centre name *','name','text','required maxlength="160"')+'<label>Centre category<select class="inp" name="category" required><option value="physio">Physiotherapy</option><option value="lab">Diagnostic laboratory</option></select></label>'+field('Responsible owner name *','owner_name','text','required maxlength="120"')+field('Public centre phone *','phone','tel','required pattern="[+]?[0-9]{10,15}"')+field('Complete public address *','address','text','required maxlength="500"')+field('Latitude','latitude','number','min="-90" max="90" step="any"')+field('Longitude','longitude','number','min="-180" max="180" step="any"')+field('Registration / licence reference (if applicable)','registration_reference','text','maxlength="250"')+'<label>Services offered<textarea class="inp" name="services" maxlength="2000"></textarea></label>';
const getDetails=f=>Object.fromEntries(['name','category','owner_name','phone','address','latitude','longitude','services','registration_reference'].map(k=>[k,String(f.get(k)||'').trim()]));
const show=(el,msg)=>{if(el)el.textContent=msg;};
const oldLanding=P.viewStaffLanding;
P.viewStaffLanding=function(app,profile){
 oldLanding.apply(this,arguments);
 const host=app.querySelector('.land-content');
 if(host&&(!profile||profile.role==='customer'))host.insertAdjacentHTML('beforeend','<div class="card" style="padding:16px;margin-top:16px"><h3>Register a physiotherapy centre or diagnostic lab</h3><p>Sign in with Google, submit centre details or claim a Super Admin invitation.</p><button class="btn btn-p btn-block" onclick="location.hash=\'#/centre-register\'">Register / Check my request</button></div>');
};
P.viewCentreRegistration=async function(app,profile){
 if(!profile){try{window.sessionStorage?.setItem('dm_centre_registration_intent','1');}catch{}this.viewLogin(app,'service-centre');return;}
 if(profile.role==='service_centre'){location.hash='#/service-centre/bookings';return;}
 if(profile.role!=='customer'){this.viewStaffStatus('Dedicated centre account required','Use a separate Google account to register a centre.',true);return;}
 app.innerHTML='<div class="login" style="align-items:flex-start;padding:20px"><div class="login-card" style="max-width:680px;width:100%"><h2>Centre registration</h2><p>Register your physiotherapy centre or laboratory for Super Admin review. No patient data is available until approval.</p><div id="dm-centre-request-status" role="status">Checking your existing requests…</div><button class="btn btn-g btn-block" onclick="A.route()">Refresh approval status / Open dashboard</button><button class="btn btn-g btn-block" onclick="A.claimCentreInvitation()">Check / claim my Gmail invitation</button><div id="dm-centre-apply-form"></div><button class="btn btn-g btn-block" onclick="A.staffPortalSignOut()">Sign out</button><button class="btn btn-g btn-block" onclick="location.hash=\'#/portals\'">Back to staff portal</button></div></div>';
 const root=byId('dm-centre-request-status');
 try{
 const {data,error}=await window.supabase.from('centre_registration_requests').select('id,name,category,status,centre_id,created_at').eq('applicant_user_id',profile.user_id).order('created_at',{ascending:false});
 if(root!==byId('dm-centre-request-status'))return;
 if(error){show(root,'Could not load your registration: '+(error.message||'Please retry.'));return;}
 const rows=data||[],pending=rows.some(r=>['pending','approved','invited'].includes(r.status));
 root.innerHTML=(rows.some(r=>r.status==='pending')?'<p class="badge badge-w">Registration submitted — awaiting Super Admin approval. Refresh status after approval.</p>':'')+rows.map(r=>'<div class="card" style="padding:12px;margin:10px 0"><strong>'+esc(r.name)+'</strong><p>Status: '+esc(r.status)+(r.centre_id?' · Centre ID: '+esc(r.centre_id):'')+'</p></div>') .join('')||'<p>No registration request yet.</p>';
 if(!pending)byId('dm-centre-apply-form').innerHTML='<form onsubmit="event.preventDefault();A.submitCentreRegistration(this)">'+details()+'<p id="dm-centre-form-message" role="status"></p><button class="btn btn-p btn-block" type="submit">Submit registration request</button></form>';
 }catch(e){show(root,'Could not check requests. Refresh and retry.');}
};
P.submitCentreRegistration=async function(form){
 const btn=form.querySelector('button[type=submit]'),msg=byId('dm-centre-form-message');btn.disabled=true;
 try{const {error}=await window.supabase.rpc('dormeds_centre_apply',{p_details:getDetails(new FormData(form))});if(error)throw error;await this.route();}
 catch(e){show(msg,e.message||'Request failed.');}finally{btn.disabled=false;}
};
P.claimCentreInvitation=async function(){
 const root=byId('dm-centre-request-status');
 try{const {data,error}=await window.supabase.rpc('dormeds_claim_centre_invite');if(error)throw error;if(!data){show(root,'No approved invitation for this Google email. Submit a request or contact Super Admin.');return;}
 await this._refreshAuthenticatedProfile();location.hash='#/service-centre/bookings';}
 catch(e){show(root,e.message||'Cannot claim invitation.');}
};
const oldAccess=P.saAccessManagement;
P.saAccessManagement=async function(){
 const old=await oldAccess.apply(this,arguments);
 const {data:rows,error}=await window.supabase.from('centre_registration_requests').select('*').order('created_at',{ascending:false});
 if(error)return '<div class="sa-card"><h3>Centre registration requests</h3><p>Unable to load requests: '+esc(error.message||'Connection failed')+'</p><button class="btn btn-g" onclick="A.route()">Retry loading</button></div>'+old;
 const {data:centres,error:ce}=await window.supabase.from('service_centres').select('id,name,category,auth_user_id,subscription_status,subscription_end').order('name');
 const list=centres||[],options=list.filter(c=>!c.auth_user_id&&!(rows||[]).some(r=>r.centre_id===c.id&&['invited','approved'].includes(r.status))).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' — '+esc(c.category)+'</option>').join('');
 const queue='<div class="sa-card" style="margin-bottom:16px"><h2>Centre registration requests ('+(rows||[]).filter(r=>r.status==='pending').length+' pending)</h2><button class="btn btn-g btn-sm" onclick="A.route()">Refresh requests</button>'+((rows||[]).map(r=>{
 const c=list.find(x=>x.id===r.centre_id);
 return '<article class="card" id="dm-review-card-'+esc(r.id)+'" style="padding:12px;margin:12px 0"><h3>'+esc(r.name)+' — '+esc(r.category)+'</h3><p>'+esc(r.email)+' · '+esc(r.owner_name)+' · '+esc(r.phone)+'</p><p>'+esc(r.address)+'</p><p>Licence / registration: '+esc(r.registration_reference||'Not supplied')+' · Status: '+esc(r.status)+'</p><p>Services: '+esc(r.services||'Not supplied')+'</p>'+(r.centre_id?'<p>Assigned UUID: '+esc(r.centre_id)+'</p>':'')+(r.status==='pending'?'<button class="btn btn-p btn-sm" data-review-action onclick="A.reviewCentreRequest(\''+esc(r.id)+'\',true)">Approve & generate centre ID</button> ':'')+(['pending','invited'].includes(r.status)?'<button class="btn btn-g btn-sm" data-review-action onclick="A.reviewCentreRequest(\''+esc(r.id)+'\',false)">Reject / revoke invitation</button>':'')+(r.status==='approved'&&c?'<p>Public listing: '+esc(c.subscription_status)+' · '+esc(c.subscription_end)+'</p><label>Listing expiry <input type="date" class="inp" id="dm-centre-until-'+esc(r.id)+'"></label><button class="btn btn-p btn-sm" onclick="A.setRegisteredCentreListing(\''+esc(c.id)+'\',\''+esc(r.id)+'\',true)">Activate listing</button> <button class="btn btn-g btn-sm" onclick="A.setRegisteredCentreListing(\''+esc(c.id)+'\',\''+esc(r.id)+'\',false)">Suspend listing</button>':'')+'<p id="dm-review-status-'+esc(r.id)+'" role="status" style="margin-top:8px"></p></article>';
 }).join('')||'<p>No registration requests yet.</p>')+'</div>';
 const invite='<div class="sa-card" style="margin-bottom:16px"><h2>Manually register / invite centre by Gmail</h2><p>Invite a verified centre owner. They claim access only after signing in with the same verified Google email. A new centre ID is generated automatically.</p><form onsubmit="event.preventDefault();A.createCentreInvitation(this)">'+field('Google email *','email','email','required maxlength="254"')+'<label>Assign existing centre or create new<select class="inp" name="existing" onchange="A.toggleCentreInviteFields(this.form)"><option value="">Create new centre (automatic UUID)</option>'+options+'</select></label><fieldset id="dm-centre-invite-new" style="border:0;padding:0">'+details()+'</fieldset><p id="dm-centre-invite-message" role="status"></p><button class="btn btn-p" type="submit">Create approved invitation</button></form>'+(ce?'<p>Existing centre list could not load.</p>':'')+'</div>';
 return queue+invite+old;
};
P.toggleCentreInviteFields=function(form){const f=form.querySelector('#dm-centre-invite-new');f.disabled=Boolean(form.elements.existing.value);f.hidden=f.disabled;};
P.createCentreInvitation=async function(form){
 const btn=form.querySelector('button[type=submit]'),msg=byId('dm-centre-invite-message'),f=new FormData(form);
 if(!window.confirm('Verify this centre and Google email before creating an invitation. Proceed?'))return;
 btn.disabled=true;
 try{const {error}=await window.supabase.rpc('dormeds_centre_apply',{p_details:getDetails(f),p_email:String(f.get('email')||'').trim(),p_existing_centre:f.get('existing')||null});if(error)throw error;await this.viewSuperAdminPanel(byId('app'),'access');}
 catch(e){show(msg,e.message||'Invitation failed.');}finally{btn.disabled=false;}
};
P.reviewCentreRequest=async function(id,approve){
 if(this._centreReviewBusy)return;
 if(location.hash!=='#/super-admin/access'){this.toast('Open Access Control again before reviewing a request.','error');return;}
 if(!window.confirm(approve?'Confirm centre identity, registration and details before approving?':'Reject this application or revoke this invitation?'))return;
 this._centreReviewBusy=true;
 const root=byId('dm-review-status-'+id),card=byId('dm-review-card-'+id);
 const buttons=Array.from(card?.querySelectorAll('[data-review-action]')||[]);
 const message=(m,type='info')=>{show(root,m);this.toast(esc(m),type);};
 buttons.forEach(b=>b.disabled=true);
 show(root,'Saving your decision…');
 const sb=window.supabase;
 let unlock=false;
 try{
   let result;
   try{result=await sb.rpc('dormeds_review_centre_request',{p_request:id,p_approve:approve});}
   catch(e){result={error:e};}
   if(!result.error&&(!approve||result.data)){
     message(approve?'Approved. Centre ID generated successfully.':'Request rejected.','success');
     if(location.hash==='#/super-admin/access')await this.route();
     return;
   }
   const errorText=String(result.error?.message||'Approval response missing');
   const transport=/failed to fetch|network|load failed|timeout|abort/i.test(errorText);
   // A network failure may occur after the transaction committed. Check the row before retrying a write.
   let check;
   try{check=await sb.from('centre_registration_requests').select('status,centre_id').eq('id',id).maybeSingle();}
   catch(e){check={error:e};}
   const row=check?.data;
   if(!check?.error&&row&&(approve?row.status==='approved'&&row.centre_id:row.status==='rejected')){
     message('The request was already '+row.status+'. Database status verified.','success');
     if(location.hash==='#/super-admin/access')await this.route();
     return;
   }
   if(!check?.error&&row&&['pending','invited'].includes(row.status)){
     unlock=true;
     message(transport?'Connection interrupted. Database confirms the request is still '+row.status+'. Reconnect, then try again.':errorText,'error');
     return;
   }
   if(!check?.error&&row){
     message('Current database status: '+row.status+'. Refresh requests before taking another action.','info');return;
   }
   message('Could not verify approval status. Refresh requests after reconnecting before retrying. '+errorText,'error');
 }catch(e){message('Could not refresh the approval result. Reopen Access Control to verify.','error');}
 finally{this._centreReviewBusy=false;if(unlock)buttons.forEach(b=>b.disabled=false);}
};
P.setRegisteredCentreListing=async function(centre,id,active){
 const until=byId('dm-centre-until-'+id)?.value||null;
 if(active&&!until){this.toast('Select a listing expiry date.','error');return;}
 if(!window.confirm(active?'Publish this verified centre to customer search? No payment will be marked paid.':'Suspend this centre listing?'))return;
 const {error}=await window.supabase.rpc('dormeds_set_centre_listing',{p_centre:centre,p_active:active,p_until:until});
 if(error){this.toast(esc(error.message),'error');return;}await this.viewSuperAdminPanel(byId('app'),'access');
};
})();
