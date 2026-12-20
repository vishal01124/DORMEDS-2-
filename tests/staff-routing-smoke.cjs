const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class DormedsApp {
  toast(){}
  viewStaffLanding(){throw Error('Unexpected landing');}
}
const user={id:'staff'},location={hash:'#/'},storage=new Map();
let owner=false,profile=null,err=null;
const auth={
  getUser:async()=>({data:{user:err?null:user},error:err}),
  getSession:async()=>({data:{session:{user}}}),
  signInWithPassword:async()=>({data:{user}})
};
const sb={auth,from(table){
  const filters={};
  return {select(){return this;},eq(k,v){filters[k]=v;return this;},async maybeSingle(){
    assert.equal(filters.user_id,user.id);
    if(table==='user_profiles')return {data:profile};
    assert.equal(table,'app_admins');assert.equal(filters.role,'owner');
    return {data:owner?{role:'owner'}:null};
  }};
}};
const ctx={location,console,window:{DORMEDS_STAFF_PORTAL:true,supabase:sb,sessionStorage:{
  getItem:k=>storage.get(k),removeItem:k=>storage.delete(k)
}},document:{getElementById:()=>({value:'test'})},DormedsApp};
for(const name of ['secure-auth','superadmin'])vm.runInNewContext(fs.readFileSync(name+'.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();
 a.viewSuperAdminPanel=()=>{a.ownerPanel=true;};
 let status='';
 a.viewStaffStatus=t=>{status=t;};
 owner=true;await a.route();assert.equal(location.hash,'#/super-admin/dashboard');
 await a.route();assert.ok(a.ownerPanel);
 a.ownerPanel=false;await a.saLogin();assert.ok(a.ownerPanel);assert.equal(a._authBusy,false);
 owner=false;location.hash='#/';await a.route();assert.equal(status,'Staff access unavailable');
 profile={status:'active',role:'customer'};storage.set('dm_google_portal','admin');
 await a.route();assert.equal(status,'Staff approval required');assert.equal(location.hash,'#/');
 profile.role='admin';profile.admin_role='support';await a.route();await a.route();
 assert.equal(location.hash,'#/admin-support/home');assert.equal(storage.size,0);
 location.hash='#/';profile.role='service_centre';await a.route();assert.equal(location.hash,'#/service-centre/bookings');
 location.hash='#/';err={name:'AuthRetryableFetchError'};await a.route();
 assert.equal(status,'Staff access unavailable');assert.equal(a.user,null);
 console.log('Staff routing, approval, owner restore and same-route login passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
