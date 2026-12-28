/* Isolated PGlite regression test; no production credentials or Supabase project required. */
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite(),uid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const [patient,other,pharmacist,otherPharmacist,owner,pharmacy,otherPharmacy,order,rxOrder]=[1,2,3,4,5,6,7,8,9].map(uid);
 await db.exec(`
 create role anon; create role authenticated;
 create schema auth; create schema storage;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table auth.users(id uuid primary key);
 create table user_profiles(user_id uuid primary key,role text,status text);
 create table app_admins(user_id uuid,role text);
 create function public.dormeds_profile_role() returns text language sql stable security definer set search_path='' as $$select role from public.user_profiles where user_id=auth.uid() and status='active'$$;
 create function public.dormeds_is_owner() returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.app_admins where user_id=auth.uid() and role='owner')$$;
 create table partner_pharmacies(id uuid primary key,owner_user_id uuid,name text,active boolean,removed_at timestamptz);
 grant select on partner_pharmacies to authenticated;
 create table partner_pharmacy_stock(pharmacy_id uuid,medicine_name text,medicine_key text,quantity integer,updated_at timestamptz,selling_price numeric(12,2),pack_label text,price_updated_at timestamptz,primary key(pharmacy_id,medicine_key));
 create table user_notifications(user_id uuid,title text,body text);
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 alter table storage.objects enable row level security;
 grant usage on schema auth,storage to anon,authenticated;
 grant select,insert,update,delete on storage.objects to anon,authenticated;
 -- Broad pre-existing policy: restrictive guards must still protect the new bucket.
 create policy test_existing_broad on storage.objects for all to authenticated using(true) with check(true);
 `);
 const q=async(sql,args=[])=>(await db.query(sql,args)).rows;
 const as=async(id,role='authenticated')=>{await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);await db.exec('set role '+role);};
 const admin=()=>db.exec('reset role');
 for(const [id,role] of [[patient,'customer'],[other,'customer'],[pharmacist,'pharmacy'],[otherPharmacist,'pharmacy'],[owner,'customer']]){
  await q('insert into auth.users values($1)',[id]);await q("insert into user_profiles values($1,$2,'active')",[id,role]);
 }
 await q("insert into app_admins values($1,'owner')",[owner]);
 await q("insert into partner_pharmacies values($1,$2,'Test Pharmacy',true,null),($3,$4,'Other Pharmacy',true,null)",[pharmacy,pharmacist,otherPharmacy,otherPharmacist]);
 await q("insert into partner_pharmacy_stock values($1,'Test item A','test item a',5,now(),25,'strip',now()),($1,'Test item B','test item b',3,now(),12,'bottle',now())",[pharmacy]);
 await db.exec(fs.readFileSync('supabase/migrations/202612280021_secure_medicine_requests.sql','utf8'));
 const items=[{name:'Test item A',qty:2},{name:'Test item B',qty:1}];
 const submit=(id=order,list=items,rx=null)=>q('select dormeds_submit_medicine_request($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',[id,pharmacy,'Test patient','9876543210','Test address',JSON.stringify(list),rx,'']);
 const review=(id=order,action='accept',list=[],checked=true,rxRequired=false,rxVerified=false)=>q('select dormeds_review_medicine_request($1,$2,$3::jsonb,$4,$5,$6,$7)',[id,action,JSON.stringify(list),checked,rxRequired,rxVerified,'']);
 const decide=(id,action,list)=>q('select dormeds_customer_medicine_decision($1,$2,$3::jsonb)',[id,action,JSON.stringify(list)]);
 const orders=()=>q('select * from medicine_order_requests order by created_at');
 await as(null,'anon');await assert.rejects(submit(),/permission denied/);
 await as(patient);await assert.rejects(submit(order,[{name:'Test item A',qty:99}]),/stock/);
 await submit();await submit();let [r]=await orders();assert.equal(r.status,'quoted');assert.equal(Number(r.subtotal),62);assert.equal((await orders()).length,1);
 await assert.rejects(q("update medicine_order_requests set status='accepted'"),/permission denied/);
 await assert.rejects(review(),/Active pharmacy/);
 await as(other);assert.equal((await orders()).length,0);await assert.rejects(decide(order,'confirm',r.items),/not available/);
 await as(otherPharmacist);assert.equal((await orders()).length,0);await assert.rejects(review(),/not available/);
 await as(pharmacist);await assert.rejects(review(),/Confirm medicine list/);
 await as(patient);await assert.rejects(decide(order,'confirm',[]),/changed/);await decide(order,'confirm',r.items);
 await as(pharmacist);await assert.rejects(review(order,'accept',[],false),/review/);await assert.rejects(review(order,'accept',[],true,true,false),/valid prescription/);
 await review();assert.equal((await orders())[0].status,'accepted');await assert.rejects(review(),/already/);
 await admin();assert.equal((await q('select quantity from partner_pharmacy_stock where medicine_key=\'test item a\''))[0].quantity,3);
 const path=patient+'/'+rxOrder+'.pdf';
 await as(other);await assert.rejects(q("insert into storage.objects values('dormeds-medicine-prescriptions',$1)",[path]),/row-level security/);
 await as(patient);await q("insert into storage.objects values('dormeds-medicine-prescriptions',$1)",[path]);await submit(rxOrder,[],path);
 assert.equal((await q('select * from storage.objects')).length,1);
 assert.equal((await q('delete from storage.objects returning name')).length,0);
 await as(otherPharmacist);assert.equal((await q('select * from storage.objects')).length,0);
 await as(pharmacist);assert.equal((await q('select * from storage.objects')).length,1);await review(rxOrder,'quote',items);
 await as(patient);r=(await orders()).find(x=>x.id===rxOrder);await decide(rxOrder,'confirm',r.items);
 await as(pharmacist);await assert.rejects(review(rxOrder),/valid prescription/);await review(rxOrder,'accept',[],true,true,true);
 await as(owner);assert.equal((await orders()).length,2);
 await admin();await q('update partner_pharmacies set active=false where id=$1',[pharmacy]);await as(pharmacist);assert.equal((await orders()).length,0);assert.equal((await q('select * from storage.objects')).length,0);
 await db.close();console.log('Medicine requests DB: quote, confirmation, accept, inventory decrement, retry, private Rx, role isolation and suspension passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
