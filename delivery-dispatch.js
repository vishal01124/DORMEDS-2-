/* Real delivery management. No local/demo orders or OTPs. */
(()=>{
'use strict';
const P=DormedsApp.prototype, sb=()=>window.supabase, by=id=>document.getElementById(id);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cash=n=>'₹'+Number(n||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const km=n=>Number(n||0).toFixed(2)+' km';
const title=s=>({searching:'Ready to Dispatch · Searching for Rider',assigned:'Rider Assigned',en_route:'Rider En Route to Pharmacy',out_for_delivery:'Pickup Verified · Out for Delivery',physical_verification:'Pending Physical Verification',completed:'Delivered / Completed',preparing:'Preparing Order'})[s]||String(s||'').replaceAll('_',' ');
const panel=(h,b)=>'<section class="card" style="padding:16px;margin:12px 0;display:grid;gap:10px"><h3>'+esc(h)+'</h3>'+b+'</section>';
const btn=(label,action,id='',kind='p')=>'<button type="button" class="btn btn-'+kind+'" data-dd-action="'+esc(action)+'" data-dd-id="'+esc(id)+'">'+esc(label)+'</button>';
const check=(name,label)=>'<label><input type="checkbox" name="'+name+'"> '+esc(label)+'</label>';
const maps=(lat,lon,nav=true)=>Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))&&lat!=null&&lon!=null?'https://www.google.com/maps/'+(nav?'dir/?api=1&travelmode=driving&destination=':'search/?api=1&query=')+encodeURIComponent(lat+','+lon):'';
const link=(text,lat,lon,nav=true)=>maps(lat,lon,nav)?'<a class="btn btn-g" target="_blank" rel="noopener noreferrer" href="'+esc(maps(lat,lon,nav))+'">'+esc(text)+'</a>':'';
const coords=(lat,lon)=>lat!==''&&lon!==''&&lat!=null&&lon!=null&&Number.isFinite(Number(lat))&&Number.isFinite(Number(lon))&&Math.abs(Number(lat))<=90&&Math.abs(Number(lon))<=180;
const rpc=async(action,id=null,data={})=>{const r=await sb().rpc('dormeds_dispatch',{p_action:action,p_order:id,p_data:data});if(r.error)throw r.error;return r.data;};
const msg=e=>e?.code==='PGRST202'?'Delivery update is not deployed yet.':e?.message||'Unable to complete action.';
const current=a=>a.user?.id;
function gps(){return new Promise((resolve,reject)=>{if(!navigator.geolocation)return reject(new Error('GPS unavailable'));navigator.geolocation.getCurrentPosition(p=>resolve({lat:p.coords.latitude,lon:p.coords.longitude}),()=>reject(new Error('Location unavailable. Enable GPS and retry.')),{enableHighAccuracy:true,maximumAge:15000,timeout:15000});});}
P.dispatchCheckoutGPS=async function(form){const who=current(this);try{const p=await gps();if(current(this)!==who||!form.isConnected)return;form.elements.delivery_lat.value=p.lat;form.elements.delivery_lon.value=p.lon;form.elements.delivery_consent.checked=false;}catch(e){this.toast(msg(e),'error');}};
P.dispatchPinHTML=function(){return '<div style="display:grid;gap:8px"><h4>Confirm delivery location</h4><p>Use GPS at the delivery address or enter the coordinates from a Google Maps pin. The location is fixed to this order.</p>'+ '<button class="btn btn-g" type="button" onclick="A.dispatchCheckoutGPS(this.form)">Use current GPS</button><label>Latitude<input class="inp" name="delivery_lat" type="number" step="any" min="-90" max="90" required></label><label>Longitude<input class="inp" name="delivery_lon" type="number" step="any" min="-180" max="180" required></label>'+check('delivery_consent','I confirm this pin for internal DORMEDS GPS distance calculation and sharing with the assigned rider only.')+'</div>';};
P.dispatchCardHTML=function(r,i){return ['accepted','pending','quoted','cancelled'].includes(r.status)?'<div data-dd-card="'+i+'" role="status">Loading delivery status…</div>':'';};
P.loadDispatchCards=async function(staff){
 const state=this._liveRows,who=current(this);if(!state||state.who!==who)return;
 await Promise.all(state.rows.map(async(r,i)=>{
  const node=state.root.querySelector('[data-dd-card="'+i+'"]');if(!node||node.contains(document.activeElement))return;
  try{const d=await rpc('view',r.id);if(!node.isConnected||current(this)!==who||node.contains(document.activeElement))return;
   let h='<p><strong>'+esc(title(d.state))+'</strong></p>';
   if(d.cod_received!=null)h+='<p>COD collected: '+cash(d.cod_received)+'</p>';
   if(d.failure_reason)h+='<p>'+esc(d.failure_reason)+'</p>';
   if(!staff&&!d.pin_set&&['pending','quoted','accepted','preparing'].includes(d.state)){h+='<div data-dd-form><p>Confirm destination pin for this order.</p><label>Latitude (Google Maps pin)<input class="inp" name="lat" type="number" step="any"></label><label>Longitude<input class="inp" name="lon" type="number" step="any"></label>'+check('consent','I confirm this pin for internal DORMEDS distance calculation and assigned delivery.')+btn('Use GPS','pin_gps',r.id,'g')+btn('Save delivery pin','pin',r.id)+'</div>';}
   if(staff&&d.state==='accepted')h+=btn('Preparing Order','prepare',r.id);
   if(staff&&d.state==='preparing')h+='<div data-dd-form>'+check('stock','Medicines available')+check('rx','Prescription checked where applicable')+check('sealed','Package sealed')+check('details','Order details confirmed')+btn('Ready to Dispatch','dispatch',r.id)+'</div>';
   if(d.otp)h+='<div style="padding:12px;border:1px solid var(--border);border-radius:8px"><p>'+ (staff?'Pharmacy pickup OTP':'Customer delivery OTP')+'</p><strong style="font-size:26px;letter-spacing:4px">'+esc(d.otp)+'</strong><p>Share only when the rider is present. Expires '+esc(new Date(d.otp_expiry).toLocaleString('en-IN'))+'</p></div>';
   else if(d.otp_expiry)h+='<p>OTP expired or locked. Contact Super Admin.</p>';
   if(d.rider)h+='<p>Rider: '+esc(d.rider.name)+' · '+esc(d.rider.phone||'')+'</p><p>'+ (d.distance_basis==='gps_drop'?'ETA not calculated from straight-line GPS distance.':d.eta!=null?'Previous road estimate: '+esc(d.eta)+' min':'') +'</p>'+link('View recent rider location',d.rider.lat,d.rider.lon,false);
   node.innerHTML=h;node.onclick=e=>this.dispatchClick(e,node,()=>this.loadDispatchCards(staff));
  }catch(e){if(node.isConnected&&who===current(this))node.textContent=msg(e);}
 }));
};
P.dispatchClick=async function(e,root,refresh){
 const b=e.target.closest('button[data-dd-action]');if(!b||!root.contains(b)||b.disabled)return;
 const action=b.dataset.ddAction,id=b.dataset.ddId||null,form=b.closest('[data-dd-form]')||root,who=current(this);
 const field=n=>form.querySelector('[name="'+n+'"]'), data={};
 b.disabled=true;
 try{
  if(action==='pin_gps'){const p=await gps();if(current(this)!==who||!root.isConnected)return;field('lat').value=p.lat;field('lon').value=p.lon;field('consent').checked=false;return;}
  if(action==='pin'||action==='pharmacy_pin'){if(!coords(field('lat').value,field('lon').value)||!field('consent').checked)throw new Error('Confirm coordinates and consent.');data.lat=Number(field('lat').value);data.lon=Number(field('lon').value);}
  for(const n of ['stock','rx','sealed','details','collected','address','handover','cod','physical'])if(field(n))data[n]=field(n).checked;
  if(field('otp'))data.otp=field('otp').value.trim();
  if(field('counselling')){if(!field('counselling').value)throw new Error('Select counselling Yes or No.');data.counselling=field('counselling').value==='yes';}
  if(action==='settings')for(const n of ['rate','minimum','radius','otp_minutes','attempts'])data[n]=Number(field(n).value);
  if(['cancel','failure'].includes(action)){data.reason=window.prompt('Enter reason (package and stock reconciliation must be handled separately)');if(!data.reason)return;}
  if(action==='accept'){if(!b.dataset.earnings||!Number.isFinite(Number(b.dataset.earnings)))throw Error('Refresh offers.');data.expected_earnings=b.dataset.earnings;if(!window.confirm('Accept delivery for '+cash(data.expected_earnings)+'? Payout is based on pharmacy-to-customer GPS distance only.'))return;}
  else if(['paid','reassign','cancel','failure','renew'].includes(action)&&!window.confirm('Confirm '+action+'?'))return;
  if(action==='online'){if(!window.confirm('Go on duty? DORMEDS uses GPS while on duty for delivery discovery and shares recent location with the assigned customer.'))return;await this.startDispatchGPS();await refresh();return;}
  if(action==='offline'){await this.offlineDispatchGPS();await refresh();return;}
  if(action==='audit'){const d=await rpc('view',id);if(current(this)===who&&root.isConnected){const out=document.createElement('div');out.textContent=(d.events||[]).map(x=>new Date(x.at).toLocaleString('en-IN')+' — '+x.action+' '+(x.detail||'')).join(' | ');b.after(out);}return;}
  const res=await rpc(action,id,data);
  if(current(this)!==who)return;
  this.toast(res.ok===false?res.message:'Saved',res.ok===false?'error':'success');b.blur();await refresh();
 }catch(e){if(current(this)===who)this.toast(msg(e),'error');}finally{b.disabled=false;}
};
// Generation tokens prevent a delayed GPS request from reviving an offline or signed-out rider.
P.stopDispatchGPS=function(){
 this._ddGeneration=(this._ddGeneration||0)+1;
 if(this._ddWatch!=null)navigator.geolocation.clearWatch(this._ddWatch);
 if(this._ddTimer)clearInterval(this._ddTimer);
 this._ddWatch=null;this._ddTimer=null;this._ddPosition=null;
};
P.dispatchLocationWrite=function(who,generation,payload){
 const run=async()=>{
  if(current(this)!==who||this._ddGeneration!==generation)return false;
  await rpc('location',null,payload);return true;
 };
 const task=(this._ddLocationTail||Promise.resolve()).catch(()=>{}).then(run);
 this._ddLocationTail=task.catch(()=>{});
 return task;
};
P.offlineDispatchGPS=async function(){
 const who=current(this);this.stopDispatchGPS();
 if(who)await this.dispatchLocationWrite(who,this._ddGeneration,{online:false});
};
P.startDispatchGPS=async function(){
 const who=current(this);this.stopDispatchGPS();const generation=this._ddGeneration;
 const active=()=>current(this)===who&&this.user?.role==='delivery'&&this._ddGeneration===generation;
 const p=await gps();if(!active())return;
 if(!await this.dispatchLocationWrite(who,generation,{...p,online:true})||!active())return;
 this._ddPosition={...p,at:Date.now()};
 this._ddWatch=navigator.geolocation.watchPosition(v=>{if(active())this._ddPosition={lat:v.coords.latitude,lon:v.coords.longitude,at:Date.now()};},()=>{if(active())this._ddPosition=null;},{enableHighAccuracy:true,maximumAge:10000});
 let busy=false;
 const tick=async()=>{
 if(!active()){if(this._ddGeneration===generation)this.stopDispatchGPS();return;}
 if(busy)return;busy=true;
 try{
  let p=this._ddPosition;
  if(!p||Date.now()-p.at>45000){p=await gps();if(!active())return;this._ddPosition={...p,at:Date.now()};}
  if(!await this.dispatchLocationWrite(who,generation,{lat:p.lat,lon:p.lon,online:true})||!active())return;
  const route=await sb().rpc('dormeds_dispatch_gps_offers');
  if(!active())return;
  this._ddRoutingError=route.error?'GPS offers unavailable. Refresh or go on duty again.':'';
 }catch{if(active())this._ddRoutingError='GPS unavailable; offers will expire automatically.';}finally{busy=false;}
 const root=by('dd-rider');if(active()&&root&&!root.contains(document.activeElement))await this.loadDispatchRider();
 };
 this._ddTimer=setInterval(tick,30000);void tick();
};
const routeNotice='<small>GPS distance is straight-line, not road distance. Only pharmacy-to-customer distance counts for payout (subject to configured minimum). Google Maps navigation is available after acceptance.</small>';
const acceptOffer=o=>'<button type="button" class="btn btn-p" data-dd-action="accept" data-dd-id="'+esc(o.order_id)+'" data-earnings="'+esc(o.earnings)+'">Accept delivery</button>';
const riderHTML=()=>panel('Delivery Partner', '<div id="dd-rider" role="status">Loading real delivery requests…</div>');
P.loadDispatchRider=async function(){
 const root=by('dd-rider'),who=current(this);if(!root)return;
 try{const d=await rpc('rider_home');if(!root.isConnected||who!==current(this))return;
 const on=this._ddWatch!=null;
 let html='<p><strong>'+ (on&&d.online?'On duty · GPS active':'Off duty / GPS not active')+'</strong></p>'+btn(on?'Go off duty':'Go on duty',on?'offline':'online')+'<p>'+esc(this._ddRoutingError||'Keep this portal open for live offers.')+'</p>'+routeNotice;
 const earn=d.earnings||{};html+=panel('Earnings','<p>Today '+cash(earn.today)+' · Week '+cash(earn.week)+' · Month '+cash(earn.month)+'</p><p>Pending payout '+cash(earn.pending)+' · Paid payout '+cash(earn.paid)+'</p>');
 html+=panel('Nearby delivery requests',(d.offers||[]).map(o=>panel(o.pharmacy_name,'<p>Order '+esc(o.order_id)+'</p><p>Approximate areas: '+esc(o.pickup_area_lat)+', '+esc(o.pickup_area_lon)+' → '+esc(o.drop_area_lat)+', '+esc(o.drop_area_lon)+'</p><p>Pickup GPS: '+km(o.pickup_km)+' (not payable)</p><p>Delivery GPS: '+km(o.drop_km)+' (payable)</p><p>Total GPS: '+km(Number(o.pickup_km)+Number(o.drop_km))+' · COD '+cash(o.subtotal)+'</p><h3>'+cash(o.earnings)+' · '+cash(o.rate)+'/delivery km</h3>'+(Number(o.earnings)>Number(o.drop_km)*Number(o.rate)+0.005?'<p>Minimum payout applied</p>':'')+acceptOffer(o)+btn('Decline','decline',o.order_id,'g'))).join('')||'<p>No eligible quoted requests.</p>');
 html+=(d.jobs||[]).map(j=>{const active=['assigned','en_route','out_for_delivery','physical_verification','delivery_verified'].includes(j.state),pickup=['assigned','en_route'].includes(j.state);let h='<p>'+esc(j.pharmacy_name)+' · '+esc(title(j.state))+'</p><p>Locked earnings '+cash(j.earnings)+(j.payout_at?' · Paid':'')+'</p>'+(j.distance_basis==='gps_drop'?'<p>Payable delivery GPS: '+km(j.drop_km)+' · '+cash(j.rate)+'/km</p>':j.distance_basis==='road_total'?'<p>Previous road-based payout (unchanged)</p>':'');
 if(active){h+='<p>'+esc(j.address)+' · '+esc(j.phone)+'</p>'+ (pickup?link('Navigate to Pharmacy',j.pickup_lat,j.pickup_lon):link('Navigate to Customer',j.drop_lat,j.drop_lon));
 if(j.state==='assigned')h+=btn('En route to pharmacy','en_route',j.order_id);
 h+='<div data-dd-form><label>'+ (pickup?'Pickup':'Delivery')+' OTP<input class="inp" name="otp" inputmode="numeric" maxlength="6" autocomplete="off"></label>';
 if(pickup)h+=check('collected','Medicines collected')+check('sealed','Package sealed')+check('address','Delivery address confirmed')+btn('Verify pickup','pickup',j.order_id)+btn('Cancel assignment','reassign',j.order_id,'g');
 else h+=check('handover','Medicine handover confirmed')+check('cod','COD collected: '+cash(j.subtotal))+(j.rx_required?check('physical','Physical prescription verified'):'')+'<label>Counselling required?<select class="inp" name="counselling"><option value="">Select</option><option value="yes">Yes</option><option value="no">No</option></select></label>'+btn('Verify delivery and complete','delivery',j.order_id);
 h+='</div>';}
 return panel('Order '+j.order_id,h);}).join('');
 root.innerHTML=html;root.onclick=e=>this.dispatchClick(e,root,()=>this.loadDispatchRider());
 }catch(e){if(root.isConnected&&who===current(this))root.textContent=msg(e);}
};
P.loadDispatchAdmin=async function(){
 const root=by('dd-admin'),who=current(this);if(!root)return;
 try{const d=await rpc('admin');if(!root.isConnected||who!==current(this))return;const s=d.settings;
 root.innerHTML=panel('Dispatch settings','<div data-dd-form><label>₹ / delivery GPS km<input class="inp" name="rate" type="number" step="0.01" value="'+esc(s.rate)+'"></label><label>Minimum payout<input class="inp" name="minimum" type="number" step="0.01" value="'+esc(s.minimum)+'"></label><label>Maximum discovery radius (km)<input class="inp" name="radius" type="number" value="'+esc(s.radius)+'"></label>'+'<label>OTP validity (minutes)<input class="inp" name="otp_minutes" type="number" value="'+esc(s.otp_minutes)+'"></label><label>OTP attempt limit<input class="inp" name="attempts" type="number" value="'+esc(s.attempts)+'"></label>'+btn('Save settings','settings')+'</div>')+
 panel('Registered riders',(d.riders||[]).map(r=>'<p>'+esc(r.full_name)+' · '+esc(r.status)+' · '+(r.online?'Online':'Offline')+'</p>').join('')||'No riders.')+
 panel('Delivery assignments',(d.jobs||[]).map(j=>panel(j.order_id,'<p>'+esc(title(j.state))+' · '+cash(j.earnings)+' · '+esc(j.rider_id||'Unassigned')+'</p>'+btn('Audit events','audit',j.order_id,'g')+(['assigned','en_route','out_for_delivery','physical_verification'].includes(j.state)?btn('Renew OTP','renew',j.order_id,'g'):'')+(['assigned','en_route'].includes(j.state)?btn('Search for replacement','reassign',j.order_id):'')+(['preparing','searching','assigned','en_route'].includes(j.state)?btn('Cancel','cancel',j.order_id,'g'):'')+(['out_for_delivery','physical_verification'].includes(j.state)?btn('Record delivery failure','failure',j.order_id,'g'):'')+(j.state==='completed'&&!j.payout_at?btn('Record payout paid','paid',j.order_id):''))).join('')||'No dispatches.');
 root.onclick=e=>this.dispatchClick(e,root,()=>this.loadDispatchAdmin());
 }catch(e){if(root.isConnected&&who===current(this))root.textContent=msg(e);}
};
if(window.DORMEDS_STAFF_PORTAL){
 P.delDash=P.delOrders=P.delMap=P.delEarnings=riderHTML;
 const view=P.viewDash;P.viewDash=function(app,role,v,p){view.apply(this,arguments);if(role==='delivery')this.loadDispatchRider();if(role==='pharmacy'&&v==='home'){const dest=by('dm-live-orders');if(dest){const box=document.createElement('section');box.innerHTML=panel('Pharmacy pickup location','<div data-dd-form><label>Latitude<input class="inp" name="lat" type="number" step="any"></label><label>Longitude<input class="inp" name="lon" type="number" step="any"></label>'+check('consent','Confirm the pharmacy pickup location')+btn('Use current GPS','pin_gps','','g')+btn('Save pickup location','pharmacy_pin')+'</div>');dest.parentElement.after(box);box.onclick=e=>this.dispatchClick(e,box,async()=>{});}}};
 const audit=P.saDeliveryAudit;P.saDeliveryAudit=function(){return panel('Live Delivery Management','<div id="dd-admin">Loading…</div>')+'<details><summary>Legacy audit</summary>'+audit.apply(this,arguments)+'</details>';};
 const admin=P.viewSuperAdminPanel;P.viewSuperAdminPanel=async function(app,v){await admin.apply(this,arguments);if(v==='delivery')this.loadDispatchAdmin();};
}
const logout=P.logout;P.logout=async function(){const wasRider=this.user?.role==='delivery';if(wasRider){const stop=this.offlineDispatchGPS().catch(()=>{});await Promise.race([stop,new Promise(resolve=>setTimeout(resolve,2000))]);}else this.stopDispatchGPS();return logout.apply(this,arguments);};
// Status refresh without destroying checklist inputs currently being edited.
setInterval(()=>{const a=window.A;if(!a?.user?.id)return;const root=by('dm-live-orders');if(root&&!root.contains(document.activeElement)&&a._liveRows?.root===root){if(!root.querySelector('[data-dd-form] input:checked, [data-dd-form] input:not([type=checkbox]):valid'))void a.loadDispatchCards(a._liveRows.staff);}},15000);
})();
