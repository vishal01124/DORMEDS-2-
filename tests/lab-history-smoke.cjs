const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class DormedsApp{}
const root={isConnected:true,querySelector(){return null},appendChild(el){this.content=el.innerHTML;}};
const document={getElementById:()=>root,createElement:()=>({dataset:{},querySelectorAll:()=>[]})};
const row={customer_id:'me',id:'1',centre_id:'lab',test_name:'CBC',centre_name:'Lab',centre_address:'Centre Road',centre_phone:'9000000000',home_address:'Private home',collection_method:'home',status:'completed',total_charge:500,payment_status:'paid'};
const records=[row,{...row,id:'2',status:'accepted',payment_status:'pending'},{...row,customer_id:'other',test_name:'Hidden'}];
const sb={from(table){return {select(){return this},eq(field,id){assert.equal(field,'customer_id');assert.equal(id,'me');return this;},order(){return this;},then(resolve){resolve({data:table==='lab_bookings'?records:[]});}}}};
const ctx={DormedsApp,document,window:{supabase:sb,confirm:()=>true},console,crypto:require('node:crypto')};
for(const name of ['physio-booking','care-marketplace'])vm.runInNewContext(fs.readFileSync(name+'.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();a.user={id:'me'};a._subscribePhysioNotifications=()=>{};a.loadCareNotifications=async()=>{};
 assert.equal(a.cServices().match(/View My Bookings/g).length,2);
 await a.loadCareCustomerBookings('lab');
 assert.ok(root.content.indexOf('Current bookings')<root.content.indexOf('Booking history'));
 assert.doesNotMatch(root.content,/Hidden/);assert.match(root.content,/Test results & reports/);
 assert.match(root.content,/tel:9000000000/);assert.match(root.content,/query=Lab%2C%20Centre%20Road/);
 assert.match(root.content,/Amount due<\/dt><dd>₹0/);assert.match(root.content,/Amount due<\/dt><dd>₹500/);
 const msg={},button={},panel={dataset:{booking:'booking1'},querySelector:()=>({})};
 const form={closest:()=>panel,querySelector:q=>q==='p'?msg:button,elements:{report:{files:[new Blob(['%PDF-test'])]}},reset(){}};
 let uploaded;
 sb.storage={from:bucket=>{assert.equal(bucket,'dormeds-lab-reports');return {
  upload:async(path,file,opts)=>{uploaded={path,opts};return {};},list:async()=>({data:[]})
 };}};
 await a.uploadLabReport(form);assert.match(uploaded.path,/^booking1\/[a-f0-9-]+\.pdf$/);
 assert.equal(uploaded.opts.upsert,false);assert.match(msg.textContent,/Report shared/);
 console.log('Lab history, payment, centre contacts and report upload passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
