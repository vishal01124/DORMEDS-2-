const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const values={},queries=[],calls=[],sections=[];
const host={isConnected:true,appendChild(el){sections.push(el.innerHTML);},querySelector(sel){return sel==='#dm-profile-host'?this:null;}};
const charge={insertAdjacentHTML(position,html){sections.push(html);}};
const root={innerHTML:'',scrollIntoView(){}};
const app={innerHTML:'',querySelector(s){return s==='.main-body.page'?host:s==='#centre-service-charge'&&this.innerHTML.includes('centre-service-charge')?charge:null;}};
const doc={getElementById:id=>id==='app'?app:id==='care-review'?root:values[id]?{value:values[id]}:null,createElement:()=>({innerHTML:''}),head:{appendChild(){}}};
class DormedsApp {toast(message){this.message=message;}}
let category='physio';
const profile={role:'service_centre',user_id:'staff',centre_id:'centre'};
const booking={id:'booking',booking_code:'PHY-001',patient_name:'Patient',patient_phone:'9999999999',status:'pending_confirmation',appointment_date:'2099-01-01',slot_start:'08:00',slot_end:'08:30'};
const data=table=>({data:table==='service_centres'?{id:'centre',name:'Centre',category,auth_user_id:'staff'}:table==='physio_bookings'?[booking]:table==='lab_bookings'?[{id:'lab',booking_code:'LAB-001',test_name:'CBC',status:'pending_confirmation'}]:[],error:null});
const query=table=>{queries.push(table);return {select(){return this},eq(){return this},order(){return this},in(){return this},maybeSingle:async()=>data(table),single:async()=>data(table),then(resolve){return Promise.resolve(data(table)).then(resolve);}};};
const sb={from:query,rpc:async(name,payload)=>{calls.push({name,payload});return {error:null};},channel:()=>({on(){return this},subscribe(){return this}})};
const ctx={DormedsApp,document:doc,console,window:{supabase:sb,confirm:()=>true},location:{hash:'#/service-centre/bookings'},Date,setTimeout};
for(const name of ['physio-booking.js','care-marketplace.js','booking-flow.js'])vm.runInNewContext(fs.readFileSync(name,'utf8'),ctx);
(async()=>{
 const a=new DormedsApp();a.user={id:'staff'};a._refreshAuthenticatedProfile=async()=>profile;a.loadCareNotifications=async()=>{};
 await a.viewServiceCentreBookings(app);
 assert.match(app.innerHTML,/PHY-001/);assert.match(app.innerHTML,/Change appointment time/);
 assert.doesNotMatch(app.innerHTML,/Publish available time slots|Lab booking requests/);
 assert.ok(!queries.includes('lab_bookings')&&!queries.includes('service_centre_slots'));
 assert.match(sections.join(' '),/Publish recovery plan/);assert.doesNotMatch(sections.join(' '),/Home sample collection fee|Lab booking requests/);
 category='lab';queries.length=0;sections.length=0;
 await a.viewServiceCentreBookings(app);
 assert.doesNotMatch(app.innerHTML,/Publish available time slots|centre-slot-|Published slots|Save profile/);assert.ok(!queries.includes("service_centre_slots"));assert.doesNotMatch(app.innerHTML,/PHY-001|Physiotherapy booking requests/);
 assert.ok(!queries.includes('physio_bookings'));assert.match(sections.join(' '),/LAB-001/);assert.doesNotMatch(app.innerHTML,/Services & charges/);
 ctx.location.hash='#/service-centre/profile';sections.length=0;
 await a.viewServiceCentreBookings(app);assert.match(sections.join(' '),/Home sample collection fee/);
 assert.match(sections.join(' '),/Save profile/);assert.doesNotMatch(sections.join(' '),/LAB-001/);
 Object.assign(values,{'care-centre-name':'Centre','care-centre-phone':'9999999999','care-centre-address':'Address'});
 const original=sb.rpc;sb.rpc=async()=>({error:{message:'failed'}});
 await a.saveCareCentreProfile();assert.equal(ctx.location.hash,'#/service-centre/profile');
 sb.rpc=original;await a.saveCareCentreProfile();assert.equal(ctx.location.hash,'#/service-centre/bookings');
 assert.equal(calls.at(-1).name,'dormeds_update_centre_profile');
 const labSql=fs.readFileSync('supabase/migrations/202612200011_lab_automatic_times.sql','utf8');
 assert.match(labSql,/generate_series\(0,47\)/);assert.doesNotMatch(labSql,/service_centre_slots/);
 assert.match(labSql,/pg_advisory_xact_lock/);assert.match(labSql,/b.slot_start<t.end_at/);
 assert.doesNotMatch(sections.join(' '),/Publish recovery plan|Home visit surcharge/);
 a._bookingChoice={kind:'physio',visit:'clinic',centre:{id:'centre',name:'Centre',servicesList:[]},service:{id:'s',service_name:'Rehab'},charge:100};
 assert.match(a.cCareStage('physio','details'),/care-preferred-time/);
 assert.doesNotMatch(a.cCareStage('physio','details'),/Show available slots/);
 Object.assign(values,{'care-date':'2099-01-01','care-preferred-time':'23:30','care-name':'Test Patient','care-phone':'9999999999','care-age':'50','care-condition':'Pain'});
 a.reviewCareBooking();assert.equal(a._bookingDraft.payload.p_slot_start,'23:30');assert.equal(a._bookingDraft.payload.p_slot_end,'24:00');
 a._bookingChoice.kind='lab';assert.match(a.cCareStage('lab','details'),/Show available slots/);
 Object.assign(values,{'reschedule-date-booking':'2099-01-02','reschedule-time-booking':'10:30'});
 a.viewServiceCentreBookings=async()=>{};await a.reschedulePhysioRequest('booking');assert.equal(calls.at(-1).name,'reschedule_physio_booking');
 const sql=fs.readFileSync('supabase/migrations/202612200009_physio_open_appointments.sql','utf8');
 const create=sql.slice(sql.indexOf('create or replace function public.create_physio_booking'),sql.indexOf('-- Legacy discovery'));
 assert.doesNotMatch(create,/service_centre_slots|v_slot.capacity/);
 assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/status='accepted' and b.slot_start<p_end/);
 assert.match(sql,/Physiotherapy appointment time changed/);assert.match(sql,/c.category='physio'/);assert.match(sql,/c.category='lab'/);
 // Confirming or receiving payment alone never completes a care booking.
 for(const [status,payment_status,expected] of [
  ['pending_confirmation','pending','Pending confirmation'],
  ['accepted','pending','Confirmed'],
  ['accepted','paid','Confirmed'],
  ['completed','pending','Payment pending'],
  ['completed','failed','Payment failed'],
  ['completed','refunded','Payment refunded'],
  ['completed','paid','Completed'],
  ['rejected','pending','Rejected'],
  ['cancelled','pending','Cancelled']
 ]){
  assert.equal(a.careBookingStatus({status,payment_status}),expected);
  assert.equal(a.isCareBookingComplete({status,payment_status}),expected==='Completed');
 }
 // Verify actual action dispatch independently of labels.
 for(const kind of ['physio','lab']){
  const update=kind==='physio'?a.updatePhysioRequest:a.updateCareLabRequest;
  await update.call(a,'booking','accepted');
  assert.equal(calls.at(-1).name,'set_'+kind+'_booking_status');
  assert.equal(calls.at(-1).payload.p_status,'accepted');
  const before=calls.length;
  await update.call(a,'booking','completed');
  assert.equal(calls.length,before);
  await a.completeCareBooking(kind,'booking');
  assert.equal(calls.at(-1).payload.p_status,'completed');
  await (kind==='physio'?a.markPhysioPaymentPaid:a.markCareLabPaid).call(a,'booking');
  assert.equal(calls.at(-1).name,'set_'+kind+'_payment_paid');
 }
 const completionSql=fs.readFileSync('supabase/migrations/202612260015_care_completion_payment.sql','utf8');
 for(const kind of ['physio','lab']){
  const split=completionSql.split('create or replace function public.set_'+kind+'_booking_status(')[1].split('$$;')[0];
  assert.match(split,/p_status='accepted' then '[^']+ booking confirmed'/);
  assert.match(split,/v_booking.payment_status='paid' then '[^']+ booking completed'/);
  assert.match(split,/Only accepted (appointments|lab bookings) can be completed/);
  assert.match(split,/dormeds_centre_authorized/);
  assert.match(split,/for update of b/);
  const paid=completionSql.split('create or replace function public.set_'+kind+'_payment_paid(')[1].split('$$;')[0];
  assert.match(paid,/payment_status='pending' and b.status in \('accepted','completed'\)/);
  assert.match(paid,/v_booking.status='completed' then '[^']+ booking completed'/);
  assert.match(paid,/dormeds_centre_authorized/);
 }
 assert.match(completionSql,/as restrictive for insert to authenticated/);
 assert.equal((completionSql.match(/b.status='completed' and b.payment_status='paid'/g)||[]).length,2);
 console.log('Booking confirmation, service/payment completion, review gating and SQL contract checks passed.');
 console.log('Category isolation, automatic appointment requests, rescheduling dispatch and SQL contract checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});

