const vm=require('node:vm');const fs=require('node:fs');const assert=require('node:assert/strict');
const context=vm.createContext({console,DormedsApp:function(){},document:{getElementById:()=>null,createElement:()=>({}),head:{appendChild(){}}}});
for(const file of ['secure-auth.js','physio-booking.js','care-marketplace.js','booking-flow.js','subscriptions.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:file});
const p=context.DormedsApp.prototype;
for(const name of ['submitStaffEmail','saveSecureContact','verifyOtp','cBptBook','cLabBook','cCareStage','chooseCareCentre','reviewCareBooking','submitReviewedBooking','loadCareNotifications','saCareBookings'])assert.equal(typeof p[name],'function',name);
assert.match(p.cCareStage.call({},'lab','details'),/Choose a centre/);
const app=Object.create(p);app._dmCareRows=[{id:'lab1',name:'Test lab',servicesList:[{service_name:'Blood test',charge:150,home_collection_fee:50}]}];app._dmCareKind='lab';app._dmCareLabVisit='home';context.location={hash:''};app.chooseCareCentre('lab','lab1');assert.equal(context.location.hash,'#/customer/labbook/therapy');assert.match(app.cCareStage('lab','therapy'),/₹200.00/);app.choosePublishedService(0);assert.equal(context.location.hash,'#/customer/labbook/details');assert.equal(app._bookingChoice.charge,200);
console.log('Care module smoke checks passed');

(async ()=>{
 const authApp=Object.create(p),app={};
 const nodes={'staff-email':{value:'approved@example.org',reportValidity:()=>true},'staff-message':{},app};
 context.document.getElementById=id=>nodes[id];
 const form={elements:{password:{value:'test-only'},confirm_password:{value:'test-only'}},querySelectorAll:()=>[]};
 const auth={signInWithPassword:async()=>({data:{session:{},user:{id:'staff'}}})};
 context.window={DORMEDS_STAFF_PORTAL:true,supabase:{auth}};
 const loc=context.location={origin:'https://example.org',pathname:'/staff.html'};
 let reset,updated,signedOut;
 auth.resetPasswordForEmail=async(email,opts)=>{reset=opts.redirectTo;return {};};
 auth.updateUser=async()=>{updated=true;return {};};
 auth.signOut=async()=>{signedOut=true;};
 authApp.toast=()=>{};
 for(const role of ['pharmacy','delivery','admin']){
  loc.hash='#/login/'+role;
  authApp.viewLogin(app,role);
  assert.match(app.innerHTML,/Forgot password/);assert.doesNotMatch(app.innerHTML,/Google|Create account/);
  authApp._refreshAuthenticatedProfile=async()=>({user_id:'staff',role:'customer'});
  await authApp.submitStaffEmail(form,role);
  assert.equal(loc.hash,'#/login/'+role);
  assert.match(app.innerHTML,/dm-staff-status/);
  authApp._refreshAuthenticatedProfile=async()=>({user_id:'staff',role});
  await authApp.submitStaffEmail(form,role);
  assert.equal(loc.hash,role==='admin'?'#/admin':'#/'+role+'/home');
  await authApp.submitStaffEmail(form,role,true);
  assert.equal(reset,'https://example.org/staff.html#/staff-password-reset');
  loc.hash='#/staff-password-reset';authApp.user={id:'staff'};
  await authApp.route();assert.match(app.innerHTML,/Set staff password/);
  updated=signedOut=false;
  await authApp.saveStaffPassword(form,role);
  assert.ok(updated&&signedOut);assert.equal(loc.hash,'#/login/'+role);
 }
 console.log('Staff email sign-in, role checks and password recovery passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
