const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class DormedsApp{viewStaffLanding(){} saAccessManagement(){} toast(){}}
const app={innerHTML:'',querySelector:()=>null};
const context={DormedsApp,console,location:{hash:'#/centre-register'},document:{getElementById:id=>id==='app'?app:null},window:{DORMEDS_STAFF_PORTAL:true},Date};
vm.runInNewContext(fs.readFileSync('secure-auth.js','utf8'),context);
vm.runInNewContext(fs.readFileSync('centre-registration.js','utf8'),context);
(async()=>{
 const a=new DormedsApp();a._refreshAuthenticatedProfile=async()=>({role:'customer',user_id:'applicant'});
 a.viewCentreRegistration=async(app,p)=>{a.received=p;};
 await a.route();assert.equal(a.received.role,'customer');
 const sql=fs.readFileSync('supabase/migrations/202612200008_centre_registration_requests.sql','utf8');
 assert.match(sql,/ENABLE ROW LEVEL SECURITY/i);
 assert.match(sql,/applicant_user_id=auth.uid\(\) OR public.dormeds_is_owner\(\)/);
 assert.match(sql,/DEFAULT gen_random_uuid\(\)/);
 assert.match(sql,/p_existing_centre IS NOT NULL THEN RAISE EXCEPTION 'Only Super Admin/);
 assert.match(sql,/dormeds_approve_google_staff\(r.email,'service_centre',NULL,cid\)/);
 assert.match(sql,/email=e AND status='invited' FOR UPDATE/);
 assert.match(sql,/auth_user_id IS NULL/);
 assert.match(sql,/'suspended','pending'/);
 assert.doesNotMatch(sql,/GRANT\s+.*(?:INSERT|UPDATE|DELETE)\s+ON/i);
 console.log('Centre request routing and database authority contract checks passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
