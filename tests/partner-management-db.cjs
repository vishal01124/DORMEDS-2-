/* Isolated PostgreSQL via PGlite; no production writes.
   NODE_PATH=/tmp/dormeds-partner-test/node_modules node tests/partner-management-db.cjs */
const {PGlite}=require('@electric-sql/pglite'),fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite(),id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const owner=id(1),app=id(2),other=id(3),pharm=id(4),centre=id(5),unverified=id(6),lab=id(7),legacy=id(8),pharmacyId=id(40),physioId=id(50),labId=id(70);
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz);
 create table public.app_admins(user_id uuid,role text);
 create table public.user_profiles(user_id uuid primary key references auth.users,role text,status text,admin_role text,centre_id uuid,updated_at timestamptz default now());
 create table public.service_centres(id uuid primary key,category text,name text,auth_user_id uuid,subscription_status text,subscription_end date);
 create table public.physio_bookings(customer_id uuid,centre_id uuid references public.service_centres);
 create table public.lab_bookings(customer_id uuid,centre_id uuid references public.service_centres);
 create table public.lab_reports(id uuid,centre_id uuid references public.service_centres);
 create table public.centre_registration_requests(id uuid,applicant_user_id uuid,email text,status text,centre_id uuid,reviewed_at timestamptz);
 create table public.pharmacy_registration_requests(applicant_user_id uuid,email text,status text);
 create function public.dormeds_is_owner() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.app_admins where user_id=auth.uid() and role='owner')$$;
 create function public.dormeds_profile_role() returns text language sql stable security definer set search_path='' as $$select role from public.user_profiles where user_id=auth.uid() and status='active'$$;
 create function public.dormeds_approve_google_staff(text,text,text,uuid) returns uuid language sql as $$select null::uuid$$;
 grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
 alter table public.service_centres enable row level security;
 grant select on public.service_centres to anon,authenticated;
 create policy public_centre_listing on public.service_centres for select using (subscription_status='active' and subscription_end>=current_date or auth_user_id=auth.uid() or public.dormeds_is_owner());
 `);
 const q=async(sql,params=[])=> (await db.query(sql,params)).rows;
 const set=async(uid,role='authenticated')=>{await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[uid||'']);await db.exec('set role '+role)};
 const reset=()=>db.exec('reset role');
 for(const [uid,role,verified,cid] of [[owner,'customer',true,null],[app,'customer',true,null],[other,'customer',true,null],[pharm,'pharmacy',true,null],[centre,'service_centre',true,physioId],[unverified,'customer',false,null],[lab,'service_centre',true,labId],[legacy,'delivery',true,null]]){
  await q('insert into auth.users values ($1,$2,case when $3 then now() else null end)',[uid,uid+'@example.test',verified]);
  await q("insert into user_profiles(user_id,role,status,centre_id) values($1,$2,'active',$3)",[uid,role,cid]);
 }
 await q("insert into app_admins values($1,'owner')",[owner]);
 await q("insert into service_centres values($1,'physio','Physio',$2,'active','2099-01-01'),($3,'lab','Lab',$4,'active','2099-01-01')",[physioId,centre,labId,lab]);
 await q("insert into physio_bookings values($1,$2)",[other,physioId]);
 await q("insert into lab_bookings values($1,$2)",[centre,labId]);
 await q("insert into lab_reports values($1,$2)",[id(90),labId]);
 for(const f of ['202612200006_partner_pharmacy_discovery.sql','202612200007_guest_pharmacy_discovery.sql','202612200013_staff_email.sql','202612270017_pharmacy_price_comparison.sql','202612270019_partner_management.sql'])await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 await q("insert into partner_pharmacies(id,owner_user_id,name,address,phone,latitude,longitude,active,is_open,open_until) values($1,$2,'Pharmacy','Test','9876543210',23,72,true,true,now()+interval '1 hour')",[pharmacyId,pharm]);
 await q("insert into partner_pharmacy_stock(pharmacy_id,medicine_name,quantity,selling_price,pack_label,price_updated_at) values($1,'Test medicine',5,50,'10 tablets',now())",[pharmacyId]);
 const apply=async()=> (await q("select public.dormeds_delivery_apply('Test Partner','9876543210','Ahmedabad') id"))[0].id;
 const review=(rid,yes)=>q('select public.dormeds_review_delivery_request($1,$2)',[rid,yes]);
 const remove=(kind,pid)=>q('select public.dormeds_remove_partner($1,$2) result',[kind,pid]);
 const nearby=async()=> (await q("select public.dormeds_find_partner_pharmacies(23,72,null) result"))[0].result.pharmacies;
 const compare=async()=> (await q("select public.dormeds_compare_medicine_pharmacies(23,72,'Test medicine') result"))[0].result.pharmacies;
 await set(null,'anon');await assert.rejects(apply,/permission denied/);await assert.rejects(remove('lab',labId),/permission denied/);assert.equal((await nearby()).length,1);assert.equal((await compare()).length,1);assert.equal((await q('select * from service_centres')).length,2);
 await set(unverified);await assert.rejects(apply,/Verify email/);
 await set(other);await assert.rejects(apply,/dedicated delivery email/);
 await set(app);const rid=await apply();assert.equal(await apply(),rid);assert.equal((await q('select * from delivery_registration_requests')).length,1);await assert.rejects(review(rid,true),/Super Admin/);await assert.rejects(remove('pharmacy',pharmacyId),/Super Admin/);
 await set(other);assert.equal((await q('select * from delivery_registration_requests')).length,0);await assert.rejects(q("update delivery_registration_requests set status='approved'"),/permission denied/);
 await set(owner);assert.equal((await q('select * from delivery_registration_requests')).length,1);await review(rid,true);
 await reset();assert.equal((await q('select role from user_profiles where user_id=$1',[app]))[0].role,'delivery');
 await set(owner);await assert.rejects(remove('physio',labId),/category/);await remove('pharmacy',pharmacyId);await remove('physio',physioId);await remove('lab',labId);await remove('delivery',app);await remove('delivery',legacy);
 await set(null,'anon');assert.equal((await nearby()).length,0);assert.equal((await compare()).length,0);assert.equal((await q('select * from service_centres')).length,0);
 await reset();assert.equal((await q('select status from delivery_registration_requests where id=$1',[rid]))[0].status,'removed');
 assert.equal((await q('select role,status from user_profiles where user_id=$1',[centre]))[0].role,'customer');
 assert.equal((await q('select status from user_profiles where user_id=$1',[app]))[0].status,'disabled');
 assert.equal((await q('select * from lab_bookings')).length,1);assert.equal((await q('select * from physio_bookings')).length,1);assert.equal((await q('select * from lab_reports')).length,1);assert.equal((await q('select * from partner_pharmacy_stock')).length,1);
 await assert.rejects(q('update partner_pharmacies set active=true where id=$1',[pharmacyId]),/pharmacy_removed_inactive/);
 await assert.rejects(q("update service_centres set subscription_status='active' where id=$1",[labId]),/centre_removed_inactive/);
 await assert.rejects(q("update user_profiles set status='active' where user_id=$1",[app]),/removed_staff_disabled/);
 await db.close();console.log('Database: owner-only requests, verified email, RLS, category isolation, pharmacy discovery + price comparison removal, centre visibility, revocation and retained history passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
