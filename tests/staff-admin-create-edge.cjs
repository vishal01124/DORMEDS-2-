const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const source=fs.readFileSync('supabase/functions/create-staff-admin/index.ts','utf8').replace(/^import .*;$/m,'');
let handler, owner=true, valid=true, duplicate=false, approvalError=false, networkLost=false, profile=null, created=0, deleted=0, roleArgs;
const caller={auth:{getUser:async()=>valid?{data:{user:{id:'owner'}}}:{error:true}},rpc:async(n,p)=>{
 if(n==='dormeds_is_owner')return {data:owner};
 assert.equal(n,'dormeds_approve_email_staff');roleArgs=p;
 if(networkLost){profile={role:'admin',admin_role:p.p_admin_role,status:'active'};throw Error('lost response');}
 return approvalError?{error:true}:{data:'new-id'};
}};
const admin={auth:{admin:{createUser:async(attrs)=>{
 created++;assert.equal(attrs.email_confirm,true);assert.equal(attrs.email,'staff@example.test');assert.equal(attrs.user_metadata.full_name,'Staff');assert.equal(attrs.user_metadata.role,undefined);
 return duplicate?{error:{code:'email_exists'}}:{data:{user:{id:'new-id'}}};
},deleteUser:async(id)=>{assert.equal(id,'new-id');deleted++;return{};}}},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:profile})})})})};
const context={createClient:(_url,key)=>key==='service'?admin:caller,Deno:{env:{get:n=>({SUPABASE_URL:'https://example.test',SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service'})[n]},serve:f=>handler=f},Response,TextEncoder};
vm.runInNewContext(source,context);
const body={email:'staff@example.test',full_name:'Staff',password:'LocalTestOnly!123',admin_role:'support',identity_verified:true};
async function call(overrides={},auth=true){return handler(new Request('https://example.test',{method:'POST',headers:auth?{Authorization:'Bearer test-token','Content-Type':'application/json'}:{},body:JSON.stringify({...body,...overrides})}));}
(async()=>{
 assert.equal((await call({},false)).status,401);assert.equal(created,0);
 valid=false;assert.equal((await call()).status,401);valid=true;
 owner=false;assert.equal((await call()).status,403);assert.equal(created,0);owner=true;
 assert.equal((await call({admin_role:'owner'})).status,400);assert.equal((await call({identity_verified:false})).status,400);assert.equal((await call({password:'short'})).status,400);assert.equal(created,0);
 let result=await call();assert.equal(result.status,200);let json=await result.json();assert.equal(json.success,true);assert.equal(json.password,undefined);assert.equal(roleArgs.p_role,'admin');assert.equal(roleArgs.p_admin_role,'support');
 duplicate=true;assert.equal((await call()).status,409);assert.equal(deleted,0);duplicate=false;
 approvalError=true;profile={role:'customer'};result=await call();assert.equal(result.status,400);assert.equal(deleted,1);approvalError=false;
 networkLost=true;result=await call({admin_role:'counsellor'});assert.equal(result.status,200);assert.equal(deleted,1);
 console.log('Staff creation Edge Function: authentication, owner guard, role validation, duplicate safety, rollback and lost response recovery passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
