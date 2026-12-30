/* Live medicine requests. No demo orders or simulated OCR enter this module. */
(() => {
'use strict';
const P=DormedsApp.prototype, by=id=>document.getElementById(id), sb=()=>window.supabase;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rupee=v=>'₹'+Number(v||0).toLocaleString('en-IN',{maximumFractionDigits:2});
const statuses={pending:'Pending pharmacy confirmation',quoted:'Awaiting your price confirmation',accepted:'Accepted by pharmacy',rejected:'Rejected',cancelled:'Cancelled'};
const uid=a=>a.user?.id||null;
const rootPanel=(title,body)=>'<section class="card" style="padding:16px;margin:14px 0;display:grid;gap:12px"><h3>'+esc(title)+'</h3>'+body+'</section>';
const button=(label,action,kind='p')=>'<button type="button" class="btn btn-'+kind+'" onclick="'+action+'">'+esc(label)+'</button>';
const itemLines=items=>(items||[]).map(i=>'<li>'+esc(i.name)+' · '+esc(i.pack)+' × '+esc(i.qty)+' · '+esc(rupee(i.price*i.qty))+'</li>').join('');
const errorText=e=>e?.code==='PGRST205'||e?.code==='PGRST202'||e?.code==='42P01'?'Live medicine orders are not enabled yet. Please contact DORMEDS support.':(e?.message||'Unable to complete request. Try again.');
const validItems=rows=>rows.every(i=>i.name.trim().length>0&&i.name.length<=200&&Number.isInteger(i.qty)&&i.qty>=1&&i.qty<=99)&&new Set(rows.map(i=>i.name.trim().toLowerCase())).size===rows.length&&rows.length<=20;
const collect=form=>Array.from(form.querySelectorAll('[data-dm-item]')).map(r=>({name:r.querySelector('[name=medicine]').value.trim(),qty:Number(r.querySelector('[name=qty]').value)})).filter(i=>i.name);
const row=(i={name:'',qty:1})=>'<div data-dm-item style="display:grid;grid-template-columns:minmax(0,1fr) 80px auto;gap:6px;align-items:end"><label>Exact medicine & strength<input class="inp" name="medicine" maxlength="200" value="'+esc(i.name)+'" placeholder="Exact stock name"></label><label>Pack qty<input class="inp" name="qty" type="number" min="1" max="99" step="1" value="'+esc(i.qty)+'" required></label><button type="button" class="btn btn-g" aria-label="Remove medicine" onclick="this.closest(\'[data-dm-item]\').remove()">×</button></div>';
P.addLiveOrderRow=function(btn){const box=btn.parentElement.querySelector('[data-dm-items]');if(box.children.length<20)box.insertAdjacentHTML('beforeend',row());};
P.beginPartnerCheckout=function(){
 const c=this._partnerCart;
 if(!c?.items?.length||!c.open||c.owner!==(this._guestBrowsing?'guest':uid(this)||'guest'))return;
 this._liveDraft={pharmacy:c.pharmacy,pharmacyName:c.name,items:c.items.map(i=>({...i})),owner:uid(this)};
 location.hash='#/customer/checkout';
};
P.chooseLiveMedicine=function(btn){this.addPartnerCart(btn);};
P.cCheckout=P.cPrescription=function(){
 const prescription=location.hash.includes('/prescription');
 const d=this._liveDraft;
 const safe=d&&(d.owner===uid(this)||d.owner===null)?d:null;
 if(safe&&uid(this)){
  safe.owner=uid(this);
  if(this._partnerCart?.owner==='guest')this._partnerCart.owner=uid(this);
 }
 const locked=Boolean(safe?.pharmacy&&!prescription);
 return rootPanel(prescription?'Send a prescription to a pharmacy':'Medicine checkout',
 '<form id="dm-live-order-form" onsubmit="event.preventDefault();A.advanceLiveCheckout(this)" style="display:grid;gap:14px">'+
 '<section id="dm-address-step" style="display:grid;gap:12px"><h3>1. Delivery address</h3>'+
 '<label>Saved delivery address<select class="inp" name="saved" onchange="A.selectSavedDeliveryAddress(this.form)"><option value="">+ Add new address</option></select></label><p id="dm-address-message" role="status"></p>'+
 '<label>Recipient full name<input class="inp" name="name" value="'+esc(this.user?.name||'')+'" required maxlength="120" autocomplete="name"></label>'+
 '<label>Mobile number<input class="inp" name="phone" value="'+esc(this.user?.phone||'')+'" required type="tel" pattern="[6-9][0-9]{9}" maxlength="10" autocomplete="tel"></label>'+
 '<label>Complete address (house, street, area, city, PIN, landmark)<textarea class="inp" name="address" required minlength="5" maxlength="500" autocomplete="street-address"></textarea></label>'+
 this.dispatchPinHTML()+
 '<label>Address label<input class="inp" name="label" maxlength="40" value="Home"></label><label><input type="checkbox" name="save_address"> Save this address for future orders</label>'+
 '<label>Selected pharmacy<select class="inp" name="pharmacy" '+(locked?'disabled':'required')+'><option value="'+esc(locked?safe.pharmacy:'')+'">'+esc(locked?safe.pharmacyName:'Loading nearby pharmacies…')+'</option></select></label>'+
 '<div data-dm-items>'+((safe?.items?.length&&!prescription?safe.items:[]).map(row).join(''))+'</div>'+button('Add medicine','A.addLiveOrderRow(this)','g')+
 '<label>Prescription (PDF, JPG, PNG · 10 MB maximum)<input class="inp" name="rx" type="file" accept="application/pdf,image/jpeg,image/png"></label>'+
 '<p>Prescriptions are sent privately for pharmacist review. No automatic dispensing.</p>'+
 button('Read prescription text on this device','A.readLiveRxText(this.form)','g')+'<p id="dm-live-ocr-status" role="status"></p>'+
 '<label>Notes (optional)<textarea class="inp" name="note" maxlength="1000"></textarea></label></section>'+
 '<section id="dm-payment-step" hidden style="display:none"><h3>2. Payment &amp; review</h3><div id="dm-payment-summary"></div><p><label><input type="radio" name="payment" value="cash_on_delivery" checked> Cash on Delivery</label></p><p>Online payment is not configured. Pay only after pharmacy confirmation and delivery. Final charges and delivery availability must be confirmed. Payment remains pending.</p>'+
 button('Back to address','A.editLiveCheckout()','g')+'</section>'+
 '<p id="dm-live-order-message" role="status"></p><button class="btn btn-p btn-block" type="submit">Continue to payment</button></form>'+
 '<a href="#/customer/cart">Back to cart</a> · <a href="#/customer/orders">My medicine orders</a>');
};
P.loadSavedDeliveryAddresses=async function(){
 const f=by('dm-live-order-form'),who=uid(this);if(!f||!who)return;
 const still=()=>f===by('dm-live-order-form')&&who===uid(this);
 try{
  const {data,error}=await sb().from('customer_addresses').select('id,label,recipient_name,phone,address,delivery_lat,delivery_lon').eq('user_id',who).order('created_at',{ascending:false}).limit(50);
  if(error)throw error;if(!still())return;
  this._savedAddresses={who,f,rows:data||[]};
  f.elements.saved.innerHTML='<option value="">+ Add new address</option>'+(data||[]).map((r,i)=>'<option value="'+i+'">'+esc(r.label+' · '+r.address)+'</option>').join('');
  if(data?.length&&f.dataset.step!=='payment'&&!f.elements.address.value.trim()){f.elements.saved.value='0';this.selectSavedDeliveryAddress(f);}
 }catch(e){if(still())by('dm-address-message').textContent='Saved addresses could not be loaded. Enter a new address or retry.';}
};
P.selectSavedDeliveryAddress=function(form){
 if(form!==by('dm-live-order-form'))return;
 const d=this._savedAddresses, f=form.elements;
 const r=f.saved.value!==''&&d?.who===uid(this)&&d.f===form?d.rows[Number(f.saved.value)]:null;
 f.name.value=r?.recipient_name||this.user?.name||'';f.phone.value=r?.phone||this.user?.phone||'';
 f.address.value=r?.address||'';f.label.value=r?.label||'Home';f.save_address.checked=false;f.delivery_lat.value=r?.delivery_lat??'';f.delivery_lon.value=r?.delivery_lon??'';f.delivery_consent.checked=false;
};
const expectedItems=(a,items)=>{
 const d=a._liveDraft;if(!d?.items||d.owner!==uid(a))return [];
 if(items.length!==d.items.length||!items.every(i=>d.items.some(x=>x.name===i.name&&x.qty===i.qty&&Number.isFinite(Number(x.price))&&x.pack)))return [];
 return d.items.map(i=>({name:i.name,qty:i.qty,price:Number(i.price),pack:i.pack}));
};
P.advanceLiveCheckout=function(form){
 if(form!==by('dm-live-order-form')||!uid(this)||this._liveOrderBusy||!form.reportValidity())return;
 if(form.dataset.step==='payment'){return this.submitLiveMedicine(form);}
 const f=form.elements,items=collect(form),msg=by('dm-live-order-message');
 if(!f.delivery_consent.checked){msg.textContent='Confirm the delivery pin and routing consent.';return;}
 if(!f.pharmacy.value||!validItems(items)||(!items.length&&!f.rx.files[0])){msg.textContent='Select a pharmacy and add medicines or a prescription.';return;}
 const prices=this._liveDraft?.pharmacy===f.pharmacy.value?expectedItems(this,items):[];
 by('dm-payment-summary').innerHTML='<div class="card" style="padding:12px"><strong>'+esc(f.name.value)+' · '+esc(f.phone.value)+'</strong><p>'+esc(f.address.value)+'</p><p>Pharmacy: '+esc(f.pharmacy.selectedOptions[0]?.textContent||'')+'</p><ul>'+items.map(i=>'<li>'+esc(i.name)+' × '+i.qty+' packs</li>').join('')+'</ul><p>'+(prices.length?'Estimated medicine subtotal: '+rupee(prices.reduce((n,i)=>n+i.qty*i.price,0)):'Price to be confirmed by pharmacy')+'</p></div>';
 by('dm-address-step').style.display='none';by('dm-payment-step').hidden=false;by('dm-payment-step').style.display='block';form.dataset.step='payment';
 form.querySelector('button[type=submit]').textContent='Place order request';msg.textContent='';
};
P.editLiveCheckout=function(){
 const form=by('dm-live-order-form');if(!form||this._liveOrderBusy)return;
 by('dm-payment-step').hidden=true;by('dm-payment-step').style.display='none';by('dm-address-step').style.display='grid';form.dataset.step='address';form.querySelector('button[type=submit]').textContent='Continue to payment';
};
// Legacy demo checkout and fabricated extraction must not be invoked by old UI buttons.
P.readLiveRxText=async function(form){
 const msg=by('dm-live-ocr-status'),file=form?.elements.rx.files[0];if(!msg)return;
 if(!file){msg.textContent='Select an image first.';return;}
 if(!['image/jpeg','image/png'].includes(file.type)||file.size>10485760){msg.textContent='Local text recognition supports JPG/PNG up to 10 MB. Upload PDF directly for pharmacist review.';return;}
 if(typeof window.TextDetector!=='function'||typeof createImageBitmap!=='function'){msg.textContent='Local OCR is unavailable in this browser. Upload the original file and optionally type the medicine names; pharmacist review is required.';return;}
 const who=uid(this);msg.textContent='Reading text locally…';let bitmap;
 try{bitmap=await createImageBitmap(file);const result=await new window.TextDetector().detect(bitmap);
  if(form!==by('dm-live-order-form')||who!==uid(this)||form.elements.rx.files[0]!==file)return;
  const recognized=(result||[]).map(x=>x.rawValue).filter(Boolean).join('\n');
  if(!recognized){msg.textContent='No readable text detected. Upload the original prescription for review.';return;}
  form.elements.note.value=recognized.slice(0,1000);msg.textContent='Unverified extracted text. Check it against the original; the pharmacist must verify the prescription.';
 }catch{if(form===by('dm-live-order-form'))msg.textContent='Text recognition failed. Send the original for pharmacist review.';}finally{bitmap?.close();}
};
P.placeOrder=function(){location.hash='#/customer/checkout';};
P._runRxOcr=function(){this.toast('Automatic prescription reading is unavailable. Upload the original prescription for pharmacist review.','info');};
P.processRx=P._processRxFile=P.manualOcr=P.addAllOcr=function(){location.hash='#/customer/prescription';};
P.validateAndCheckout=function(){location.hash='#/customer/checkout';};
P.cTracking=function(){return this.cOrders();};
P.cOrders=function(){return rootPanel('My Medicine Orders',button('Refresh','A.loadLiveMedicineOrders(false)','g')+'<a href="#/customer/search">Find medicines</a><div id="dm-live-orders" role="status">Loading your private orders…</div>');};
P.loadLiveOrderPharmacies=async function(){
 const form=by('dm-live-order-form'),g=this.getPartnerLocation?.(),who=uid(this);if(!form||!g)return;
 const still=()=>form===by('dm-live-order-form')&&who===uid(this);
 if(form.elements.pharmacy.disabled)return;
 try{
  const {data,error}=await sb().rpc('dormeds_find_partner_pharmacies',{p_lat:g.lat,p_lon:g.lon,p_medicine:null});if(error)throw error;if(!still())return;
  const list=(data?.pharmacies||[]).filter(p=>p.open_now);
  const d=this._liveDraft;
  // Specific medicine search may legitimately widen beyond the default directory radius.
  if(d&&(d.owner===who||d.owner===null)&&!list.some(p=>p.id===d.pharmacy))list.push({id:d.pharmacy,name:d.pharmacyName,distance_km:null});
  form.elements.pharmacy.innerHTML='<option value="">Select approved pharmacy</option>'+list.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+(p.distance_km!=null?' · '+esc(p.distance_km)+' km':'')+'</option>').join('');
  if(d&&(d.owner===who||d.owner===null))form.elements.pharmacy.value=d.pharmacy;
  if(!list.length)by('dm-live-order-message').textContent='No open approved pharmacy nearby. Try another location or search.';
 }catch(e){if(still())by('dm-live-order-message').textContent=errorText(e);}
};
P.submitLiveMedicine=async function(form){
 if(form!==by('dm-live-order-form')||form.dataset.step!=='payment'||!form.reportValidity()||this._liveOrderBusy||!uid(this))return;
 const f=form.elements,items=collect(form),file=f.rx.files[0],msg=by('dm-live-order-message'),btn=form.querySelector('button[type=submit]');
 if(!f.delivery_consent.checked||f.delivery_lat.value===''||f.delivery_lon.value===''){msg.textContent='Confirm delivery pin and routing consent.';return;}
 if(f.payment.value!=='cash_on_delivery'||!f.pharmacy.value||!validItems(items)||(!items.length&&!file)){msg.textContent='Add unique exact medicine names and pack quantities, or attach a prescription.';return;}
 const ext=file&&({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'}[file.type]);
 if(file&&(!ext||!file.size||file.size>10485760)){msg.textContent='Choose a PDF, JPG or PNG up to 10 MB.';return;}
 const who=uid(this);
 // A retry after a lost response uses the same id. No patient data in localStorage.
 const key=JSON.stringify([who,f.pharmacy.value,f.name.value,f.phone.value,f.address.value,f.delivery_lat.value,f.delivery_lon.value,items,f.note.value,f.payment.value,file?.name,file?.size,file?.lastModified]);
 if(this._liveRetry?.key!==key)this._liveRetry={key,id:crypto.randomUUID(),uploaded:false};
 const retry=this._liveRetry,path=file?who+'/'+retry.id+'.'+ext:null;
 this._liveOrderBusy=true;btn.disabled=true;msg.textContent='Submitting private request…';
 try{
  if(f.save_address.checked&&!retry.addressSaved){
   const {error}=await sb().from('customer_addresses').insert({user_id:who,label:f.label.value.trim()||'Home',recipient_name:f.name.value.trim(),phone:f.phone.value.trim(),address:f.address.value.trim(),delivery_lat:Number(f.delivery_lat.value),delivery_lon:Number(f.delivery_lon.value)});
   if(error&&error.code!=='23505')throw error;retry.addressSaved=true;
  }
  if(file&&!retry.uploaded){
   const {error}=await sb().storage.from('dormeds-medicine-prescriptions').upload(path,file,{contentType:file.type,upsert:false});
   if(error&&String(error.statusCode)!=='409')throw error;
   retry.uploaded=true;
  }
  const {data,error}=await sb().rpc('dormeds_submit_dispatch_checkout',{p_lat:Number(f.delivery_lat.value),p_lon:Number(f.delivery_lon.value),p_id:retry.id,p_pharmacy:f.pharmacy.value,p_name:f.name.value.trim(),p_phone:f.phone.value.trim(),p_address:f.address.value.trim(),p_items:items,p_rx:path,p_note:f.note.value.trim(),p_payment:f.payment.value,p_expected:this._liveDraft?.pharmacy===f.pharmacy.value?expectedItems(this,items):[]});
  if(error||data!==retry.id)throw error||new Error('Request confirmation unavailable. Retry.');
  if(uid(this)!==who)return;
  this._liveRetry=null;this._liveDraft=null;this._partnerCart=null;this.toast('Medicine request saved. Review its price and pharmacy status.','success');location.hash='#/customer/orders';
 }catch(e){if(uid(this)===who&&form===by('dm-live-order-form'))msg.textContent=errorText(e);}
 finally{this._liveOrderBusy=false;btn.disabled=false;}
};
P.loadLiveMedicineOrders=async function(staff){
 const root=by('dm-live-orders'),who=uid(this);if(!root||!who)return;
 const seq=this._liveListSeq=(this._liveListSeq||0)+1,still=()=>root===by('dm-live-orders')&&who===uid(this)&&seq===this._liveListSeq;
 root.textContent='Loading…';
 try{
  let query=sb().from('medicine_order_requests').select('*');if(!staff)query=query.eq('customer_id',who);
  const {data,error}=await query.order('created_at',{ascending:false}).limit(100);
  if(error)throw error;if(!still())return;
  const rows=data||[];this._liveRows={who,root,rows,staff};
  // Only a persisted, accepted order permits contact; the RPC rechecks ownership/status.
  const contacts=new Map();
  if(!staff){await Promise.all(rows.filter(r=>r.status==='accepted').map(async r=>{try{const {data:phone,error}=await sb().rpc('dormeds_order_pharmacy_contact',{p_order_id:r.id});if(!error&&typeof phone==='string'&&/^[+]?[0-9]{10,15}$/.test(phone))contacts.set(r.id,phone);}catch{}}));if(!still())return;}
  root.innerHTML=rows.map((r,i)=>rootPanel('#'+r.id,
   '<p><strong>'+esc(statuses[r.status]||r.status)+'</strong> · '+esc(r.pharmacy_name)+'</p>'+
   (!staff&&contacts.has(r.id)?'<p>Pharmacy contact: <a class="btn btn-g btn-sm" href="tel:'+esc(contacts.get(r.id))+'">Call pharmacy</a> '+esc(contacts.get(r.id))+'</p>':!staff&&['pending','quoted'].includes(r.status)?'<p>Pharmacy contact unlocks after order confirmation.</p>':'')+
   '<p>'+esc(r.customer_name)+' · '+esc(r.phone)+'<br>'+esc(r.address)+'</p>'+
   (r.patient_note?'<p>Patient notes: '+esc(r.patient_note)+'</p>':'')+
   (r.items?.length?'<ul>'+itemLines(r.items)+'</ul><p>Medicine subtotal: <strong>'+rupee(r.subtotal)+'</strong> (delivery charge not yet included)</p>':'<p>Awaiting pharmacist medicine selection and price quote.</p>')+
   '<p>Payment method: Cash on Delivery · '+esc(new Date(r.created_at).toLocaleString('en-IN'))+'</p>'+
   this.dispatchCardHTML(r,i)+
   (r.response_note?'<p>Pharmacy response: '+esc(r.response_note)+'</p>':'')+
   (r.prescription_path?button('Download private prescription','A.downloadLiveRx('+i+')','g'):'<p>No prescription attached.</p>')+
   (staff&&['pending','quoted'].includes(r.status)?staffActions(r,i):!staff&&['pending','quoted'].includes(r.status)?
    (r.status==='quoted'?button('Confirm medicine price','A.liveCustomerDecision('+i+',\'confirm\')'):'')+button('Cancel request','A.liveCustomerDecision('+i+',\'cancel\')','g'):'')
  )).join('')||'<p>No medicine requests yet.</p>';
  await this.loadDispatchCards(staff);
 }catch(e){if(still())root.textContent=errorText(e);}
};
const staffActions=(r,i)=>'<form onsubmit="event.preventDefault();A.liveStaffDecision(this,'+i+')" style="display:grid;gap:8px"><label>Decision<select name="action" class="inp"><option value="quote">Send / update price quote</option>'+(r.status==='pending'&&r.items?.length?'<option value="accept">Accept confirmed order</option>':'')+'<option value="reject">Reject request</option></select></label><div data-dm-items>'+((r.items?.length?r.items:[]).map(row).join(''))+'</div>'+button('Add exact stocked medicine','A.addLiveOrderRow(this)','g')+
 '<label>Pharmacy response (optional)<textarea name="note" class="inp" maxlength="500"></textarea></label><label><input type="checkbox" name="screened"> I verified exact medicines, quantities, applicable restrictions and prescription requirements.</label><label>Prescription required?<select name="rx_required" class="inp"><option value="">Select after review</option><option value="yes">Yes</option><option value="no">No</option></select></label><label><input type="checkbox" name="rx_verified"> I reviewed the uploaded valid prescription (if required/attached).</label><button type="submit" class="btn btn-p">Save decision</button></form><p role="status" data-order-message></p>';
const getRow=(a,i,staff)=>{const s=a._liveRows;return s&&s.who===uid(a)&&s.root===by('dm-live-orders')&&(staff===undefined||s.staff===staff)?s.rows[i]:null;};
P.liveStaffDecision=async function(form,i){
 const r=getRow(this,i,true);if(!r||this._liveDecisionBusy)return;
 const f=form.elements,action=f.action.value,items=collect(form),msg=form.nextElementSibling;
 if(action==='quote'&&(!items.length||!validItems(items))){msg.textContent='Enter unique exact stock names and valid pack quantities.';return;}
 if(action==='accept'&&(!f.screened.checked||!f.rx_required.value||((f.rx_required.value==='yes'||r.prescription_path)&&(!r.prescription_path||!f.rx_verified.checked)))){msg.textContent='Complete pharmacist and prescription verification before accepting.';return;}
 const who=uid(this),b=form.querySelector('button[type=submit]');this._liveDecisionBusy=true;b.disabled=true;
 try{const {error}=await sb().rpc('dormeds_review_medicine_request',{p_id:r.id,p_action:action,p_items:items,p_verified:f.screened.checked,p_rx_required:f.rx_required.value?f.rx_required.value==='yes':null,p_rx_verified:f.rx_verified.checked,p_note:f.note.value.trim()});if(error)throw error;if(uid(this)===who){this.toast('Pharmacy decision saved.','success');await this.loadLiveMedicineOrders(true);}}
 catch(e){if(uid(this)===who)msg.textContent=errorText(e);}finally{this._liveDecisionBusy=false;b.disabled=false;}
};
P.liveCustomerDecision=async function(i,action){
 const r=getRow(this,i,false);if(!r||this._liveDecisionBusy||!window.confirm(action==='confirm'?'Confirm the displayed medicine pack prices? Delivery fees are not included.':'Cancel this medicine request?'))return;
 const who=uid(this);this._liveDecisionBusy=true;
 try{const {error}=await sb().rpc('dormeds_customer_medicine_decision',{p_id:r.id,p_action:action,p_expected_items:r.items});if(error)throw error;if(uid(this)===who){this.toast('Request updated.','success');await this.loadLiveMedicineOrders(false);}}
 catch(e){if(uid(this)===who)this.toast(errorText(e),'error');}finally{this._liveDecisionBusy=false;}
};
P.downloadLiveRx=async function(i){
 const r=getRow(this,i);if(!r?.prescription_path)return;const who=uid(this);
 try{const {data,error}=await sb().storage.from('dormeds-medicine-prescriptions').download(r.prescription_path);if(error||!data)throw error||new Error('File unavailable');if(uid(this)!==who)return;
 const url=URL.createObjectURL(data),a=document.createElement('a');a.href=url;a.download='prescription-'+r.id+'.'+r.prescription_path.split('.').pop();a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
 catch(e){if(uid(this)===who)this.toast(errorText(e),'error');}
};
const customer=P.viewCustomer;
P.viewCustomer=function(app,v,p){customer.apply(this,arguments);if(by('dm-live-order-form')){this.loadLiveOrderPharmacies();this.loadSavedDeliveryAddresses();}if(by('dm-live-orders'))this.loadLiveMedicineOrders(false);};
if(window.DORMEDS_STAFF_PORTAL){
 const adminOrders=P.saAllOrders, adminView=P.viewSuperAdminPanel;
 P.saAllOrders=function(){return rootPanel('Live Medicine Requests',button('Refresh','A.loadOwnerMedicineRequests()','g')+'<div id="dm-owner-medicine-orders" role="status">Loading…</div>')+'<details><summary>Legacy demo orders (not real transactions)</summary>'+adminOrders.apply(this,arguments)+'</details>';};
 P.loadOwnerMedicineRequests=async function(){
  const root=by('dm-owner-medicine-orders');if(!root)return;
  try{const {data,error}=await sb().from('medicine_order_requests').select('id,pharmacy_name,customer_name,status,subtotal,items,created_at').order('created_at',{ascending:false}).limit(100);
   if(error)throw error;if(root!==by('dm-owner-medicine-orders'))return;
   root.innerHTML=(data||[]).map(r=>rootPanel('#'+r.id,'<p>'+esc(r.pharmacy_name)+' · '+esc(r.customer_name)+' · '+esc(statuses[r.status]||r.status)+'</p><ul>'+itemLines(r.items)+'</ul><p>Medicine subtotal: '+rupee(r.subtotal)+'</p>')).join('')||'<p>No live medicine requests.</p>';
  }catch(e){if(root===by('dm-owner-medicine-orders'))root.textContent=errorText(e);}
 };
 P.viewSuperAdminPanel=async function(app,v){await adminView.apply(this,arguments);if(v==='orders'&&by('dm-owner-medicine-orders'))await this.loadOwnerMedicineRequests();};
 P.phOrders=function(){return rootPanel('Live Pharmacy Orders',button('Refresh','A.loadLiveMedicineOrders(true)','g')+'<div id="dm-live-orders" role="status">Loading…</div>');};
 const dash=P.phDash;P.phDash=function(){return rootPanel('Live Pharmacy Orders','<a class="btn btn-p" href="#/pharmacy/orders">Open live orders</a><div id="dm-live-orders" role="status">Loading new orders…</div>')+'<details><summary>Legacy demo dashboard (not real transactions)</summary>'+dash.apply(this,arguments)+'</details>';};
 const view=P.viewDash;P.viewDash=function(app,role,v,p){view.apply(this,arguments);if(role==='pharmacy'&&by('dm-live-orders'))this.loadLiveMedicineOrders(true);};
}
const logout=P.logout;P.logout=function(){this._liveDraft=null;this._liveRetry=null;this._liveRows=null;this._savedAddresses=null;this._partnerCart=null;return logout.apply(this,arguments);};
})();


