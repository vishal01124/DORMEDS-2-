const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class DormedsApp{viewStaffLanding(){} saAccessManagement(){} toast(msg){this.last=msg;} async route(){this.refreshCount=(this.refreshCount||0)+1;}}
const button={disabled:false},status={textContent:''},card={querySelectorAll:()=>[button]};
const ctx={DormedsApp,document:{getElementById:id=>id.startsWith('dm-review-status-')?status:id.startsWith('dm-review-card-')?card:null},location:{hash:'#/super-admin/access'},window:{confirm:()=>true},console};
vm.runInNewContext(fs.readFileSync('centre-registration.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();let n=0,readResult={data:{status:'approved',centre_id:'centre1'},error:null};
 const query={select(){return this},eq(){return this},maybeSingle:async()=>readResult};
 ctx.window.supabase={rpc:async()=>{n++;return {error:{message:'TypeError: Failed to fetch'}}},from:()=>query};
 await a.reviewCentreRequest('request1',true);
 assert.equal(n,1);assert.match(a.last,/already approved/);assert.equal(a.refreshCount,1);
 readResult={data:{status:'pending',centre_id:null},error:null};
 await a.reviewCentreRequest('request1',true);assert.equal(n,2);assert.match(a.last,/still pending/);assert.equal(button.disabled,false);
 readResult={data:null,error:{message:'Failed to fetch'}};
 await a.reviewCentreRequest('request1',true);assert.equal(n,3);assert.match(a.last,/Could not verify/);assert.equal(button.disabled,true);
 ctx.location.hash='#/super-admin/care-bookings';await a.reviewCentreRequest('request1',true);assert.equal(n,3);
 console.log('Approval transport failure readback, write-once, and stale navigation tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
