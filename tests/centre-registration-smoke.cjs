const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class DormedsApp{viewStaffLanding(){} saAccessManagement(){} toast(){}}
const app={innerHTML:'',querySelector:()=>null};
const sessionStore=new Map();
const context={DormedsApp,console,location:{hash:'#/centre-register',origin:'https://example.org',pathname:'/staff.html'},document:{getElementById:id=>id==='app'?app:null},window:{DORMEDS_STAFF_PORTAL:true,sessionStorage:{setItem:(k,v)=>sessionStore.set(k,v),getItem:k=>sessionStore.get(k),removeItem:k=>sessionStore.delete(k)}},Date,FormData:class {constructor(form){this.form=form;}get(k){return this.form.values[k];}}};
vm.runInNewContext(fs.readFileSync('secure-auth.js','utf8'),context);
vm.runInNewContext(fs.readFileSync('centre-registration.js','utf8'),context);
(async()=>{
 const a=new DormedsApp();a._refreshAuthenticatedProfile=async()=>({role:'customer',user_id:'applicant'});
 a.viewCentreRegistration=async(app,p)=>{a.received=p;};
 await a.route();assert.equal(a.received.role,'customer');
 context.location.hash='#/login/service-centre';await a.route();assert.equal(context.location.hash,'#/centre-register');
 context.location.hash='#/service-centre/bookings';await a.route();assert.equal(context.location.hash,'#/centre-register');
 a._refreshAuthenticatedProfile=async()=>null;
 context.location.hash='#/login/service-centre';await a.route();assert.match(app.innerHTML,/Centre Admin sign in/);assert.doesNotMatch(app.innerHTML,/Continue with Google/);
 let oauth=0,used,signup,reset,changed;
 const msg={textContent:''},btn={disabled:false},emailInput={value:'centre@example.org',checkValidity:()=>true};
 context.document.getElementById=id=>id==='app'?app:id==='centre-auth-email'?emailInput:msg;
 context.window.supabase={auth:{
  signInWithOAuth:async()=>{oauth++;return {error:null};},
  signInWithPassword:async v=>{used=v;return {data:{session:{}},error:null};},
  signUp:async v=>{signup=v;return {data:{session:null},error:null};},
  resetPasswordForEmail:async (email,opts)=>{reset={email,opts};return {error:null};},
  updateUser:async v=>{changed=v;return {error:null};},signOut:async()=>({error:null})
 }};
 await a.signInGoogle();assert.equal(oauth,0);
 const form={values:{email:'centre@example.org',password:'Test-password123',full_name:'Centre owner'},querySelector:()=>btn};
 a.toggleCentreAuthMode();assert.match(app.innerHTML,/Create centre account/);await a.submitCentreEmail(form);
 assert.equal(signup.options.emailRedirectTo,'https://example.org/staff.html#/centre-register');assert.match(msg.textContent,/verification link/);
 a._centreAuthMode='login';a._refreshAuthenticatedProfile=async()=>({role:'customer',user_id:'applicant'});
 await a.submitCentreEmail(form);assert.equal(used.email,'centre@example.org');assert.equal(context.location.hash,'#/centre-register');
 a._refreshAuthenticatedProfile=async()=>({role:'service_centre',user_id:'applicant'});
 context.location.hash='#/login/service-centre';await a.submitCentreEmail(form);assert.equal(context.location.hash,'#/service-centre/bookings');
 await a.sendCentrePasswordReset();assert.equal(reset.opts.redirectTo,'https://example.org/staff.html#/centre-password-reset');
 context.location.hash='#/centre-password-reset';await a.route();assert.match(app.innerHTML,/Set Centre Admin password/);
 form.values.confirm_password=form.values.password;await a.updateCentrePassword(form);assert.equal(changed.password,form.values.password);assert.equal(context.location.hash,'#/login/service-centre');
 context.location.hash='#/login/pharmacy';a._refreshAuthenticatedProfile=async()=>null;await a.route();assert.match(app.innerHTML,/Continue with Google/);await a.signInGoogle();assert.equal(oauth,1);
 a._refreshAuthenticatedProfile=async()=>({role:'service_centre',user_id:'applicant'});
 context.location.hash='#/';await a.route();assert.equal(context.location.hash,'#/service-centre/bookings');
 const realView=DormedsApp.prototype.viewCentreRegistration;
 const elements={'app':app,'dm-centre-request-status':{innerHTML:'',textContent:''},'dm-centre-apply-form':{innerHTML:''},'dm-centre-form-message':{textContent:''}};
 context.document.getElementById=id=>elements[id]||null;
 a.user={id:'applicant'};context.location.hash='#/centre-register';let saved=[],writes=0,claim=null,applicationResponse={data:'request-123',error:null};
 const rowsQuery={select(){return this},eq(){return this},order:async()=>({data:saved,error:null})};
 context.window.supabase={from:()=>rowsQuery,rpc:async(name,args)=>{
  if(name==='dormeds_claim_centre_invite')return {data:claim,error:null};
  if(name==='dormeds_centre_apply'){writes++;assert.equal(args.p_details.phone,'+919999999999');return applicationResponse;}
  throw Error(name);
 }};
 await realView.call(a,app,{role:'customer',user_id:'applicant'});
 assert.match(elements['dm-centre-apply-form'].innerHTML,/Submit registration request/);
 const registration={values:{name:'Centre',category:'physio',phone:'+91 9999999999',owner_name:'Owner',address:'Address'},querySelector:()=>btn,checkValidity:()=>true,reportValidity(){}};
 await a.submitCentreRegistration(registration);
 assert.equal(writes,1);assert.match(elements['dm-centre-request-status'].innerHTML,/Registration submitted successfully/);assert.match(elements['dm-centre-request-status'].innerHTML,/request-123/);
 applicationResponse={error:{message:'Failed to fetch'}};
 saved=[{id:'request-123',status:'pending',name:'Centre'}];
 await a.submitCentreRegistration(registration);assert.equal(writes,2);assert.match(elements['dm-centre-request-status'].innerHTML,/Pending Super Admin approval/);
 saved=[];claim='centre-id';await realView.call(a,app,{role:'customer',user_id:'applicant'});assert.equal(context.location.hash,'#/service-centre/bookings');
 context.location.hash='#/centre-register';claim=null;applicationResponse={error:{message:'Address required'}};
 await realView.call(a,app,{role:'customer',user_id:'applicant'});await a.submitCentreRegistration(registration);assert.match(elements['dm-centre-form-message'].textContent,/Address required/);assert.match(elements['dm-centre-apply-form'].innerHTML,/Submit registration request/);
 vm.runInNewContext(fs.readFileSync('superadmin.js','utf8'),context);
 const values={'provision-email':'staff@example.org','provision-role':'service_centre','provision-centre-value':'00000000-1111-2222-3333-444444444444'};
 context.document.getElementById=id=>id==='app'?app:{value:values[id]||''};
 context.window.confirm=()=>true;
 let call,request=null,lastToast='';
 const builder={select(){return this},eq(){return this},in(){return this},maybeSingle:async()=>({data:request,error:null})};
 context.window.supabase={from:()=>builder,rpc:async(name,args)=>{call={name,args};return {data:'user1',error:null};}};
 a.toast=msg=>lastToast=msg;a.viewSuperAdminPanel=async()=>{};
 await a.saProvisionAccount();assert.equal(call.name,'dormeds_approve_email_centre');assert.equal(call.args.p_centre_id,values['provision-centre-value']);
 call=null;request={status:'pending'};await a.saProvisionAccount();assert.equal(call,null);assert.match(lastToast,/registration request/);
 request=null;context.window.supabase.rpc=async()=>({data:null,error:{message:'Ask the centre owner to register and verify their email first'}});
 await a.saProvisionAccount();assert.match(lastToast,/register and verify their email first/);

 const sql=fs.readFileSync('supabase/migrations/202612200008_centre_registration_requests.sql','utf8');
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(sql,/applicant_user_id=auth.uid\(\) OR public.dormeds_is_owner\(\)/);
 assert.match(sql,/DEFAULT gen_random_uuid\(\)/);
 assert.match(sql,/p_existing_centre IS NOT NULL THEN RAISE EXCEPTION 'Only Super Admin/);
 assert.match(sql,/dormeds_approve_google_staff\(r.email,'service_centre',NULL,cid\)/);
 assert.match(sql,/email=e AND status='invited' FOR UPDATE/);
 assert.match(sql,/auth_user_id IS NULL/);
 assert.match(sql,/'suspended','pending'/);
 assert.doesNotMatch(sql,/GRANT\s+.*(?:INSERT|UPDATE|DELETE)\s+ON/i);
 const emailSql=fs.readFileSync('supabase/migrations/202612200010_centre_email_password.sql','utf8');
 assert.match(emailSql,/u.email_confirmed_at IS NOT NULL/);assert.doesNotMatch(emailSql,/i.provider='google'/);
 assert.match(emailSql,/REVOKE ALL ON FUNCTION public.dormeds_assign_verified_centre_email\(uuid,text,uuid\) FROM PUBLIC,anon,authenticated/);
 assert.match(emailSql,/IF NOT public.dormeds_is_owner\(\) THEN RAISE EXCEPTION 'Super Admin required'/);
 assert.match(emailSql,/approved centre reads own assignment/);
 console.log('Centre request routing and database authority contract checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
