const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
class DormedsApp {
  viewCustomer(){this.rendered=true;}
  cHome(){return '<div class="c-home">Home</div>';}
  cSearch(){return 'Search';}
  logout(){this.loggedOut=true;}
  route(){this.routed=true;}
  viewDash(){}
}
const status={textContent:''};
const document={getElementById:id=>id==='partner-gps-message'?status:null};
let success, failure, options;
const ctx={DormedsApp,document,window:{isSecureContext:true},navigator:{geolocation:{getCurrentPosition:(s,f,o)=>{success=s;failure=f;options=o;}}},Date,console};
vm.runInNewContext(fs.readFileSync('pharmacy-nearby.js','utf8'),ctx);
const a=new DormedsApp();a.user={id:'customer1'};a.role='customer';
const app={innerHTML:''};
a.viewCustomer(app,'home');
assert.match(app.innerHTML,/Enable your location/);
assert.equal(a.rendered,undefined);
assert.match(app.innerHTML,/aria-modal="true"/);
assert.match(app.innerHTML,/Enable device location/);
assert.equal(options,undefined);
a.requestPartnerLocation();
assert.equal(options.maximumAge,0);
failure({code:1});
assert.match(status.textContent,/permission denied/);
a.requestPartnerLocation();
success({coords:{latitude:23,longitude:72,accuracy:50}});
assert.equal(a.routed,true);
a.viewCustomer(app,'home');
assert.equal(a.rendered,true);
assert.match(a.cHome(),/Nearby partner pharmacies/);
assert.match(a.partnerFinder('<script>'),/&lt;script&gt;/);
a.logout();assert.equal(a._partnerGps,null);
a.rendered=false;a.viewCustomer(app,'home');assert.equal(a.rendered,false);
const sql=fs.readFileSync('supabase/migrations/202612200006_partner_pharmacy_discovery.sql','utf8');
assert.match(sql,/array\[4,8,12,20\]/);
assert.match(sql,/distance_km<=4 or \(x.open_now and \(v_key is null or x.stock_reported\)\)/);
assert.match(sql,/enable row level security/);
assert.match(sql,/u.status='active'/);
assert.match(sql,/interval '24 hours'/);
console.log('Pharmacy GPS gate and migration contract checks passed.');

const guest=new DormedsApp();guest._guestBrowsing=true;
assert.equal(guest.ensurePartnerGps(app),false);
guest.requestPartnerLocation();failure({code:1});assert.match(status.textContent,/permission denied/);
assert.equal(guest.ensurePartnerGps(app),false);
guest.requestPartnerLocation();
success({coords:{latitude:23,longitude:72,accuracy:40}});
assert.equal(guest.ensurePartnerGps(app),true);
assert.equal(guest._partnerGps.user,'guest');
const sql7=fs.readFileSync('supabase/migrations/202612200007_guest_pharmacy_discovery.sql','utf8');
assert.match(sql7,/auth.uid\(\) is not null and public.dormeds_profile_role\(\)/);
assert.match(sql7,/to anon, authenticated/);
assert.doesNotMatch(sql7,/grant (select|insert|update|delete)/i);

