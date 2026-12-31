const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const app={innerHTML:'',querySelector(){return null;}};
const document={getElementById:id=>id==='app'?app:null,createElement:()=>({}),head:{appendChild(){}}};
class DormedsApp {toast(){}}
const profile={user_id:'staff-1',role:'service_centre',centre_id:'centre-1'};
const data={service_centres:{id:'centre-1',name:'Verified centre',category:'physio',auth_user_id:'staff-1'},physio_bookings:[{id:'b1',booking_code:'PHY-1',status:'accepted',slot_start:null,slot_end:null}],service_centre_slots:[],service_centre_services:[]};
const query=table=>({select(){return this;},eq(){return this;},order(){return this;},maybeSingle(){return Promise.resolve({data:data[table],error:null});},then(resolve){return Promise.resolve({data:data[table],error:null}).then(resolve);}});
const sb={from:query,channel:()=>({on(){return this;},subscribe(){return this;}})};
const ctx={DormedsApp,document,console,window:{DORMEDS_STAFF_PORTAL:true,supabase:sb},location:{hash:'#/service-centre/bookings'},Date};
vm.runInNewContext(fs.readFileSync('secure-auth.js','utf8'),ctx);
vm.runInNewContext(fs.readFileSync('physio-booking.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();a.user={id:'staff-1'};a._refreshAuthenticatedProfile=async()=>profile;
 let status='';a.viewStaffStatus=(title)=>{status=title;};
 await a.viewServiceCentreBookings(app);
 assert.match(app.innerHTML,/Verified centre/);assert.match(app.innerHTML,/PHY-1/);
 data.service_centres.subscription_status='suspended';
 await a.viewServiceCentreBookings(app);assert.match(app.innerHTML,/Centre Admin access approved/);assert.match(app.innerHTML,/Public listing is not active/);assert.doesNotMatch(app.innerHTML,/PHY-1/);
 delete data.service_centres.subscription_status;
 data.service_centres.auth_user_id='other-staff';
 await a.viewServiceCentreBookings(app);assert.equal(status,'Centre assignment unavailable');
 profile.centre_id=null;await a.viewServiceCentreBookings(app);assert.equal(status,'Centre not assigned');
 profile.centre_id='centre-1';data.service_centres.auth_user_id='staff-1';
 a.viewServiceCentreBookings=async()=>{throw new Error('mock network failure');};
 await a.route();assert.equal(status,'Unable to open dashboard');
 console.log('Centre account assignment, booking render and failure recovery verified.');
})().catch(e=>{console.error(e);process.exitCode=1;});
