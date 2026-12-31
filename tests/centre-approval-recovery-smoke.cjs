const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class DormedsApp{viewStaffLanding(){} saAccessManagement(){} toast(msg){this.last=msg;} async route(){this.refreshCount=(this.refreshCount||0)+1;}}
const button={disabled:false},status={textContent:''},check={hidden:true,disabled:false},card={querySelectorAll:()=>[button]};
let reconnect;
const ctx={DormedsApp,document:{getElementById:id=>id.startsWith('dm-review-status-')?status:id.startsWith('dm-review-check-')?check:id.startsWith('dm-review-card-')?card:null},location:{hash:'#/super-admin/access'},window:{confirm:()=>true,addEventListener:(event,cb)=>{if(event==='online')reconnect=cb;}},console,setTimeout,clearTimeout,AbortController};
vm.runInNewContext(fs.readFileSync('centre-registration.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();a._centreReviewWait=async()=>{};a._centreReviewInstallReconnect();
 let writes=0,reads=0,results=[];
 const approved={data:{status:'approved',centre_id:'centre1'},error:null};
 const rejected={data:{status:'rejected'},error:null};
 const pending={data:{status:'pending',centre_id:null},error:null};
 const down={data:null,error:{message:'Failed to fetch'}};
 const query={select(){return this},eq(){return this},abortSignal(){return this},maybeSingle:async()=>{reads++;return results.shift()||down;}};
 ctx.window.supabase={rpc:async()=>{writes++;return {error:{message:'TypeError: Failed to fetch'}}},from:()=>query};
 results=[down,pending,approved];
 await a.reviewCentreRequest('request1',true);
 assert.equal(writes,1);assert.equal(reads,3);assert.match(a.last,/Database verified: request approved/);assert.equal(a.refreshCount,1);
 results=[pending,pending,pending,pending];
 await a.reviewCentreRequest('request2',true);assert.equal(writes,2);assert.match(status.textContent,/still shows pending/);assert.equal(button.disabled,false);
 results=[down,down,down,down];
 await a.reviewCentreRequest('request3',true);assert.equal(writes,3);assert.match(status.textContent,/not yet verified/);assert.equal(button.disabled,true);assert.equal(check.hidden,false);
 results=[down,down,down,down];
 await a.reviewCentreRequest('request3',true);assert.equal(writes,3,'No new write while status is uncertain');
 results=[approved];reconnect();
 // Reconnect handler only reads the existing operation.
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(writes,3);assert.match(a.last,/request approved/);assert.equal(check.hidden,true);
 results=[pending,rejected];
 await a.reviewCentreRequest('request4',false);assert.equal(writes,4);assert.match(a.last,/request rejected/);
 ctx.location.hash='#/super-admin/care-bookings';await a.reviewCentreRequest('request5',true);assert.equal(writes,4);
 console.log('Approval recovery: delayed commit, confirmed pending, outage, reconnect, rejection, write-once and stale navigation passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
