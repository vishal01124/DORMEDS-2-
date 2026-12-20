/* Real approved partner pharmacy discovery. No external maps or SMS provider. */
(() => {
  'use strict';
  const P = DormedsApp.prototype;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const byId = id => document.getElementById(id);
  const field = (label,name,type='text',extra='') => '<label style="display:block;margin:8px 0">'+label+'<input class="sa-inp-dark" style="display:block;width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:inherit" name="'+name+'" type="'+type+'" '+extra+'></label>';
  const card = (title,body) => '<section class="card" style="padding:16px;margin:0 0 16px"><h3 style="margin-bottom:10px">'+title+'</h3>'+body+'</section>';
  const validGps = (g,user) => g && g.user===user && Date.now()-g.at<15*60*1000;
  const gpsIdentity = a => a.user?.id || (a._guestBrowsing ? 'guest' : null);
  P.ensurePartnerGps=function(app){
    const identity=gpsIdentity(this);
    if(!identity)return false;
    if (!validGps(this._partnerGps,identity)) {
      if(this._partnerGps) this._partnerGpsAttemptUser=null;
      this._partnerGps=null;
      app.innerHTML='<div class="login"><div class="login-card"><div class="login-icon">📍</div><h2>Enable your location</h2><p class="login-sub">DORMEDS needs your current location to find pharmacies near you. Allow precise location in your browser and turn on device location.</p><p id="partner-gps-message" role="status"></p><button class="btn btn-p btn-block" onclick="A.requestPartnerLocation()">Allow location / retry</button><button class="btn btn-g btn-block" onclick="location.hash=\'#/portals\'">Staff / other portals</button>'+(this.user?'<button class="btn btn-g btn-block" onclick="A.logout()">Sign out</button>':'')+'<p style="font-size:12px;margin-top:12px">Your coordinates are used for distance search, not saved in your profile.</p></div></div>';
      if (this._partnerGpsAttemptUser!==identity) { this._partnerGpsAttemptUser=identity; this.requestPartnerLocation(); }
      else if (this._partnerGpsBusy) byId('partner-gps-message').textContent='Getting current location…';
      return false;
    }
    return true;
  };
  const viewCustomer=P.viewCustomer;
  P.viewCustomer=function(app,v,p){
    if(!this.ensurePartnerGps(app))return;
    viewCustomer.call(this,app,v,p);
    const target=byId('partner-pharmacy-results');
    if(target) this.findPartnerPharmacies();
  };
  P.requestPartnerLocation=function(){
    if(this._partnerGpsBusy) return;
    const user=gpsIdentity(this);if(!user)return;
    const message=byId('partner-gps-message');
    const say=text=>{const e=byId('partner-gps-message');if(e)e.textContent=text;else this.toast(text,'info');};
    if(!navigator.geolocation || !window.isSecureContext){say('Location requires a supported browser on HTTPS.');return;}
    this._partnerGpsBusy=true;
    this._partnerGps=null;
    const token=this._partnerGpsToken=(this._partnerGpsToken||0)+1;
    if(message)message.textContent='Getting current location…';
    navigator.geolocation.getCurrentPosition(pos=>{
      if(token!==this._partnerGpsToken)return;
      this._partnerGpsBusy=false;
      if(gpsIdentity(this)!==user || (!this._guestBrowsing&&this.role!=='customer'))return;
      const {latitude,longitude,accuracy}=pos.coords;
      if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||!Number.isFinite(accuracy)||accuracy>2000){say('Location is too approximate. Turn on precise location and try again.');return;}
      this._partnerGps={lat:latitude,lon:longitude,accuracy,at:Date.now(),user};
      this.route();
    },err=>{
      if(token!==this._partnerGpsToken)return;
      this._partnerGpsBusy=false;
      say(err.code===1?'Location permission denied. Open browser site permissions, set Location to Allow, turn on GPS and retry.':'Unable to find your location. Turn on GPS and retry.');
    },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  };
  const logout=P.logout;
  P.logout=function(){this._partnerGps=null;this._partnerGpsBusy=false;this._partnerGpsAttemptUser=null;this._partnerGpsToken=(this._partnerGpsToken||0)+1;return logout.apply(this,arguments);};
  P.partnerFinder=function(medicine=''){
    return card('📍 Nearby partner pharmacies','<p style="font-size:13px">Closest first · normally within 4 km. Search exact medicine name, strength and form for reported stock.</p><form style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0" onsubmit="event.preventDefault();A.findPartnerPharmacies()"><input id="partner-medicine-query" maxlength="200" aria-label="Medicine name" placeholder="Medicine name, strength and form (optional)" value="'+esc(medicine)+'" style="min-width:140px;flex:1;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:inherit"><button class="btn btn-p" type="submit">Find pharmacies</button><button class="btn btn-g" type="button" onclick="A.refreshPartnerLocation()">↻ GPS</button></form><div id="partner-pharmacy-results" role="status" aria-live="polite">Finding nearby pharmacies…</div>');
  };
  P.refreshPartnerLocation=function(){this._partnerGps=null;this._partnerGpsAttemptUser=null;this.route();};
  P.findPartnerPharmacies=async function(){
    const root=byId('partner-pharmacy-results'),g=this._partnerGps;
    if(!root)return;
    if(!validGps(g,gpsIdentity(this))){this.refreshPartnerLocation();return;}
    const medicine=byId('partner-medicine-query')?.value.trim()||'';
    const request=this._partnerSearchId=(this._partnerSearchId||0)+1;
    root.textContent='Finding approved nearby pharmacies…';
    try {
      const {data,error}=await window.supabase.rpc('dormeds_find_partner_pharmacies',{p_lat:g.lat,p_lon:g.lon,p_medicine:medicine||null});
      if(root!==byId('partner-pharmacy-results')||request!==this._partnerSearchId||g!==this._partnerGps)return;
      if(error||!data){root.textContent='Partner directory is not available yet. Please retry later.';return;}
      const list=data.pharmacies||[];
      const matched=list.filter(p=>p.open_now&&(!medicine||p.stock_reported));
      const status=data.radius_km===4?'Showing pharmacies within 4 km.':'No '+(medicine?'open pharmacy reporting this exact medicine':'confirmed open pharmacy')+' within 4 km. Search expanded to '+data.radius_km+' km.';
      root.innerHTML='<p style="font-size:13px;margin:8px 0">'+esc(status)+' GPS accuracy ~'+Math.round(g.accuracy)+' m. Distances are straight-line estimates.</p>'+
      (!matched.length?'<p style="color:var(--warning)">'+(medicine?'No open partner reports fresh stock for this exact medicine.':'No confirmed open partner found.')+' Call to confirm; do not assume medicine is unavailable everywhere.</p>':'')+
      (!list.length?'<p>No matching approved partner pharmacies are listed. The DORMEDS partner network may not yet cover your area.</p>':'')+
      list.map(p=>'<article class="ph-opt" style="cursor:default;display:flex;align-items:flex-start;gap:12px;margin:8px 0"><div class="ph-info" style="flex:1"><strong>'+esc(p.name)+'</strong><div>'+esc(p.address)+'</div><small>'+esc(p.distance_km)+' km · '+(p.open_now?'Reported open':'Closed / open status unconfirmed')+'</small>'+(medicine?'<div><small>'+ (p.stock_reported?'Exact stock reported in last 24 hours':'Stock not confirmed')+'</small></div>':'')+'</div><a class="btn btn-g btn-sm" href="tel:'+esc(p.phone)+'">Call</a></article>').join('')+
      '<small>Only approved DORMEDS partners. Open status expires after 12 hours; stock reports expire after 24 hours. Confirm directly before travel.</small>';
    }catch(e){if(root===byId('partner-pharmacy-results')&&request===this._partnerSearchId)root.textContent='Could not load pharmacies. Check your connection and retry.';}
  };
  const home=P.cHome;
  P.cHome=function(){return home.apply(this,arguments).replace('<div class="c-home">','<div class="c-home">'+this.partnerFinder());};
  const search=P.cSearch;
  P.cSearch=function(q){let text='';try{text=decodeURIComponent(q||'');}catch{}return this.partnerFinder(text)+search.apply(this,arguments);};
  // Pharmacy staff: approved account + assigned active partner entry; server verifies all writes.
  const dash=P.viewDash;
  P.viewDash=function(app,role,v,p){
    dash.apply(this,arguments);
    if(role==='pharmacy'&&['home','inventory'].includes(v)){
      const body=app.querySelector('.main-body');
      if(body){body.insertAdjacentHTML('afterbegin',card('Live pharmacy directory & stock','<div id="partner-staff-panel">Loading…</div><p style="font-size:12px">The legacy inventory below is demo-only; only this live panel updates patient search.</p>'));this.loadPartnerStaff();}
    }
  };
  P.loadPartnerStaff=async function(){
    const root=byId('partner-staff-panel');if(!root)return;
    const {data:p,error}=await window.supabase.from('partner_pharmacies').select('id,name,active,is_open,open_until').eq('owner_user_id',this.user.id).maybeSingle();
    if(root!==byId('partner-staff-panel'))return;
    if(error||!p||!p.active){root.textContent='Ask Super Admin to add and activate your partner pharmacy.';return;}
    const {data:stock,error:stockError}=await window.supabase.from('partner_pharmacy_stock').select('medicine_name,quantity,updated_at').eq('pharmacy_id',p.id).order('medicine_name');
    if(root!==byId('partner-staff-panel'))return;
    root.innerHTML='<h4>'+esc(p.name)+'</h4><p>'+(p.is_open&&Date.parse(p.open_until)>Date.now()?'Reported open':'Not reported open')+'</p><button class="btn btn-p btn-sm" onclick="A.setPartnerOpen(true)">Mark open for 12 hours</button> <button class="btn btn-g btn-sm" onclick="A.setPartnerOpen(false)">Mark closed</button><form onsubmit="event.preventDefault();A.savePartnerStock(this)" style="margin-top:12px">'+field('Exact medicine name + strength + form','medicine','text','required maxlength="200"')+field('Available quantity (0 if unavailable)','quantity','number','required min="0" max="2147483647" step="1"')+'<button class="btn btn-p">Update live stock</button></form><div style="margin-top:12px">'+(stockError?'Could not load stock.':(stock||[]).map(s=>'<p>'+esc(s.medicine_name)+' — '+esc(s.quantity)+' · '+esc(new Date(s.updated_at).toLocaleString())+'</p>').join('')||'No live stock reports.')+'</div>';
  };
  P.setPartnerOpen=async function(open){const {error}=await window.supabase.rpc('dormeds_partner_set_open',{p_open:open});this.toast(error?'Could not update status':'Opening status saved',error?'error':'success');await this.loadPartnerStaff();};
  P.savePartnerStock=async function(form){const f=new FormData(form);const {error}=await window.supabase.rpc('dormeds_partner_set_stock',{p_name:String(f.get('medicine')).trim(),p_quantity:Number(f.get('quantity'))});this.toast(error?'Stock update failed':'Live stock saved',error?'error':'success');if(!error)await this.loadPartnerStaff();};
  const owner=P.saAccessManagement;
  P.saAccessManagement=async function(){
    const old=await owner.apply(this,arguments);
    const {data:staff,error}=await window.supabase.from('user_profiles').select('user_id,full_name').eq('role','pharmacy').eq('status','active');
    const {data:partners,error:partnerError}=await window.supabase.from('partner_pharmacies').select('owner_user_id,name,address,phone,latitude,longitude,active');
    if(error||partnerError)return old+card('Partner pharmacies','Directory unavailable. Review and apply migration 006 first.');
    return old+card('Approved partner pharmacies','<p>Verify pharmacy licence and public contact details before activation. Select an approved staff account to add or update its pharmacy.</p><form id="partner-owner-form" onsubmit="event.preventDefault();A.savePartnerDirectory(this)"><label>Approved pharmacy staff<select name="staff" class="sa-inp-dark" required style="width:100%" onchange="A.fillPartnerDirectory(this.form)"><option value="">Select staff</option>'+ (staff||[]).map(u=>'<option value="'+esc(u.user_id)+'">'+esc(u.full_name||u.user_id)+'</option>').join('')+'</select></label>'+field('Pharmacy name','name','text','required maxlength="160"')+field('Public pharmacy address','address','text','required maxlength="500"')+field('Public contact number','phone','tel','required pattern="[+]?[0-9]{10,15}"')+field('Latitude','latitude','number','required min="-90" max="90" step="any"')+field('Longitude','longitude','number','required min="-180" max="180" step="any"')+'<label><input type="checkbox" name="active"> Verified and active</label><br><button class="btn btn-p" style="margin-top:12px">Save partner pharmacy</button></form><p style="margin-top:10px">'+esc((partners||[]).length)+' registered pharmacies</p>');
  };
  P.fillPartnerDirectory=async function(form){
    const id=form.elements.staff.value;
    for(const key of ['name','address','phone','latitude','longitude'])form.elements[key].value='';
    form.elements.active.checked=false;if(!id)return;
    const {data,error}=await window.supabase.from('partner_pharmacies').select('name,address,phone,latitude,longitude,active').eq('owner_user_id',id).maybeSingle();
    if(!form.isConnected||form.elements.staff.value!==id)return;
    if(error){this.toast('Could not load partner','error');return;}
    if(data){for(const key of ['name','address','phone','latitude','longitude'])form.elements[key].value=data[key];form.elements.active.checked=data.active;}
  };
  P.savePartnerDirectory=async function(form){
    const f=new FormData(form);
    const {error}=await window.supabase.from('partner_pharmacies').upsert({owner_user_id:f.get('staff'),name:String(f.get('name')).trim(),address:String(f.get('address')).trim(),phone:String(f.get('phone')).trim(),latitude:Number(f.get('latitude')),longitude:Number(f.get('longitude')),active:f.has('active')},{onConflict:'owner_user_id'});
    this.toast(error?'Partner save failed':'Partner directory saved',error?'error':'success');
    if(!error)await this.viewSuperAdminPanel(byId('app'),'access');
  };
})();
