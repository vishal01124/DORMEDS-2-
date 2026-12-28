/* Real approved partner pharmacy discovery. No external maps or SMS provider. */
(() => {
  'use strict';
  const P = DormedsApp.prototype;
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const byId = id => document.getElementById(id);
  const field = (label,name,type='text',extra='') => '<label style="display:block;margin:8px 0">'+label+'<input class="sa-inp-dark" style="display:block;width:100%;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:inherit" name="'+name+'" type="'+type+'" '+extra+'></label>';
  const card = (title,body) => '<section class="card" style="padding:16px;margin:0 0 16px"><h3 style="margin-bottom:10px">'+title+'</h3>'+body+'</section>';
  const validCoords = (lat,lon) => Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
  const validGps = (g,user) => g && g.user===user && validCoords(g.lat,g.lon) && (g.source==='manual'||Date.now()-g.at<15*60*1000);
  // Load the pinned map library only after the user opens manual selection.
  let mapLibrary;
  const loadMap=()=>{
    if(mapLibrary)return mapLibrary;
    const add=(tag,attrs)=>new Promise((resolve,reject)=>{
      const node=document.createElement(tag);Object.assign(node,attrs);
      node.onload=resolve;node.onerror=()=>{node.remove();reject(Error('Map unavailable'));};
      document.head.appendChild(node);
    });
    mapLibrary=Promise.all([
      add('link',{rel:'stylesheet',href:'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',integrity:'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=',crossOrigin:'anonymous'}),
      add('script',{src:'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',integrity:'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=',crossOrigin:'anonymous'})
    ]).then(()=>window.L).catch(error=>{mapLibrary=null;throw error;});
    return mapLibrary;
  };
  const gpsIdentity = a => a.user?.id || (a._guestBrowsing ? 'guest' : null);
  // Public preview only. No profile, order or location data is loaded behind the dialog.
  const gpsGate=signedIn=>`
    <div class="dm-locate">
      <div class="dm-locate-preview" inert aria-hidden="true">
        <header><b>✚ DORMEDS</b><span>My account</span></header>
        <div class="dm-locate-search">⌕　 Search medicines and healthcare services</div>
        <h2>Healthcare services</h2>
        <div class="dm-locate-tiles"><div>Medicine delivery</div><div>Lab tests</div><div>Physiotherapy</div></div>
        <h2>Shop by category</h2>
        <div class="dm-locate-tiles"><div>Personal care</div><div>Nutrition</div><div>First aid</div></div>
      </div>
      <div class="dm-locate-nav" aria-hidden="true" inert><span>Home</span><span>Search</span><span>Orders</span><span>Profile</span></div>
      <div class="dm-locate-overlay">
        <section tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="dm-locate-title" aria-describedby="dm-locate-copy partner-gps-message" class="dm-locate-card">
          <svg aria-hidden="true" width="128" height="106" viewBox="0 0 128 106" fill="none">
            <circle cx="64" cy="52" r="50" fill="#eff6ff"/>
            <circle cx="64" cy="52" r="41" stroke="#bfdbfe" stroke-dasharray="3 5"/>
            <ellipse cx="64" cy="86" rx="26" ry="6" fill="#bfdbfe"/>
            <ellipse cx="64" cy="86" rx="11" ry="3" fill="#93c5fd"/>
            <path d="M64 85C57 78 36 56 36 41a28 28 0 1 1 56 0c0 15-21 37-28 44Z" fill="#2563eb"/>
            <path d="M64 30v22M53 41h22" stroke="white" stroke-width="8" stroke-linecap="round"/>
            <path d="M14 30h10m-5-5v10m84 29h10m-5-5v10" stroke="#60a5fa" stroke-width="3" stroke-linecap="round"/>
            <circle cx="99" cy="19" r="4" fill="#14b8a6"/>
          </svg>
          <h2 id="dm-locate-title">Enable your location</h2>
          <p id="dm-locate-copy">Allow DORMEDS to find nearby pharmacies and show how far away they are.</p>
          <p id="partner-gps-message" role="status"></p>
          <button type="button" id="dm-locate-action" onclick="A.requestPartnerLocation()">
            <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 0v5m0 14v5M0 12h5m14 0h5"/></svg>
            <span id="dm-locate-label">Enable device location</span>
          </button>
          <button type="button" id="dm-locate-manual" onclick="A.openManualLocation()">Select location manually <span aria-hidden="true">→</span></button>
          <details><summary>How to enable location</summary>
            <ol><li>Turn on Location Services in your device settings.</li><li>In browser settings, allow location for this site and enable precise location.</li><li>Return here and try again.</li></ol>
          </details>
          ${signedIn?'<footer><button type="button" onclick="A.logout()">Sign out</button></footer>':''}
        </section>
      </div>
    </div>`;
  const gpsState=(message='',busy=false)=>{
    const status=byId('partner-gps-message'),button=byId('dm-locate-action'),label=byId('dm-locate-label');
    if(status)status.textContent=message;
    if(button)button.disabled=busy;
    if(label)label.textContent=busy?'Finding your location…':message?'Try again':'Enable device location';
  };
  P.ensurePartnerGps=function(app){
    const identity=gpsIdentity(this);
    if(!identity)return false;
    if(validGps(this._partnerGps,identity))return true;
    if(this._partnerGps||this._partnerGpsAttemptUser!==identity){
      this.closeManualLocation();
      this._partnerGps=null;
      this._partnerGpsBusy=false;
      this._partnerGpsToken=(this._partnerGpsToken||0)+1;
    }else if(byId('dm-locate-action')||byId('dm-manual-form'))return false;
    this._partnerGpsAttemptUser=identity;
    app.innerHTML=gpsGate(Boolean(this.user));
    const button=byId('dm-locate-action');
    button?.closest?.('section')?.focus({preventScroll:true});
    if(this._partnerGpsBusy)gpsState('',true);
    // Only request automatically when permission is already granted.
    const token=this._partnerGpsToken;
    navigator.permissions?.query?.({name:'geolocation'}).then(result=>{
      if(token!==this._partnerGpsToken||button!==byId('dm-locate-action')||identity!==gpsIdentity(this))return;
      if(result.state==='granted'&&!this._partnerLocationChanging)this.requestPartnerLocation();
      if(result.state==='denied')gpsState('Location permission denied. Allow location in your browser settings, then try again.');
    }).catch(()=>{ /* The button works without the Permissions API. */ });
    return false;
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
    const say=text=>gpsState(text);
    if(!navigator.geolocation || !window.isSecureContext){say('Location requires a supported browser on HTTPS.');return;}
    this._partnerGpsBusy=true;
    this._partnerGps=null;
    const token=this._partnerGpsToken=(this._partnerGpsToken||0)+1;
    gpsState('',true);
    navigator.geolocation.getCurrentPosition(pos=>{
      if(token!==this._partnerGpsToken)return;
      this._partnerGpsBusy=false;
      if(gpsIdentity(this)!==user || (!this._guestBrowsing&&this.role!=='customer'))return;
      const {latitude,longitude,accuracy}=pos.coords;
      if(!validCoords(latitude,longitude)||!Number.isFinite(accuracy)||accuracy<0||accuracy>2000){say('Location is too approximate. Turn on precise location and try again.');return;}
      this._partnerGps={lat:latitude,lon:longitude,accuracy,at:Date.now(),user,source:'gps'};this._partnerLocationChanging=false;this._dmCareLocation=null;
      this.route();
    },err=>{
      if(token!==this._partnerGpsToken)return;
      this._partnerGpsBusy=false;
      say(err.code===1?'Location permission denied. Open browser site permissions, set Location to Allow, turn on GPS and retry.':'Unable to find your location. Turn on GPS and retry.');
    },{enableHighAccuracy:true,timeout:15000,maximumAge:0});
  };
  P.closeManualLocation=function(){
    this._manualMap?.remove();this._manualMap=null;this._manualMarker=null;
  };
  P.openManualLocation=async function(){
    const user=gpsIdentity(this),card=byId('dm-locate-title')?.closest('section');
    if(!user||!card)return;
    this._partnerGpsToken=(this._partnerGpsToken||0)+1;this._partnerGpsBusy=false;
    const token=this._partnerGpsToken;
    this.closeManualLocation();
    card.classList.add('dm-manual-card');
    card.setAttribute('aria-describedby','dm-manual-copy');
    card.innerHTML=`<button type="button" class="dm-manual-back" onclick="A.backToLocationOptions()">← Back</button>
      <h2 id="dm-locate-title">Select your location</h2>
      <p id="dm-manual-copy">Zoom in and tap your area on the map. We'll find nearby pharmacies and healthcare centres from that pin.</p>
      <div id="dm-manual-map" aria-label="Interactive map"></div>
      <p id="dm-manual-status" role="status">Loading map…</p>
      <form id="dm-manual-form" novalidate onsubmit="event.preventDefault();A.confirmManualLocation(this)">
        <details id="dm-manual-coordinates"><summary>Enter map coordinates instead</summary>
          <p>Find an area or PIN code on <a href="https://www.google.com/maps" target="_blank" rel="noopener noreferrer">Google Maps</a>, then copy the pin's latitude and longitude here.</p>
          <div class="dm-manual-inputs"><label>Latitude<input name="lat" type="number" step="any" min="-90" max="90" inputmode="decimal" required placeholder="23.0000"></label><label>Longitude<input name="lon" type="number" step="any" min="-180" max="180" inputmode="decimal" required placeholder="72.0000"></label></div>
        </details>
        <button class="dm-manual-confirm" type="submit">Confirm location</button>
      </form>
      <p class="dm-manual-privacy">Map provided by OpenStreetMap. Choose your area, not a private address. Your selection is used for nearby search.</p>`;
    card.focus({preventScroll:true});
    const root=byId('dm-manual-map'),form=byId('dm-manual-form'),status=byId('dm-manual-status');
    try{
      const L=await loadMap();
      if(token!==this._partnerGpsToken||root!==byId('dm-manual-map')||gpsIdentity(this)!==user)return;
      if(!L)throw Error('Map unavailable');
      const map=this._manualMap=L.map(root).setView([23.06,72.58],11); // Ahmedabad pilot overview; never selected automatically.
      const layer=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(map);
      status.textContent='Tap the map to choose your location.';
      layer.on('tileerror',()=>{if(root===byId('dm-manual-map')){status.textContent='Some map tiles could not load. You can enter coordinates instead.';byId('dm-manual-coordinates').open=true;}});
      map.on('click',event=>{
        if(root!==byId('dm-manual-map'))return;
        const {lat,lng:lon}=event.latlng;
        if(!validCoords(lat,lon))return;
        form.elements.lat.value=lat.toFixed(6);form.elements.lon.value=lon.toFixed(6);
        if(this._manualMarker)this._manualMarker.setLatLng(event.latlng);else this._manualMarker=L.marker(event.latlng).addTo(map);
        status.textContent='Pin selected. Confirm to continue.';
      });
    }catch{
      if(root===byId('dm-manual-map')){root.hidden=true;byId('dm-manual-coordinates').open=true;status.textContent='Map unavailable. Enter coordinates to continue.';}
    }
  };
  P.backToLocationOptions=function(){
    this.closeManualLocation();this._partnerGpsToken=(this._partnerGpsToken||0)+1;
    const app=byId('app');if(!app)return;
    app.innerHTML=gpsGate(Boolean(this.user));
    byId('dm-locate-title')?.closest('section')?.focus({preventScroll:true});
  };
  P.confirmManualLocation=function(form){
    const user=gpsIdentity(this);
    if(!user||form!==byId('dm-manual-form'))return;
    const latText=String(form.elements.lat.value).trim(),lonText=String(form.elements.lon.value).trim(),lat=Number(latText),lon=Number(lonText);
    if(!latText||!lonText||!validCoords(lat,lon)){
      byId('dm-manual-status').textContent='Select a map pin or enter valid coordinates.';return;
    }
    this.closeManualLocation();
    this._partnerGpsToken=(this._partnerGpsToken||0)+1;this._partnerGpsBusy=false;
    this._partnerGps={lat,lon,at:Date.now(),user,source:'manual'};this._partnerLocationChanging=false;
    this._dmCareLocation=null;
    this.route();
  };
  P.getPartnerLocation=function(){return validGps(this._partnerGps,gpsIdentity(this))?this._partnerGps:null;};
  const logout=P.logout;
  P.logout=function(){this.closeManualLocation();this._partnerGps=null;this._partnerLocationChanging=false;this._partnerGpsBusy=false;this._partnerGpsAttemptUser=null;this._partnerGpsToken=(this._partnerGpsToken||0)+1;return logout.apply(this,arguments);};
  P.partnerFinder=function(medicine=''){
    return card('📍 Nearby partner pharmacies','<p style="font-size:13px">Closest first · normally within 4 km. Search exact medicine name, strength and form for reported stock.</p><form style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0" onsubmit="event.preventDefault();A.findPartnerPharmacies()"><input id="partner-medicine-query" maxlength="200" aria-label="Medicine name" placeholder="Medicine name, strength and form (optional)" value="'+esc(medicine)+'" style="min-width:140px;flex:1;padding:10px;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:inherit"><button class="btn btn-p" type="submit">Find pharmacies</button><button class="btn btn-g" type="button" onclick="A.refreshPartnerLocation()">Change location</button></form><div id="partner-pharmacy-results" role="status" aria-live="polite">Finding nearby pharmacies…</div>');
  };
  P.refreshPartnerLocation=function(){this._partnerLocationChanging=true;this.closeManualLocation();this._dmCareLocation=null;this._partnerGps=null;this._partnerGpsAttemptUser=null;this.route();};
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
      root.innerHTML='<p style="font-size:13px;margin:8px 0">'+esc(status)+(g.source==='manual'?' Using your selected location.':' GPS accuracy ~'+Math.round(g.accuracy)+' m.')+' Distances are straight-line estimates.</p>'+
      (!matched.length?'<p style="color:var(--warning)">'+(medicine?'No open partner reports fresh stock for this exact medicine.':'No confirmed open partner found.')+' Call to confirm; do not assume medicine is unavailable everywhere.</p>':'')+
      (!list.length?'<p>No matching approved partner pharmacies are listed within '+esc(data.radius_km)+' km. Check the selected location; the DORMEDS network may not cover your area yet.</p>':'')+
      list.map(p=>'<article class="ph-opt" style="cursor:default;display:flex;align-items:flex-start;gap:12px;margin:8px 0"><div class="ph-info" style="flex:1"><strong>'+esc(p.name)+'</strong><div>'+esc(p.address)+'</div><small>'+esc(p.distance_km)+' km · '+(p.open_now?'Reported open':'Closed / open status unconfirmed')+'</small>'+(medicine?'<div><small>'+ (p.stock_reported?'Exact stock reported in last 24 hours':'Stock not confirmed')+'</small></div>':'')+'</div><a class="btn btn-g btn-sm" href="tel:'+esc(p.phone)+'">Call</a></article>').join('')+
      '<small>Only approved DORMEDS partners. Open status follows saved business hours or a manual report. Stock reports expire after 24 hours. Confirm directly before travel.</small>';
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

