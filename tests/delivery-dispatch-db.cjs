// Isolated PostgreSQL-compatible test fixture; crypto functions are TEST DOUBLES because
// PGlite does not ship pgcrypto here. Real pgcrypto and simultaneous transactions still need staging.
const assert=require('node:assert/strict'),fs=require('node:fs');
const real=process.env.DELIVERY_TEST_DATABASE_URL;
(async()=>{
let db, pool;
if(real){
 const url=new URL(real);
 if(!['localhost','127.0.0.1'].includes(url.hostname)||url.pathname!=='/dispatch_test')throw new Error('Only isolated localhost dispatch_test is permitted');
 const {Pool}=require('pg');pool=new Pool({connectionString:real});
 const session=await pool.connect();
 db={query:(...a)=>session.query(...a),exec:(s)=>session.query(s),close:async()=>{session.release();await pool.end();}};
}else{const {PGlite}=require(process.env.PGLITE_MODULE||'@electric-sql/pglite');db=new PGlite();await db.waitReady;}

const ids=['customer','pharmacy','rider','other','owner','outsider','counsellor','rider2'].reduce((o,k,i)=>(o[k]='00000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),o),{});
const order='10000000-0000-4000-8000-000000000001',ph='20000000-0000-4000-8000-000000000001';
await db.exec(`
create role anon;create role authenticated;create role service_role;create schema auth;create schema extensions;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table public.user_profiles(user_id uuid primary key,role text,status text,full_name text,phone text,contact_phone text,partner_removed_at timestamptz,admin_role text,centre_id uuid,updated_at timestamptz);
create function public.dormeds_profile_role() returns text language sql stable security definer as $$select role from public.user_profiles where user_id=auth.uid() and status='active'$$;
create function public.dormeds_is_owner() returns boolean language sql stable as $$select auth.uid()='${ids.owner}'::uuid$$;
create table public.partner_pharmacies(id uuid primary key,owner_user_id uuid,name text,latitude double precision,longitude double precision,active boolean,removed_at timestamptz);
create table public.medicine_order_requests(id uuid primary key,customer_id uuid,pharmacy_id uuid,pharmacy_name text,address text,phone text,subtotal numeric,prescription_path text,prescription_verified boolean,pharmacist_verified_at timestamptz,status text,payment_status text default 'pending' constraint medicine_order_requests_payment_status_check check(payment_status='pending'));
create table public.customer_addresses(id uuid primary key);
create table public.user_notifications(user_id uuid,title text,body text);
create function public.dormeds_submit_checkout(uuid,uuid,text,text,text,jsonb,text,text,text,jsonb) returns uuid language sql as $$select $1$$;
${real?'create extension pgcrypto with schema extensions;':`-- Test-only crypto emulation. Never use on hosted database.
create function extensions.gen_random_bytes(n int) returns bytea language sql as $$select decode(repeat('ab',n),'hex')$$;
create function extensions.pgp_sym_encrypt(t text,k text) returns bytea language sql as $$select convert_to(t,'UTF8')$$;
create function extensions.pgp_sym_decrypt(t bytea,k text) returns text language sql as $$select convert_from(t,'UTF8')$$;
create function extensions.gen_salt(t text,n int) returns text language sql as $$select 'test-salt'::text$$;
create function extensions.crypt(t text,k text) returns text language sql as $$select encode(sha256(convert_to(t,'UTF8')),'hex')$$;`}
insert into auth.users(id,email,email_confirmed_at) values ${Object.entries(ids).map(([k,x])=>"('"+x+"','"+k+"@example.invalid',now())").join(',')};
insert into user_profiles(user_id,role,status,full_name,phone,admin_role) values ${Object.entries(ids).map(([k,v])=>"('"+v+"','"+(k.startsWith('rider')?'delivery':k==='pharmacy'?'pharmacy':k==='counsellor'?'admin':'customer')+"','active','"+k+"','9000000000',"+(k==='counsellor'?"'counsellor'":"null")+")").join(',')};
insert into partner_pharmacies values ('${ph}','${ids.pharmacy}','Synthetic Pharmacy',23.0,72.0,true,null);
insert into medicine_order_requests values ('${order}','${ids.customer}','${ph}','Synthetic Pharmacy','Synthetic address','9000000000',100,'synthetic-rx',true,now(),'accepted','pending');
`);
await db.exec("create table public.app_admins(user_id uuid);\ncreate table public.physio_bookings(customer_id uuid);\ncreate table public.lab_bookings(customer_id uuid);\ncreate table public.pharmacy_registration_requests(applicant_user_id uuid,email text,status text);\ncreate table public.centre_registration_requests(applicant_user_id uuid,email text,status text);\ncreate schema storage;\ncreate table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);\ncreate table storage.objects(bucket_id text,name text,primary key(bucket_id,name));\ncreate function storage.foldername(n text) returns text[] language sql immutable as $$select string_to_array(n,'/')$$;\nalter table storage.objects enable row level security;\ngrant usage on schema storage to authenticated,anon;\ngrant select,insert,update,delete on storage.objects to authenticated,anon;\ngrant select on user_profiles to authenticated;\ncreate table if not exists public.delivery_registration_requests (\n  id uuid primary key default gen_random_uuid(),\n  applicant_user_id uuid not null references auth.users(id) on delete restrict,\n  email text not null check (length(email) between 3 and 254),\n  full_name text not null check (length(trim(full_name)) between 1 and 120),\n  phone text not null check (phone ~ '^[+]?[0-9]{10,15}$'),\n  area text not null check (length(trim(area)) between 1 and 250),\n  status text not null default 'pending' check (status in ('pending','approved','rejected','removed')),\n  created_at timestamptz not null default now(),\n  reviewed_at timestamptz,\n  reviewed_by uuid references auth.users(id)\n);\ncreate unique index if not exists delivery_request_active_applicant on public.delivery_registration_requests(applicant_user_id) where status in ('pending','approved');\nalter table public.delivery_registration_requests enable row level security;\nrevoke all on public.delivery_registration_requests from public, anon, authenticated;\ngrant select on public.delivery_registration_requests to authenticated;\ndrop policy if exists \"Delivery applicant or owner reads request\" on public.delivery_registration_requests;\ncreate policy \"Delivery applicant or owner reads request\" on public.delivery_registration_requests for select to authenticated\n using (applicant_user_id=(select auth.uid()) or (select public.dormeds_is_owner()));\n\n\nCREATE OR REPLACE FUNCTION public.dormeds_delivery_apply(p_name text, p_phone text, p_area text)\n RETURNS uuid\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$\r\ndeclare e text; rid uuid;\r\nbegin\r\n if auth.uid() is null or public.dormeds_is_owner() then raise exception 'Verified dedicated applicant account required'; end if;\r\n select lower(email) into e from auth.users where id=auth.uid() and email_confirmed_at is not null;\r\n if e is null then raise exception 'Verify email first'; end if;\r\n perform 1 from public.user_profiles where user_id=auth.uid() and role='customer' and status='active' for update;\r\n if not found then raise exception 'Use an active dedicated delivery applicant account'; end if;\r\n if exists(select 1 from public.physio_bookings where customer_id=auth.uid())\r\n or exists(select 1 from public.lab_bookings where customer_id=auth.uid())\r\n or exists(select 1 from public.pharmacy_registration_requests where (applicant_user_id=auth.uid() or lower(email)=e) and status in ('pending','invited','approved'))\r\n or exists(select 1 from public.centre_registration_requests where (applicant_user_id=auth.uid() or lower(email)=e) and status in ('pending','invited','approved')) then\r\n raise exception 'Use a dedicated delivery email without patient bookings or other partner requests'; end if;\r\n select id into rid from public.delivery_registration_requests where applicant_user_id=auth.uid() and status='pending';\r\n if found then return rid; end if;\r\n insert into public.delivery_registration_requests(applicant_user_id,email,full_name,phone,area)\r\n values(auth.uid(),e,trim(p_name),trim(p_phone),trim(p_area)) returning id into rid;\r\n return rid;\r\nend; $function$;\nCREATE OR REPLACE FUNCTION public.dormeds_review_delivery_request(p_request uuid, p_approve boolean)\n RETURNS uuid\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$\r\ndeclare r public.delivery_registration_requests%rowtype; uid uuid;\r\nbegin\r\n if auth.uid() is null or not public.dormeds_is_owner() then raise exception 'Super Admin permission required'; end if;\r\n if p_approve is null then raise exception 'Decision required'; end if;\r\n select * into r from public.delivery_registration_requests where id=p_request for update;\r\n if not found or r.status<>'pending' then raise exception 'Pending delivery request required'; end if;\r\n if p_approve then\r\n  if not exists(select 1 from auth.users where id=r.applicant_user_id and lower(email)=r.email and email_confirmed_at is not null) then raise exception 'Applicant must verify matching email'; end if;\r\n  if exists(select 1 from public.pharmacy_registration_requests where (applicant_user_id=r.applicant_user_id or lower(email)=r.email) and status in ('pending','invited','approved')) then raise exception 'Applicant has a pharmacy request'; end if;\r\n  uid:=public.dormeds_approve_email_staff(r.email,'delivery',null);\r\n  if uid is distinct from r.applicant_user_id then raise exception 'Applicant account changed'; end if;\r\n end if;\r\n update public.delivery_registration_requests set status=case when p_approve then 'approved' else 'rejected' end,reviewed_at=now(),reviewed_by=auth.uid() where id=r.id;\r\n return r.id;\r\nend; $function$;\nCREATE OR REPLACE FUNCTION public.dormeds_approve_email_staff(p_email text, p_role text, p_admin_role text DEFAULT NULL::text)\n RETURNS uuid\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO 'public'\nAS $function$\r\nDECLARE uid uuid;\r\nBEGIN\r\n IF auth.uid() IS NULL OR NOT public.dormeds_is_owner() THEN\r\n  RAISE EXCEPTION 'Super Admin permission required';\r\n END IF;\r\n IF p_role IS NULL OR p_role NOT IN ('pharmacy','delivery','admin') THEN\r\n  RAISE EXCEPTION 'Invalid staff role';\r\n END IF;\r\n IF p_role='admin' AND coalesce(p_admin_role,'') NOT IN ('support','counsellor') THEN\r\n  RAISE EXCEPTION 'Invalid admin permission';\r\n END IF;\r\n SELECT u.id INTO uid FROM auth.users u\r\n WHERE lower(u.email)=lower(trim(p_email)) AND u.email_confirmed_at IS NOT NULL;\r\n IF uid IS NULL THEN RAISE EXCEPTION 'Register and verify this email first'; END IF;\r\n IF EXISTS(SELECT 1 FROM public.app_admins WHERE user_id=uid) THEN\r\n  RAISE EXCEPTION 'Owner account cannot be converted';\r\n END IF;\r\n PERFORM 1 FROM public.user_profiles WHERE user_id=uid AND role='customer' AND status='active' FOR UPDATE;\r\n IF NOT FOUND THEN RAISE EXCEPTION 'An active account without a staff role is required'; END IF;\r\n IF EXISTS(SELECT 1 FROM public.physio_bookings WHERE customer_id=uid)\r\n OR EXISTS(SELECT 1 FROM public.lab_bookings WHERE customer_id=uid)\r\n OR EXISTS(SELECT 1 FROM public.centre_registration_requests\r\n   WHERE (applicant_user_id=uid OR lower(email)=lower(trim(p_email))) AND status IN ('pending','invited','approved'))\r\n THEN RAISE EXCEPTION 'Use a dedicated staff email without patient bookings or centre requests'; END IF;\r\n UPDATE public.user_profiles SET role=p_role,centre_id=NULL,\r\n  admin_role=CASE WHEN p_role='admin' THEN p_admin_role END,updated_at=now()\r\n WHERE user_id=uid;\r\n RETURN uid;\r\nEND;\r\n$function$;\ngrant execute on function public.dormeds_delivery_apply(text,text,text),public.dormeds_review_delivery_request(uuid,boolean) to authenticated;\n");
const root=process.env.MIGRATION_ROOT||require('node:path').join(__dirname,'../supabase/migrations');
await db.exec(fs.readFileSync(process.env.MIGRATION||root+'/202612300027_delivery_dispatch.sql','utf8'));
await db.exec(fs.readFileSync(root+'/202612310028_internal_gps_delivery.sql','utf8'));
await db.exec(fs.readFileSync(root+'/202612310029_verified_rider_onboarding.sql','utf8'));
const as=async(who)=>db.exec("reset role;select set_config('request.jwt.claim.sub','"+ids[who]+"',false);set role authenticated");
const q=async(who,sql,args=[])=>{await as(who);return db.query(sql,args)};
const licence=ids.other+'/licence_00000000-0000-4000-8000-000000000099.pdf';
await assert.rejects(()=>q('other',"select public.dormeds_dispatch_gps_offers()"));
await assert.rejects(()=>q('rider',"select public.dormeds_dispatch_gps_offers()")); // previously unverified delivery role
await assert.rejects(()=>q('owner',"select public.dormeds_approve_email_staff('other@example.invalid','delivery',null)"));
await assert.rejects(()=>q('other',"select public.dormeds_delivery_apply('Test','9000000000','Test area')"));
await assert.rejects(()=>q('other',"select public.dormeds_delivery_apply('Test','9000000000','Test area',$1)",[licence]));
await assert.rejects(()=>q('outsider',"insert into storage.objects(bucket_id,name) values('delivery-licences',$1)",[licence]));
await q('other',"insert into storage.objects(bucket_id,name) values('delivery-licences',$1)",[licence]);
assert.equal((await q('outsider',"select * from storage.objects")).rows.length,0);
assert.equal((await q('other',"select * from storage.objects")).rows.length,1);
const req=(await q('other',"select public.dormeds_delivery_apply('Test','9000000000','Test area',$1) id",[licence])).rows[0].id;
assert.equal((await q('owner',"select * from storage.objects")).rows.length,1);
await assert.rejects(()=>q('outsider',"select public.dormeds_review_delivery_request($1,true,true,true)",[req]));
await assert.rejects(()=>q('owner',"select public.dormeds_review_delivery_request($1,true,true,false)",[req]));
await q('owner',"select public.dormeds_review_delivery_request($1,true,true,true)",[req]);
await db.exec("reset role");
assert.equal((await db.query("select role from public.user_profiles where user_id=$1",[ids.other])).rows[0].role,'delivery');
assert.equal((await db.query("select status from public.delivery_registration_requests where id=$1",[req])).rows[0].status,'approved');
for(const who of ['rider','rider2'])await db.query("insert into public.delivery_registration_requests(applicant_user_id,email,full_name,phone,area,status,licence_verified_at,identity_verified_at,reviewed_by) values($1,$2,$2,'9000000000','Synthetic','approved',now(),now(),$3)",[ids[who],who+'@example.invalid',ids.owner]);

const call=async(who,action,id=order,data={})=>{await db.exec("reset role;select set_config('request.jwt.claim.sub','"+ids[who]+"',false);set role authenticated");return (await db.query('select public.dormeds_dispatch($1,$2,$3) as result',[action,id,JSON.stringify(data)])).rows[0].result;};
const fail=async(...args)=>assert.rejects(()=>call(...args));
await fail('outsider','view');await fail('rider','dispatch',order,{});
await call('customer','pin',order,{lat:23.02697965,lon:72});
await call('pharmacy','prepare');
await fail('pharmacy','dispatch',order,{stock:true});
await call('pharmacy','dispatch',order,{stock:true,rx:true,sealed:true,details:true});
assert.equal((await call('customer','view')).state,'searching');
for(const who of ['rider','rider2'])await call(who,'location',null,{online:true,lat:22.9820136,lon:72});
for(const who of ['rider','rider2']){
 const res=await q(who,'select public.dormeds_dispatch_gps_offers() result');
 assert.equal(res.rows[0].result.quoted,1);
}
let home=await call('rider','rider_home',null);assert.equal(home.offers[0].pickup_km,2);assert.equal(home.offers[0].drop_km,3);assert.equal(home.offers[0].earnings,45);assert.equal(home.offers[0].distance_basis,'gps_drop');assert.equal(home.offers[0].eta,null);assert.ok(!JSON.stringify(home.offers).includes('Synthetic address'));
await fail('rider','accept',order,{expected_earnings:75});await call('rider','accept',order,{expected_earnings:45});await fail('rider2','accept',order,{expected_earnings:45});
let pickup=(await call('pharmacy','view')).otp,delivery=(await call('customer','view')).otp;assert.match(pickup,/^\d{6}$/);assert.match(delivery,/^\d{6}$/);assert.notEqual(pickup,delivery);
await fail('rider','view');await fail('outsider','view');
await db.exec("reset role;set role authenticated");await assert.rejects(()=>db.query('select * from dormeds_dispatch.codes'));await assert.rejects(()=>db.query('select public.dormeds_dispatch_route_inputs($1)',[ids.rider]));
await call('rider','reassign');
assert.equal((await call('customer','view')).state,'searching');
await db.exec('reset role;update dormeds_dispatch.riders set quote_at=null');
await q('rider2','select public.dormeds_dispatch_gps_offers()');
await call('rider2','accept',order,{expected_earnings:45});
pickup=(await call('pharmacy','view')).otp;delivery=(await call('customer','view')).otp;
await fail('rider','pickup',order,{otp:pickup,collected:true,sealed:true,address:true});
await fail('rider2','pickup',order,{otp:pickup,collected:true,sealed:true});
const checklist={collected:true,sealed:true,address:true};
assert.equal((await call('rider2','pickup',order,{...checklist,otp:delivery})).ok,false);
await db.exec('reset role');
assert.equal((await db.query("select attempts from dormeds_dispatch.codes where purpose='pickup'")).rows[0].attempts,1);
await db.exec("update dormeds_dispatch.codes set expires=now()-interval '1 minute' where purpose='pickup'");
assert.equal((await call('rider2','pickup',order,{...checklist,otp:pickup})).ok,false);
await db.exec("reset role;update dormeds_dispatch.codes set expires=now()+interval '1 hour' where purpose='pickup'");
await call('rider2','pickup',order,{...checklist,otp:pickup});await call('owner','renew');delivery=(await call('customer','view')).otp;assert.match(delivery,/^\d{6}$/);await fail('rider2','pickup',order,{...checklist,otp:pickup});
assert.equal((await call('customer','view')).state,'out_for_delivery');assert.equal((await call('pharmacy','view')).otp,undefined);
await fail('rider2','delivery',order,{otp:delivery,handover:true,cod:false,physical:true,counselling:true});
assert.equal((await call('rider2','delivery',order,{otp:delivery,handover:true,cod:true,physical:false,counselling:true})).ok,false);
assert.equal((await call('customer','view')).state,'physical_verification');
await call('rider2','delivery',order,{otp:delivery,handover:true,cod:true,physical:true,counselling:true});
assert.equal((await call('customer','view')).state,'completed');
assert.equal((await call('customer','view')).cod_received,100);
await fail('rider2','delivery',order,{otp:delivery,handover:true,cod:true,physical:true,counselling:true});
home=await call('rider2','rider_home',null);assert.equal(home.earnings.pending,45);assert.equal(home.jobs[0].address,null);assert.equal(home.jobs[0].drop_lat,null);
await call('owner','paid');home=await call('rider2','rider_home',null);assert.equal(home.earnings.paid,45);
await db.exec('reset role');assert.equal((await db.query("select payment_status from public.medicine_order_requests")).rows[0].payment_status,'paid');assert.equal((await db.query("select count(*)::int n from public.user_notifications where title='Counselling requested'")).rows[0].n,1);
if(real){
 const second='10000000-0000-4000-8000-000000000002';
 await db.exec(`reset role;insert into medicine_order_requests values ('${second}','${ids.customer}','${ph}','Synthetic Pharmacy','Synthetic address','9000000000',100,null,false,now(),'accepted','pending',23.02697965,72);update dormeds_dispatch.riders set quote_at=null`);
 await call('pharmacy','prepare',second);await call('pharmacy','dispatch',second,{stock:true,rx:true,sealed:true,details:true});
 for(const who of ['rider','rider2']){
  await call(who,'location',null,{online:true,lat:22.9820136,lon:72});
  const res=await q(who,'select public.dormeds_dispatch_gps_offers() result');assert.equal(res.rows[0].result.quoted,1);
 }
 const race=await Promise.allSettled(['rider','rider2'].map(async who=>{
  const c=await pool.connect();try{await c.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await c.query('set role authenticated');return await c.query("select public.dormeds_dispatch('accept',$1,$2)",[second,JSON.stringify({expected_earnings:45})]);}finally{await c.query('reset role');c.release();}
 }));
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
 console.log('PASS: true simultaneous rider acceptance on PostgreSQL with real pgcrypto');
}
await db.close();console.log('PASS: synthetic DB role isolation, dispatch, GPS-drop-only payout, verified onboarding, private document access, first assignment, reassignment, distinct OTP, wrong/expired/reused OTP, COD, Rx, counselling and payout.');
})().catch(e=>{console.error(e);process.exitCode=1});
