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
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table public.user_profiles(user_id uuid primary key,role text,status text,full_name text,phone text,contact_phone text,partner_removed_at timestamptz,admin_role text);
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
insert into auth.users values ${Object.values(ids).map(x=>"('"+x+"')").join(',')};
insert into user_profiles(user_id,role,status,full_name,phone,admin_role) values ${Object.entries(ids).map(([k,v])=>"('"+v+"','"+(k.startsWith('rider')||k==='other'?'delivery':k==='pharmacy'?'pharmacy':k==='counsellor'?'admin':'customer')+"','active','"+k+"','9000000000',"+(k==='counsellor'?"'counsellor'":"null")+")").join(',')};
insert into partner_pharmacies values ('${ph}','${ids.pharmacy}','Synthetic Pharmacy',23.0,72.0,true,null);
insert into medicine_order_requests values ('${order}','${ids.customer}','${ph}','Synthetic Pharmacy','Synthetic address','9000000000',100,'synthetic-rx',true,now(),'accepted','pending');
`);
await db.exec(fs.readFileSync(process.env.MIGRATION||__dirname+'/202612300027_delivery_dispatch.sql','utf8'));
const call=async(who,action,id=order,data={})=>{await db.exec("reset role;select set_config('request.jwt.claim.sub','"+ids[who]+"',false);set role authenticated");return (await db.query('select public.dormeds_dispatch($1,$2,$3) as result',[action,id,JSON.stringify(data)])).rows[0].result;};
const fail=async(...args)=>assert.rejects(()=>call(...args));
await fail('outsider','view');await fail('rider','dispatch',order,{});
await call('customer','pin',order,{lat:23.01,lon:72.01});
await call('pharmacy','prepare');
await fail('pharmacy','dispatch',order,{stock:true});
await call('pharmacy','dispatch',order,{stock:true,rx:true,sealed:true,details:true});
assert.equal((await call('customer','view')).state,'searching');
for(const who of ['rider','rider2'])await call(who,'location',null,{online:true,lat:23.001,lon:72.001});
for(const who of ['rider','rider2']){
 await db.exec('reset role;set role service_role');
 const list=(await db.query('select public.dormeds_dispatch_route_inputs($1) as result',[ids[who]])).rows[0].result;
 assert.equal(list.length,1);
 await db.query('select public.dormeds_dispatch_route_quote($1,$2,$3,$4,$5,$6,$7)',[ids[who],order,list[0].generation,list[0].seen,1.5,3.5,20]);
}
let home=await call('rider','rider_home',null);assert.equal(home.offers[0].earnings,75);assert.ok(!JSON.stringify(home.offers).includes('Synthetic address'));
await call('rider','accept');await fail('rider2','accept');
let pickup=(await call('pharmacy','view')).otp,delivery=(await call('customer','view')).otp;assert.match(pickup,/^\d{6}$/);assert.match(delivery,/^\d{6}$/);assert.notEqual(pickup,delivery);
await fail('rider','view');await fail('outsider','view');
await db.exec("reset role;set role authenticated");await assert.rejects(()=>db.query('select * from dormeds_dispatch.codes'));await assert.rejects(()=>db.query('select public.dormeds_dispatch_route_inputs($1)',[ids.rider]));
await call('rider','reassign');
assert.equal((await call('customer','view')).state,'searching');
await db.exec('reset role;update dormeds_dispatch.riders set quote_at=null');
await db.exec('set role service_role');
let list=(await db.query('select public.dormeds_dispatch_route_inputs($1) as result',[ids.rider2])).rows[0].result;
await db.query('select public.dormeds_dispatch_route_quote($1,$2,$3,$4,$5,$6,$7)',[ids.rider2,order,list[0].generation,list[0].seen,1.5,3.5,20]);
await call('rider2','accept');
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
home=await call('rider2','rider_home',null);assert.equal(home.earnings.pending,75);assert.equal(home.jobs[0].address,null);assert.equal(home.jobs[0].drop_lat,null);
await call('owner','paid');home=await call('rider2','rider_home',null);assert.equal(home.earnings.paid,75);
await db.exec('reset role');assert.equal((await db.query("select payment_status from public.medicine_order_requests")).rows[0].payment_status,'paid');assert.equal((await db.query("select count(*)::int n from public.user_notifications where title='Counselling requested'")).rows[0].n,1);
if(real){
 const second='10000000-0000-4000-8000-000000000002';
 await db.exec(`reset role;insert into medicine_order_requests values ('${second}','${ids.customer}','${ph}','Synthetic Pharmacy','Synthetic address','9000000000',100,null,false,now(),'accepted','pending',23.01,72.01);update dormeds_dispatch.riders set quote_at=null`);
 await call('pharmacy','prepare',second);await call('pharmacy','dispatch',second,{stock:true,rx:true,sealed:true,details:true});
 for(const who of ['rider','rider2']){
  await call(who,'location',null,{online:true,lat:23.001,lon:72.001});
  await db.exec('reset role;set role service_role');
  const x=(await db.query('select public.dormeds_dispatch_route_inputs($1) as result',[ids[who]])).rows[0].result.find(x=>x.order_id===second);
  assert.ok(x);await db.query('select public.dormeds_dispatch_route_quote($1,$2,$3,$4,$5,$6,$7)',[ids[who],second,x.generation,x.seen,1.5,3.5,20]);
 }
 const race=await Promise.allSettled(['rider','rider2'].map(async who=>{
  const c=await pool.connect();try{await c.query("select set_config('request.jwt.claim.sub',$1,false)",[ids[who]]);await c.query('set role authenticated');return await c.query("select public.dormeds_dispatch('accept',$1,'{}')",[second]);}finally{await c.query('reset role');c.release();}
 }));
 assert.equal(race.filter(x=>x.status==='fulfilled').length,1);
 console.log('PASS: true simultaneous rider acceptance on PostgreSQL with real pgcrypto');
}
await db.close();console.log('PASS: synthetic DB role isolation, dispatch, route quotes, first assignment, reassignment, distinct OTP, wrong/expired/reused OTP, COD, Rx, counselling and payout.');
})().catch(e=>{console.error(e);process.exitCode=1});
