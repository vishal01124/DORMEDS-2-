/* Centre onboarding: self-request and Super Admin invitations, backed by owner-only RPCs. */
(()=>{
'use strict';
const P=DormedsApp.prototype;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byId=id=>document.getElementById(id);
const field=(label,name,type='text',opts='')=>'<label style="display:block;margin:10px 0">'+label+'<input class="inp" style="width:100%" name="'+name+'" type="'+type+'" '+opts+'></label>';
const details=()=>field('Centre name *','name','text','required maxlength="160"')+'<label>Centre category<select class="inp" name="category" required><option value="physio">Physiotherapy</option><option value="lab">Diagnostic laboratory</option></select></label>'+field('Responsible owner name *','owner_name','text','required maxlength="120"')+field('Public centre phone *','phone','tel','required maxlength="24" inputmode="tel" placeholder="10-digit mobile or +91..."')+field('Complete public address *','address','text','required maxlength="500"')+field('Latitude','latitude','number','min="-90" max="90" step="any"')+field('Longitude','longitude','number','min="-180" max="180" step="any"')+field('Registration / licence reference (if applicable)','registration_reference','text','maxlength="250"')+'<label>Services offered<textarea class="inp" name="services" maxlength="2000"></textarea></label>';
const getDetails=f=>{const d=Object.fromEntries(['name','category','owner_name','phone','address','latitude','longitude','services','registration_reference'].map(k=>[k,String(f.get(k)||'').trim()]));d.phone=d.phone.replace(/[\s()-]/g,'');return d;};
const show=(el,msg)=>{if(el)el.textContent=msg;};
const centreUrl=()=>location.origin+location.pathname;
P.viewCentreEmailLogin=function(app){
 const register=this._centreAuthMode==='register';
 app.innerHTML='<div class="login"><div class="login-card anim-up"><div class="login-icon">🔐</div><h2>'+(register?'Create centre account':'Centre Admin sign in')+'</h2><p class="login-sub">Existing customer? Use the same email and password to apply for centre access.</p><form onsubmit="event.preventDefault();A.submitCentreEmail(this)">'+(register?field('Owner full name *','full_name','text','required maxlength="120" autocomplete="name"'):'')+'<label>Email address<input class="inp" type="email" id="centre-auth-email" name="email" autocomplete="email" required maxlength="254" value="'+esc(this._centreEmailHint||'')+'"></label><label>Password<input class="inp" type="password" name="password" autocomplete="'+(register?'new-password':'current-password')+'" required '+(register?'minlength="8"':'')+'></label><div id="centre-auth-message" role="status" style="margin:12px 0"></div><button class="btn btn-p btn-block" type="submit">'+(register?'Create account':'Sign in')+'</button></form><button class="btn btn-g btn-block" onclick="A.toggleCentreAuthMode()">'+(register?'Already registered? Sign in':'New centre? Create account')+'</button>'+(!register?'<button class="btn btn-g btn-block" onclick="A.sendCentrePasswordReset()">Forgot password / Set password for existing email</button><button class="btn btn-g btn-block" onclick="A.resendCentreVerification()">Resend verification email</button>':'')+'<p>New accounts submit a registration request or claim an invitation. Only Super Admin can grant centre access.</p><button class="btn btn-g btn-block" onclick="location.hash=\'#/portals\'">Back to staff portal</button></div></div>';
};
P.toggleCentreAuthMode=function(){this._centreAuthMode=this._centreAuthMode==='register'?'login':'register';this.viewCentreEmailLogin(byId('app'));};
P.submitCentreEmail=async function(form){
 if(this._authBusy)return;this._authBusy=true;
 const btn=form.querySelector('button[type=submit]'),msg=byId('centre-auth-message'),f=new FormData(form);
 btn.disabled=true;
 try{
  const email=String(f.get('email')||'').trim(),password=String(f.get('password')||''),sb=window.supabase;
  this._centreEmailHint=email;
  if(this._centreAuthMode==='register'){
   try{window.sessionStorage?.setItem('dm_centre_registration_intent','1');}catch{}
  }
  const {data,error}=this._centreAuthMode==='register'
   ?await sb.auth.signUp({email,password,options:{data:{full_name:String(f.get('full_name')||'').trim(),dormeds_onboarding:'centre'},emailRedirectTo:centreUrl()+'#/centre-register'}})
   :await sb.auth.signInWithPassword({email,password});
  if(this._centreAuthMode==='register' && this.duplicateSignup(data,error)){
   try{window.sessionStorage?.removeItem('dm_centre_registration_intent');}catch{}
   this._centreAuthMode='login';
   this.viewCentreEmailLogin(byId('app'));
   show(byId('centre-auth-message'),'Email already registered. Sign in to apply or open your centre, or choose Forgot password below.');
   return;
  }
  if(error)throw error;
  if(!data.session){this._centreAuthMode='login';this.viewCentreEmailLogin(byId('app'));show(byId('centre-auth-message'),'Check your email for the verification link. Open it in this browser, then sign in here with your chosen password. Do not register again.');return;}
  const profile=await this._refreshAuthenticatedProfile();
  if(!profile){show(msg,this._staffAccessIssue||'Account session is ready but the profile could not load. Press Sign in again to retry.');return;}
  if(!['customer','service_centre'].includes(profile.role)){this.viewStaffStatus('Centre Admin access unavailable','This account has another staff role. Sign out and use the email approved for this centre.',true);return;}
  try{window.sessionStorage?.removeItem('dm_centre_registration_intent');}catch{}
  this._centreAuthMode='login';
  const target=profile.role==='service_centre'?'#/service-centre/bookings':'#/centre-register';
  if(location.hash===target)await this.route();else location.hash=target;
 }catch(e){show(msg,e.message||'Unable to sign in. Try resetting your password.');}
 finally{this._authBusy=false;btn.disabled=false;}
};
P.resendCentreVerification=async function(){
 const input=byId('centre-auth-email'),email=input?.value.trim(),msg=byId('centre-auth-message');
 if(!email||!input.checkValidity()){show(msg,'Enter your registered email first.');return;}
 if(this._authBusy)return;this._authBusy=true;
 try{
  const {error}=await window.supabase.auth.resend({type:'signup',email,options:{emailRedirectTo:centreUrl()+'#/centre-register'}});
  show(msg,error?error.message:'If verification is still needed, check your email. If already verified, sign in with your password.');
 }catch(e){show(msg,'Unable to resend verification email. Try again later.');}finally{this._authBusy=false;}
};
P.sendCentrePasswordReset=async function(){
 const input=byId('centre-auth-email'),email=input?.value.trim(),msg=byId('centre-auth-message');
 if(!email||!input.checkValidity()){show(msg,'Enter your registered email first.');return;}
 if(this._authBusy)return;this._authBusy=true;
 try{
  const {error}=await window.supabase.auth.resetPasswordForEmail(email,{redirectTo:centreUrl()+'#/centre-password-reset'});
  show(msg,error?error.message:'If an account exists, check your email for the password link. Open it in this same browser.');
 }catch(e){show(msg,'Unable to send password email. Try again later.');}finally{this._authBusy=false;}
};
P.viewCentrePasswordReset=function(app){
 app.innerHTML='<div class="login"><div class="login-card"><h2>Set Centre Admin password</h2><form onsubmit="event.preventDefault();A.updateCentrePassword(this)"><label>New password<input class="inp" name="password" type="password" required minlength="8" autocomplete="new-password"></label><label>Confirm password<input class="inp" name="confirm_password" type="password" required minlength="8" autocomplete="new-password"></label><div id="centre-reset-message" role="status"></div><button class="btn btn-p btn-block" type="submit">Save password</button></form><button class="btn btn-g btn-block" onclick="location.hash=\'#/portals\'">Back</button></div></div>';
};
P.updateCentrePassword=async function(form){
 if(this._authBusy)return;this._authBusy=true;
 const msg=byId('centre-reset-message'),btn=form.querySelector('button[type=submit]'),f=new FormData(form);btn.disabled=true;
 try{
  const password=String(f.get('password')||'');
  if(password.length<8||password!==String(f.get('confirm_password')||'')){show(msg,'Passwords must match and contain at least 8 characters.');return;}
  const profile=await this._refreshAuthenticatedProfile();
  if(!profile||!['customer','service_centre'].includes(profile.role)){show(msg,'Open a valid centre password reset link.');return;}
  const {error}=await window.supabase.auth.updateUser({password});
  if(error)throw error;
  this.toast('Password saved. Use your email and new password to sign in.','success');
  await window.supabase.auth.signOut();
  this._centreAuthMode='login';
  location.hash='#/login/service-centre';
 }catch(e){show(msg,e.message||'Could not save password. Request a fresh password reset link.');}
 finally{this._authBusy=false;btn.disabled=false;}
};
const oldLanding=P.viewStaffLanding;
P.viewStaffLanding=function(app,profile){
 oldLanding.apply(this,arguments);
 const host=app.querySelector('.land-content');
 if(host&&(!profile||profile.role==='customer'))host.insertAdjacentHTML('beforeend','<div class="card" style="padding:16px;margin-top:16px"><h3>Register a physiotherapy centre or diagnostic lab</h3><p>Sign in with email and password, submit centre details or claim a Super Admin invitation.</p><button class="btn btn-p btn-block" onclick="location.hash=\'#/centre-register\'">Register / Check my request</button></div>');
};
const activeRequest=r=>['pending','approved','invited'].includes(r.status);
const centreRows=async uid=>window.supabase.from('centre_registration_requests').select('id,name,category,status,centre_id,created_at').eq('applicant_user_id',uid).order('created_at',{ascending:false});
const requestStatus=(rows)=>rows.map(r=>'<div class="card" style="padding:12px;margin:10px 0"><strong>'+esc(r.name)+'</strong><p>Status: '+esc(r.status==='pending'?'Pending Super Admin approval':r.status)+'</p><p>Request reference: '+esc(r.id)+'</p>'+(r.centre_id?'<p>Centre ID: '+esc(r.centre_id)+'</p>':'')+'</div>').join('');
const applyForm=()=>'<form onsubmit="event.preventDefault();A.submitCentreRegistration(this)" oninvalid="A.showCentreFieldError(event)" novalidate>'+details()+'<p id="dm-centre-form-message" role="status" style="margin:12px 0"></p><button class="btn btn-p btn-block" type="submit">Submit registration request</button></form>';
P.showCentreFieldError=function(event){show(byId('dm-centre-form-message'),event.target.validationMessage||'Complete all required fields.');};
P.viewCentreRegistration=async function(app,profile){
 if(!profile){try{window.sessionStorage?.setItem('dm_centre_registration_intent','1');}catch{}this._centreAuthMode='login';this.viewLogin(app,'service-centre');show(byId('centre-auth-message'),'Sign in after verifying your email. If the confirmation link has expired, resend it below.');return;}
 if(profile.role==='service_centre'){location.hash='#/service-centre/bookings';return;}
 if(profile.role!=='customer'){this.viewStaffStatus('Dedicated centre account required','Use a separate email account to register a centre.',true);return;}
 app.innerHTML='<div class="login" style="align-items:flex-start;padding:20px"><div class="login-card" style="max-width:680px;width:100%"><h2>Centre registration</h2><p>Submit your centre details for Super Admin review. You will receive a request reference once saved.</p><div id="dm-centre-request-status" role="status">Checking your existing requests…</div><button class="btn btn-g btn-block" onclick="A.route()">Refresh approval status / Open dashboard</button><button class="btn btn-g btn-block" onclick="A.claimCentreInvitation()">Check / claim my email invitation</button><div id="dm-centre-apply-form"></div><button class="btn btn-g btn-block" onclick="location.hash=\'#/centre-password-reset\'">Set / change password</button><button class="btn btn-g btn-block" onclick="A.staffPortalSignOut()">Sign out</button><button class="btn btn-g btn-block" onclick="location.hash=\'#/portals\'">Back to staff portal</button></div></div>';
 const root=byId('dm-centre-request-status'),formRoot=byId('dm-centre-apply-form');
 try{
  const {data,error}=await centreRows(profile.user_id);
  if(root!==byId('dm-centre-request-status')||this.user?.id!==profile.user_id)return;
  if(error){show(root,'Could not load your registration: '+(error.message||'Please retry.'));return;}
  const rows=data||[];
  root.innerHTML=requestStatus(rows)||'<p>No registration request yet.</p>';
  if(rows.some(activeRequest))return;
  // Invitations have no applicant_user_id until claimed; check before attempting a new request.
  if(this._centreClaimBusy){show(root,'Checking invitation. Please refresh approval status shortly.');return;}
  this._centreClaimBusy=true;
  let claim;
  try{claim=await window.supabase.rpc('dormeds_claim_centre_invite');}catch(error){claim={error};}
  finally{this._centreClaimBusy=false;}
  if(root!==byId('dm-centre-request-status')||this.user?.id!==profile.user_id)return;
  if(claim.error){show(root,'Could not check existing invitation: '+(claim.error.message||'Please retry.')+' You may retry the check using Refresh.');return;}
  if(claim.data){show(root,'Approved invitation linked. Opening centre dashboard…');location.hash='#/service-centre/bookings';return;}
  formRoot.innerHTML=applyForm();
 }catch(e){show(root,'Could not check requests. Refresh and retry.');}
};
P.submitCentreRegistration=async function(form){
 if(this._centreApplyBusy)return;
 const btn=form.querySelector('button[type=submit]'),msg=byId('dm-centre-form-message'),root=byId('dm-centre-request-status'),formRoot=byId('dm-centre-apply-form');
 const details=getDetails(new FormData(form));
 if(!form.checkValidity()){form.reportValidity();show(msg,'Complete all required fields with valid values.');return;}
 if(!/^[+]?[0-9]{10,15}$/.test(details.phone)){show(msg,'Enter a valid phone number (10–15 digits, optional + prefix).');return;}
 const uid=this.user?.id;if(!uid){show(msg,'Please sign in again before submitting.');return;}
 this._centreApplyBusy=true;btn.disabled=true;btn.textContent='Submitting…';show(msg,'Saving your registration. Please wait.');
 try{
  let response;
  try{response=await window.supabase.rpc('dormeds_centre_apply',{p_details:details});}catch(error){response={error};}
  if(this.user?.id!==uid||formRoot!==byId('dm-centre-apply-form'))return;
  if(!response.error&&response.data){
   root.innerHTML='<div class="card" style="padding:16px"><h3>Registration submitted successfully</h3><p>Request reference: '+esc(response.data)+'</p><p>Status: Pending Super Admin approval. No further submission is needed.</p></div>';
   formRoot.innerHTML='';this.toast('Registration saved. Awaiting Super Admin approval.','success');return;
  }
  // A connection error can arrive after the insert committed. Check saved state before allowing another write.
  let check;
  for(const wait of [0,600,1400]){
   if(wait)await new Promise(resolve=>setTimeout(resolve,wait));
   if(this.user?.id!==uid||formRoot!==byId('dm-centre-apply-form'))return;
   try{check=await centreRows(uid);}catch(error){check={error};}
   if(!check?.error&&(check.data||[]).some(activeRequest))break;
   if(!check?.error&&!/failed to fetch|network|timeout|abort/i.test(String(response.error?.message||'')))break;
  }
  if(this.user?.id!==uid||formRoot!==byId('dm-centre-apply-form'))return;
  const existing=(check?.data||[]).find(activeRequest);
  if(!check?.error&&existing){root.innerHTML=requestStatus([existing]);formRoot.innerHTML='';this.toast('Existing request verified. No duplicate submission needed.','success');return;}
  const err=String(response.error?.message||'No request reference returned');
  show(msg,check?.error?'Could not verify whether the request was saved. Check approval status before retrying. Your form is still here.':/duplicate key|centre_request_one_active_email/i.test(err)?'This email already has a request or invitation. Use Check / claim my email invitation or contact Super Admin.':err+' — your form has been retained. You can correct the details and retry.');
 }catch(e){show(msg,'Could not save or verify the request. Refresh approval status before retrying.');}
 finally{this._centreApplyBusy=false;btn.disabled=false;btn.textContent='Submit registration request';}
};
P.claimCentreInvitation=async function(){
 if(this._centreClaimBusy||this._centreApplyBusy)return;
 const root=byId('dm-centre-request-status');this._centreClaimBusy=true;
 try{const {data,error}=await window.supabase.rpc('dormeds_claim_centre_invite');if(error)throw error;if(!data){show(root,'No approved invitation for this email. Submit a request or contact Super Admin.');return;}
 show(root,'Invitation claimed. Opening centre dashboard…');location.hash='#/service-centre/bookings';}
 catch(e){show(root,e.message||'Cannot claim invitation.');}
 finally{this._centreClaimBusy=false;}
};
const isAccess=()=>location.hash==='#/super-admin/access';
const pendingStatus=r=>r&&['pending','invited'].includes(r.status);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
P._centreReviewWait=function(ms){return delay(ms);};
P._centreReviewRead=async function(id){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),8000);
 try{
   const query=window.supabase.from('centre_registration_requests').select('status,centre_id').eq('id',id);
   return await query.abortSignal(controller.signal).maybeSingle();
 }catch(error){return {error};}finally{clearTimeout(timer);}
};
P._centreReviewRender=function(id,msg,locked){
 show(byId('dm-review-status-'+id),msg);
 const card=byId('dm-review-card-'+id);
 card?.querySelectorAll('[data-review-action]').forEach(b=>b.disabled=locked);
 const check=byId('dm-review-check-'+id);
 if(check){check.hidden=!this._centreReviewPending?.has(id);check.disabled=Boolean(this._centreReviewBusy);}
};
P._centreReviewInstallReconnect=function(){
 if(this._centreReviewReconnectInstalled)return;
 this._centreReviewReconnectInstalled=true;
 window.addEventListener('online',()=>{
   if(!isAccess()||this._centreReviewBusy)return;
   const id=this._centreReviewPending?.keys().next().value;
   if(id)this.checkCentreReviewStatus(id);
   else if(byId('dm-centre-queue-error'))this.route();
 });
};
const oldAccess=P.saAccessManagement;
P.saAccessManagement=async function(){
 this._centreReviewInstallReconnect();
 const old=await oldAccess.apply(this,arguments);
 let response;
 try{response=await window.supabase.from('centre_registration_requests').select('*').order('created_at',{ascending:false});}
 catch(error){response={error};}
 const {data:rows,error}=response;
 if(error)return '<div class="sa-card" id="dm-centre-queue-error"><h3>Centre registration requests</h3><p>Unable to load requests: '+esc(error.message||'Connection failed')+'</p><button class="btn btn-g" onclick="A.route()">Retry loading</button></div>'+old;
 const {data:centres,error:ce}=await window.supabase.from('service_centres').select('id,name,category,auth_user_id,subscription_status,subscription_end').order('name');
 const list=centres||[],options=list.filter(c=>!c.auth_user_id&&!(rows||[]).some(r=>r.centre_id===c.id&&['invited','approved'].includes(r.status))).map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+' — '+esc(c.category)+'</option>').join('');
 const queue='<div class="sa-card" style="margin-bottom:16px"><h2>Centre registration requests ('+(rows||[]).filter(r=>r.status==='pending').length+' pending)</h2><button class="btn btn-g btn-sm" onclick="A.route()">Refresh requests</button><p>Request status is loaded from the database. If a connection is interrupted, the panel checks the saved decision automatically.</p>'+((rows||[]).map(r=>{
 const c=list.find(x=>x.id===r.centre_id);
 if(!pendingStatus(r))this._centreReviewPending?.delete(r.id);
 const unresolved=this._centreReviewPending?.has(r.id);
 const lock=unresolved?' disabled':'';
 const statusText=unresolved?'Previous decision not yet verified. Check status before submitting another decision.':'';

 return '<article class="card" id="dm-review-card-'+esc(r.id)+'" style="padding:12px;margin:12px 0"><h3>'+esc(r.name)+' — '+esc(r.category)+'</h3><p>'+esc(r.email)+' · '+esc(r.owner_name)+' · '+esc(r.phone)+'</p><p>'+esc(r.address)+'</p><p>Licence / registration: '+esc(r.registration_reference||'Not supplied')+' · Status: '+esc(r.status)+'</p><p>Services: '+esc(r.services||'Not supplied')+'</p>'+(r.centre_id?'<p>Assigned UUID: '+esc(r.centre_id)+'</p>':'')+(r.reviewed_at?'<p>Reviewed: '+esc(new Date(r.reviewed_at).toLocaleString())+'</p>':'')+(r.status==='pending'?'<button class="btn btn-p btn-sm" data-review-action'+lock+' onclick="A.reviewCentreRequest(\''+esc(r.id)+'\',true)">Approve & generate centre ID</button> ':'')+(['pending','invited'].includes(r.status)?'<button class="btn btn-g btn-sm" data-review-action'+lock+' onclick="A.reviewCentreRequest(\''+esc(r.id)+'\',false)">Reject / revoke invitation</button>':'')+(r.status==='approved'&&c?'<p>Public listing: '+esc(c.subscription_status)+' · '+esc(c.subscription_end)+'</p><label>Listing expiry <input type="date" class="inp" id="dm-centre-until-'+esc(r.id)+'"></label><button class="btn btn-p btn-sm" onclick="A.setRegisteredCentreListing(\''+esc(c.id)+'\',\''+esc(r.id)+'\',true)">Activate listing</button> <button class="btn btn-g btn-sm" onclick="A.setRegisteredCentreListing(\''+esc(c.id)+'\',\''+esc(r.id)+'\',false)">Suspend listing</button>':'')+'<p id="dm-review-status-'+esc(r.id)+'" role="status" style="margin-top:8px">'+esc(statusText)+'</p><button id="dm-review-check-'+esc(r.id)+'" class="btn btn-g btn-sm" '+(unresolved?'':'hidden')+' onclick="A.checkCentreReviewStatus(\''+esc(r.id)+'\')">Check saved decision</button></article>';
 }).join('')||'<p>No registration requests yet.</p>')+'</div>';
 const invite='<div class="sa-card" style="margin-bottom:16px"><h2>Manually register / invite centre by email</h2><p>Invite a verified centre owner. They claim access only after signing in with the same verified email. A new centre ID is generated automatically.</p><form onsubmit="event.preventDefault();A.createCentreInvitation(this)">'+field('Email *','email','email','required maxlength="254"')+'<label>Assign existing centre or create new<select class="inp" name="existing" onchange="A.toggleCentreInviteFields(this.form)"><option value="">Create new centre (automatic UUID)</option>'+options+'</select></label><fieldset id="dm-centre-invite-new" style="border:0;padding:0">'+details()+'</fieldset><p id="dm-centre-invite-message" role="status"></p><button class="btn btn-p" type="submit">Create approved invitation</button></form>'+(ce?'<p>Existing centre list could not load.</p>':'')+'</div>';
 return queue+invite+old;
};
P.toggleCentreInviteFields=function(form){const f=form.querySelector('#dm-centre-invite-new');f.disabled=Boolean(form.elements.existing.value);f.hidden=f.disabled;};
P.createCentreInvitation=async function(form){
 const btn=form.querySelector('button[type=submit]'),msg=byId('dm-centre-invite-message'),f=new FormData(form);
 if(!window.confirm('Verify this centre and email before creating an invitation. Proceed?'))return;
 btn.disabled=true;
 try{const {error}=await window.supabase.rpc('dormeds_centre_apply',{p_details:getDetails(f),p_email:String(f.get('email')||'').trim(),p_existing_centre:f.get('existing')||null});if(error)throw error;await this.viewSuperAdminPanel(byId('app'),'access');}
 catch(e){show(msg,e.message||'Invitation failed.');}finally{btn.disabled=false;}
};
// Reconcile only with read-only queries: never automatically repeat an approval or rejection.
P._reconcileCentreReview=async function(id){
 let last;
 for(const ms of [0,750,1500,3000]){
   if(ms)await this._centreReviewWait(ms);
   if(!isAccess())return {kind:'unknown'};
   const result=await this._centreReviewRead(id);
   last=result?.error?null:result?.data;
   if(last&&!pendingStatus(last)){
     if(last.status==='approved'&&!last.centre_id)continue;
     return {kind:'final',row:last};
   }
 }
 return pendingStatus(last)?{kind:'pending',row:last}:{kind:'unknown'};
};
P.checkCentreReviewStatus=async function(id){
 if(!isAccess()||this._centreReviewBusy)return;
 const operation=this._centreReviewPending?.get(id);
 if(!operation){await this.route();return;}
 this._centreReviewBusy=true;
 this._centreReviewRender(id,'Checking saved decision automatically…',true);
 let refresh=false;
 try{
   const result=await this._reconcileCentreReview(id);
   if(result.kind==='final'){
     this._centreReviewPending.delete(id);
     const expected=operation.approve?'approved':'rejected';
     const msg='Database verified: request '+result.row.status+(result.row.centre_id?' · Centre ID: '+result.row.centre_id:'')+'.';
     this._centreReviewRender(id,msg,true);
     if(isAccess())this.toast(esc(msg),result.row.status===expected?'success':'info');
     refresh=true;
   }else if(result.kind==='pending'){
     this._centreReviewPending.delete(id);
     const msg='Database still shows '+result.row.status+'. You can review again if needed.'+(operation.error?' '+operation.error:'');
     this._centreReviewRender(id,msg,false);
   }else{
     this._centreReviewRender(id,'Decision not yet verified. Reconnect or select Check saved decision. No automatic duplicate submission.',true);
   }
 }finally{
   this._centreReviewBusy=false;
   const check=byId('dm-review-check-'+id);if(check)check.disabled=false;
 }
 if(refresh&&isAccess()){
   try{await this.route();}catch{this._centreReviewRender(id,'Decision saved. Select Refresh requests to reload the list.',true);}
 }
};
P.reviewCentreRequest=async function(id,approve){
 if(this._centreReviewBusy)return;
 if(!isAccess()){this.toast('Open Access Control again before reviewing a request.','error');return;}
 this._centreReviewPending??=new Map();
 if(this._centreReviewPending.has(id)){await this.checkCentreReviewStatus(id);return;}
 if(!window.confirm(approve?'Confirm centre identity, registration and details before approving?':'Reject this application or revoke this invitation?'))return;
 const operation={approve,error:''};
 this._centreReviewPending.set(id,operation);
 this._centreReviewBusy=true;
 this._centreReviewRender(id,'Saving your decision…',true);
 let result;
 try{result=await window.supabase.rpc('dormeds_review_centre_request',{p_request:id,p_approve:approve});}
 catch(error){result={error};}
 finally{this._centreReviewBusy=false;}
 if(!result?.error&&(!approve||result.data)){
   this._centreReviewPending.delete(id);
   const msg=approve?'Approved. Centre ID generated successfully.':'Request rejected.';
   this._centreReviewRender(id,msg,true);
   if(isAccess()){
     this.toast(msg,'success');
     try{await this.route();}catch{this._centreReviewRender(id,'Decision saved. Select Refresh requests to reload the list.',true);}
   }
   return;
 }
 const detail=String(result?.error?.message||'');
 operation.error=/failed to fetch|network|load failed|timeout|abort/i.test(detail)?'':detail;
 await this.checkCentreReviewStatus(id);
};
P.setRegisteredCentreListing=async function(centre,id,active){
 const until=byId('dm-centre-until-'+id)?.value||null;
 if(active&&!until){this.toast('Select a listing expiry date.','error');return;}
 if(!window.confirm(active?'Publish this verified centre to customer search? No payment will be marked paid.':'Suspend this centre listing?'))return;
 const {error}=await window.supabase.rpc('dormeds_set_centre_listing',{p_centre:centre,p_active:active,p_until:until});
 if(error){this.toast(esc(error.message),'error');return;}await this.viewSuperAdminPanel(byId('app'),'access');
};
})();
