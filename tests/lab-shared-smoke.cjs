const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
class DormedsApp {toast(m){this.message=m;}}
const form={querySelector:()=>({}),email:'sample@example.org',password:'example-only'};
const nodes={},home={};
const document={getElementById:id=>id==='care-validation'?null:(nodes[id]??={scrollIntoView(){}}),querySelector:()=>home};
const location={origin:'https://example.org',pathname:'/index.html'};
let signup,reset;
const sb={auth:{signUp:async()=>signup,resetPasswordForEmail:async(email,options)=>{reset={email,...options};return {};},
 getUser:async()=>({data:{user:{id:'u'}}})},
 from:()=>({select(){return this;},eq(){return this;},maybeSingle(){return {data:{role:'service_centre',centre_id:'lab',status:'active'}};}})};
const ctx={window:{supabase:sb},location,document,console,DormedsApp,FormData:class {get(k){return form[k];}}};
for(const name of ['secure-auth','guest-customer','centre-registration','booking-flow'])vm.runInNewContext(fs.readFileSync(name+'.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();
 for(const staff of [false,true]){
  ctx.window.DORMEDS_STAFF_PORTAL=staff;
  location.pathname=staff?'/staff.html':'/index.html';
  const profile=await a._refreshAuthenticatedProfile();
  assert.equal(profile.role,staff?'service_centre':'customer');
  assert.equal(profile.centre_id,staff?'lab':null);
  for(signup of [{error:{code:'user_already_exists'}},{data:{user:{identities:[]},session:null}}]){
   a._authMode=a._centreAuthMode='register';
   if(staff)await a.submitCentreEmail(form);else await a.submitCustomerEmail(form);
   assert.match(nodes[staff?'centre-auth-message':'customer-auth-message'].textContent,/already registered/);
   assert.match(nodes.app.innerHTML,/Forgot password/);assert.match(nodes.app.innerHTML,/sample@example.org/);
   Object.assign(document.getElementById(staff?'centre-auth-email':'customer-email'),{checkValidity:()=>true,value:form.email});
   if(staff)await a.sendCentrePasswordReset();else await a.sendCustomerPasswordReset();
   assert.equal(reset.email,form.email);assert.equal(reset.redirectTo,location.origin+location.pathname+(staff?'#/centre-password-reset':'#/reset-password'));
  }
 }
 ctx.window.DORMEDS_STAFF_PORTAL=false;
 for(const visit of ['home','clinic']){
  a._dmCareRows=[{id:'l',category:'lab',name:'Example lab',servicesList:[
   {id:'a',service_name:'CBC',charge:125.25,home_collection_fee:50},
   {id:'b',service_name:'TSH',charge:250,home_collection_fee:75},
   {id:'c',service_name:'Unavailable',charge:null}]}];
  a._dmCareKind='lab';a._dmCareLabVisit=visit;a.chooseCareCentre('lab','l');
  assert.match(a.cCareStage('lab','therapy'),/checkbox/);
  a.toggleLabTest(0,true);a.toggleLabTest(1,true);a.toggleLabTest(2,true);
  a.toggleLabTest(1,false);assert.equal(a._bookingChoice.tests.length,1);
  a.toggleLabTest(1,true);a.continueLabTests();
  assert.match(a.cCareStage('lab','details'),/CBC, TSH/);
  const d='2099-01-01',price=visit==='home'?450.25:375.25;
  for(const [k,v] of Object.entries({date:d,name:'Test',phone:visit==='home'?'+91 90000 00000':'9000000000',address:'Test street',pin:'380001'}))document.getElementById('care-'+k).value=v;
  a._bookingSlotDate=d;a._bookingSlot={slot_start:'10:00',slot_end:'10:30'};
  a.reviewCareBooking();assert.equal(a._bookingDraft.charge,price);
  assert.equal(a._bookingDraft.payload.p_patient_phone,'+919000000000');
  assert.match(nodes['care-review'].innerHTML,/CBC.*TSH/);
  let calls=0;sb.rpc=async(name,p)=>{calls++;assert.equal(name,'confirm_lab_tests');assert.deepEqual([...p.p_service_ids],['a','b']);assert.equal(p.p_expected_charge,price);return {data:{booking_code:'LAB-1',total_charge:price}};};
  home.innerHTML='';await a.submitReviewedBooking();assert.equal(calls,1);assert.match(home.innerHTML,/LAB-1/);
 }
 console.log('Shared login, duplicate registration, recovery and multi-test checkout passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
