const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class DormedsApp{}
const root={isConnected:true,querySelector(){return null},appendChild(el){this.content=el.innerHTML;}};
const document={getElementById:()=>root,createElement:()=>({dataset:{},querySelectorAll:()=>[]})};
const test1='10000000-0000-4000-8000-000000000001',test2='10000000-0000-4000-8000-000000000002',bookingId='20000000-0000-4000-8000-000000000001';
const row={test_items:[{service_id:test1,name:'CBC',price:200},{service_id:test2,name:'LFT',price:300}],customer_id:'me',id:'1',centre_id:'lab',test_name:'CBC',centre_name:'Lab',centre_address:'Centre Road',centre_phone:'9000000000',home_address:'Private home',collection_method:'home',status:'completed',total_charge:500,payment_status:'paid'};
const records=[
 row,{...row,id:'2',status:'accepted',payment_status:'pending'},
 {...row,id:'3',status:'completed',payment_status:'pending'},
 {...row,id:'4',status:'accepted',payment_status:'paid'},
 {...row,id:'5',status:'pending_confirmation',payment_status:'pending'},
 {...row,id:'6',status:'completed',payment_status:'failed'},
 {...row,id:'7',status:'completed',payment_status:'refunded'},
 {...row,customer_id:'other',test_name:'Hidden'}
];
const sb={from(table){return {select(){return this},eq(field,id){assert.equal(field,'customer_id');assert.equal(id,'me');return this;},order(){return this;},then(resolve){resolve({data:table==='lab_bookings'?records:[]});}}}};
const ctx={DormedsApp,document,window:{supabase:sb,confirm:()=>true},console,crypto:require('node:crypto'),Blob,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},setTimeout:()=>{},setInterval:()=>0,clearInterval:()=>{}};
for(const name of ['physio-booking','care-marketplace'])vm.runInNewContext(fs.readFileSync(name+'.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();a.user={id:'me'};a._subscribePhysioNotifications=()=>{};a.loadCareNotifications=async()=>{};
 assert.equal(a.cServices().match(/View My Bookings/g).length,2);
 await a.loadCareCustomerBookings('lab');
 assert.ok(root.content.indexOf('Current bookings')<root.content.indexOf('Booking history'));
 const card=id=>root.content.match(new RegExp('data-record="'+id+'"[\\s\\S]*?<\\/summary>'))?.[0]||'';
 assert.match(card('1'),/<b>Completed<\/b>/);
 assert.match(card('2'),/<b>Confirmed<\/b>/);
 assert.match(card('3'),/<b>Payment pending<\/b>/);
 assert.match(card('4'),/<b>Confirmed<\/b>/);
 assert.match(card('5'),/<b>Pending confirmation<\/b>/);
 assert.match(card('6'),/<b>Payment failed<\/b>/);
 assert.match(card('7'),/<b>Payment refunded<\/b>/);
 assert.ok(root.content.indexOf('data-record="3"')<root.content.indexOf('Booking history'));
 assert.ok(root.content.indexOf('data-record="1"')>root.content.indexOf('Booking history'));
 assert.match(root.content,/dm-review-rating-1/);
 assert.doesNotMatch(root.content,/dm-review-rating-[234567]/);
 assert.match(root.content.split('data-record="3"')[1].split('data-record="4"')[0],/Test results & reports/);
 assert.doesNotMatch(root.content,/Hidden/);assert.match(root.content,/Test results & reports/);
 assert.match(root.content,/tel:9000000000/);assert.match(root.content,/query=Lab%2C%20Centre%20Road/);
 assert.match(root.content,/Amount due<\/dt><dd>₹0/);assert.match(root.content,/Amount due<\/dt><dd>₹500/);
 assert.match(root.content,new RegExp('data-test="'+test1+'"'));assert.match(root.content,new RegExp('data-test="'+test2+'"'));
 const msg={},button={},filesRoot={},legacyRoot={};
 const panel={dataset:{booking:bookingId,staff:'yes',edit:'yes'},querySelectorAll:()=>[group,group2,legacy],isConnected:true};
 const group={dataset:{test:test1,testName:'CBC'},querySelector:()=>filesRoot};
 const group2={dataset:{test:test2,testName:'LFT'},querySelector:()=>({})};
 const legacy={dataset:{test:'legacy'},querySelector:()=>legacyRoot};
 const form={dataset:{},closest:q=>q==='[data-report-panel]'?panel:group,querySelector:q=>q==='p'?msg:button,elements:{report:{files:[new Blob(['%PDF-test']),new Blob([Uint8Array.from([255,216,255,0])])]}},reset(){}};
 const uploaded=[],notices=[],removed=[];
 const fileName='30000000-0000-4000-8000-000000000001.pdf';
 sb.rpc=async(name,payload)=>{notices.push({name,payload});return {};};
 sb.storage={from:bucket=>{assert.equal(bucket,'dormeds-lab-reports');return {
  upload:async(path,file,opts)=>{uploaded.push({path,opts});return {};},
  list:async(folder)=>({data:folder.endsWith(test1)?[{name:fileName,created_at:'2026-12-26T00:00:00Z'}]:[]}),
  download:async(path)=>{assert.equal(path,bookingId+'/'+test1+'/'+fileName);return {data:new Blob(['%PDF-test'])};},
  remove:async(paths)=>{removed.push(...paths);return {data:[{}]};}
 };}};
 a.toast=()=>{};
 await a.uploadLabReport(form);
 assert.equal(uploaded.length,2);
 assert.ok(uploaded.every(x=>x.path.startsWith(bookingId+'/'+test1+'/')&&x.opts.upsert===false));
 assert.match(uploaded[0].path,/\.pdf$/);assert.match(uploaded[1].path,/\.jpg$/);
 assert.equal(notices.length,2);assert.equal(notices[0].name,'dormeds_notify_lab_report');assert.match(msg.textContent,/2 report\(s\) uploaded/);
 assert.match(filesRoot.innerHTML,/View report/);assert.match(filesRoot.innerHTML,/Download/);assert.match(filesRoot.innerHTML,/Replace/);assert.match(filesRoot.innerHTML,/Remove/);assert.equal(legacy.hidden,true);
 const action={dataset:{file:fileName},closest:q=>q==='[data-report-panel]'?panel:group};
 let clicked=false;document.createElement=()=>({click(){clicked=true;}});
 await a.openLabReport(action,true);assert.equal(clicked,true);
 const tab={document:{body:{}},location:{},close(){}};ctx.window.open=()=>tab;
 await a.openLabReport(action,false);assert.equal(tab.location.href,'blob:test');assert.equal(tab.opener,null);
 await a.removeLabReport(action);assert.deepEqual(removed,[bookingId+'/'+test1+'/'+fileName]);
 // Replace uploads a new object before removing the old one.
 form.dataset.replace=fileName;form.elements.report.files=[new Blob(['%PDF-test'])];await a.uploadLabReport(form);assert.equal(uploaded.length,3);assert.equal(removed.length,2);
 // Search must query both assigned centre and exact code, and suppress cross-centre results.
 const filters=[],result={},list={};let returned={...row,id:bookingId,booking_code:'LAB-123',centre_id:'lab'};
 a._refreshAuthenticatedProfile=async()=>({role:'service_centre',centre_id:'lab'});
 sb.from=table=>({select(){assert.equal(table,'lab_bookings');return this},eq(k,v){filters.push([k,v]);return this},maybeSingle:async()=>({data:returned})});
 const search={elements:{code:{value:'lab-123'}},parentElement:{querySelector:q=>q.includes('result')?result:list},isConnected:true};
 await a.searchCentreLabBooking(search);assert.deepEqual(filters,[['centre_id','lab'],['booking_code','LAB-123']]);assert.match(result.innerHTML,/LAB-123/);assert.match(result.innerHTML,/Upload & manage test results/);
 returned={...returned,centre_id:'other'};await a.searchCentreLabBooking(search);assert.match(result.innerHTML,/No booking found/);
 const sql=fs.readFileSync('supabase/migrations/202612260016_test_wise_lab_reports.sql','utf8');
 assert.match(sql,/item->>'service_id'=split_part/);assert.match(sql,/b.customer_id=auth.uid\(\)/);assert.match(sql,/writing AND b.status IN \('accepted','completed'\)/);assert.match(sql,/AS RESTRICTIVE FOR DELETE/);assert.match(sql,/ON CONFLICT DO NOTHING/);assert.match(sql,/storage.objects o WHERE/);
 console.log('Lab history, per-test multiple uploads, preview/download, replacement, deletion, notification, centre search and SQL contract passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
