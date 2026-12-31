/* Live medicine offers from approved partners; sample catalogue is never used for live price/stock. */
(() => {
  'use strict';
  const P = DormedsApp.prototype;
  const byId = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = v => '₹'+Number(v).toLocaleString('en-IN',{maximumFractionDigits:2});
  const priceKnown = item => item.price != null && Number.isFinite(Number(item.price)) && Number(item.price)>0 && Boolean(item.pack_label);
  const minPrice = p => Math.min(Infinity,...p.items.filter(priceKnown).map(i=>Number(i.price)));
  const dist = p => Number(p.distance_km);
  // Heuristic only: 15 min preparation, ~18 km/h, road approximation 1.35 x straight-line.
  // Round to 5 minutes and give a range. Do not show an ETA for a closed pharmacy.
  const eta = p => {
    if(!p.open_now || !Number.isFinite(dist(p)) || dist(p)<0 || dist(p)>20) return null;
    const min=Math.ceil((15+dist(p)*1.35/18*60)/5)*5;
    return [min,min+10];
  };

  const card=p=>{
    const t=eta(p);
    return `<article class="dm-pharmacy-card">
      <div class="dm-pharmacy-cover"><span class="dm-pharmacy-symbol" aria-hidden="true">✚</span><span class="dm-pharmacy-tag ${p.open_now?'':'closed'}">${p.open_now?'Reported open':'Closed / unknown'}</span></div>
      <div class="dm-pharmacy-body"><h3>${esc(p.name)}</h3><p class="dm-pharmacy-address">${esc(p.address)}</p>
      <div class="dm-pharmacy-meta"><span>📍 ${esc(p.distance_km)} km</span><span>⏱ ${t?'Est. '+t.join('–')+' min':dist(p)>20?'Delivery area not confirmed':'ETA unavailable'}</span></div>
      <div class="dm-pharmacy-items">${p.items.map(i=>`<div class="dm-pharmacy-item"><div><strong>${esc(i.medicine_name)}</strong><span class="dm-pharmacy-pack">Stock reported</span></div><div class="dm-pharmacy-price">${priceKnown(i)?esc(money(i.price))+'<span class="dm-pharmacy-pack">per '+esc(i.pack_label)+'</span>':'Price on enquiry'}</div>${priceKnown(i)?`<button type="button" class="btn btn-p btn-sm" style="white-space:nowrap" data-pharmacy="${esc(p.id)}" data-medicine="${esc(i.medicine_name)}" onclick="A.addPartnerCart(this)">Add to Cart</button>`:''}</div>`).join('')}</div>
      <div class="dm-pharmacy-actions"><span class="dm-compare-note">Contact unlocks after order confirmation.</span></div></div>
    </article>`;
  };
  const shell=q=>`<section class="dm-compare">
    <div class="dm-compare-head"><h2>Find medicine nearby</h2><button type="button" class="btn btn-g btn-sm" onclick="A.refreshPartnerLocation()">Change location</button></div>
    <form class="dm-compare-search" onsubmit="event.preventDefault();A.openMedicineSearch(this.elements.query.value)"><input aria-label="Search medicine name" name="query" id="dm-medicine-query" value="${esc(q)}" placeholder="Medicine name, strength or form" minlength="2" maxlength="200" required><button class="btn btn-p" type="submit">Search</button></form>
    <div id="dm-comparison-results" data-query="${esc(q)}" aria-live="polite" role="status">Checking pharmacy stock…</div></section>`;
  P.openMedicineSearch=function(q){
    q=String(q||'').trim().slice(0,200);
    if(q.length<2){this.toast?.('Enter at least 2 characters.','error');return;}
    const hash='#/customer/search/'+encodeURIComponent(q);
    if(location.hash===hash){this.loadMedicineComparison();return;}
    location.hash=hash;
  };
  // Entering a query on the existing home pharmacy finder now opens the same comparison.
  const finder=P.findPartnerPharmacies;
  P.findPartnerPharmacies=function(){
    const q=byId('partner-medicine-query')?.value.trim();
    if(q){this.openMedicineSearch(q);return;}
    return finder.apply(this,arguments);
  };
  const originalSearch=P.cSearch;
  P.cSearch=function(param){
    let q='';try{q=decodeURIComponent(param||'').trim();}catch{}
    if(!q)return originalSearch.apply(this,arguments);
    q=q.slice(0,200);
    if(!this._guestBrowsing&&this.user){
      const history=this.db.get('searchHistory');
      if(Array.isArray(history)&&!history.includes(q)){history.unshift(q);this.db.set('searchHistory',history.slice(0,10));}
    }
    const meds=this.db.search(q)||[],category=(this.db.get('categories')||[]).some(c=>c.name===q);
    // Keep the original browsing feature, but distinguish sample catalogue prices from live partner offers.
    return '<div class="c-home">'+shell(q)+'<p class="dm-compare-note"><a href="#/customer/search">Browse all medicine categories</a></p>'+
      '<details '+(category?'open':'')+'><summary>Browse sample medicine catalogue</summary><p class="dm-compare-note">Catalogue information only. Prices and stock below are not verified partner offers.</p>'+
      (meds.length?'<div class="med-grid">'+meds.map(m=>this.medCard(m)).join('')+'</div>':'<p class="dm-compare-note">No sample catalogue matches.</p>')+
      '</details></div>';
  };
  const originalProduct=P.cProduct;
  P.cProduct=function(id){
    const m=this.db.getOne('medicines',id);
    return (m?shell(m.name)+'<p class="dm-compare-note">Sample catalogue details below. The pharmacy offers above are the live comparison.</p>':'')+originalProduct.apply(this,arguments);
  };
  // A medicine autocomplete suggestion must go to pharmacy comparison, not directly to the sample product.
  P.autoComplete=function(inp){
    clearTimeout(this.searchTimeout);
    this.searchTimeout=setTimeout(()=>{
      const q=inp.value.trim(),drop=byId('searchDrop');
      if(!drop||!inp.isConnected)return;
      if(!q){drop.style.display='none';return;}
      const suggestions=this.db.autocomplete(q)||[];
      drop.style.display='block';
      drop.innerHTML='<button type="button" class="search-item" style="width:100%;text-align:left;color:inherit;background:transparent;border:0" data-query="'+esc(q)+'" onclick="A.openMedicineSearch(this.dataset.query)">🔍 Search all partner pharmacies</button>'+
        suggestions.map(s=>'<button type="button" class="search-item" style="width:100%;text-align:left;color:inherit;background:transparent;border:0" data-query="'+esc(s.text)+'" onclick="A.openMedicineSearch(this.dataset.query)">'+esc(s.icon)+' <span style="flex:1"><span style="display:block">'+esc(s.text)+'</span><small class="si-cat">'+esc(s.sub)+'</small></span></button>').join('');
    },150);
  };
  P.showRecent=function(){
    if(this._guestBrowsing||!this.user)return;
    const history=this.db.get('searchHistory'),drop=byId('searchDrop'),inp=byId('homeSearch');
    if(!drop||!Array.isArray(history)||!history.length||inp?.value)return;
    drop.style.display='block';
    drop.innerHTML='<div class="dm-compare-note" style="padding:8px">Recent searches</div>'+history.map(q=>'<button type="button" class="search-item" style="width:100%;text-align:left;color:inherit;background:transparent;border:0" data-query="'+esc(q)+'" onclick="A.openMedicineSearch(this.dataset.query)">🕐 '+esc(q)+'</button>').join('');
  };
  const view=P.viewCustomer;
  P.viewCustomer=function(app,v,p){
    view.apply(this,arguments);
    if(byId('dm-comparison-results'))this.loadMedicineComparison();
  };
  P.loadMedicineComparison=async function(){
    const root=byId('dm-comparison-results'),g=this.getPartnerLocation();
    if(!root||!g)return;
    const q=root.dataset.query.trim(), seq=(this._dmCompareSeq||0)+1;
    this._dmCompareSeq=seq;this._dmComparison=null;
    const still=()=>root===byId('dm-comparison-results')&&seq===this._dmCompareSeq&&g===this.getPartnerLocation();
    if(q.length<2){root.textContent='Enter at least 2 characters.';return;}
    root.textContent='Checking approved partner pharmacies…';
    try{
      const {data,error}=await window.supabase.rpc('dormeds_compare_medicine_pharmacies',{p_lat:g.lat,p_lon:g.lon,p_medicine:q});
      if(!still())return;
      if(error||!data){root.innerHTML='<div class="dm-compare-empty">Live medicine comparison is temporarily unavailable. <button class="btn btn-g" onclick="A.loadMedicineComparison()">Retry</button></div>';return;}
      this._dmComparison={root,q,g,radius:Number(data.radius_km),list:(data.pharmacies||[]).filter(p=>Array.isArray(p.items)&&p.items.length&&Number.isFinite(dist(p))&&dist(p)>=0),filter:'near'};
      this.renderMedicineComparison('near');
    }catch{if(still())root.textContent='Unable to check pharmacy stock. Check your connection and search again.';}
  };
  P.renderMedicineComparison=function(filter){
    const state=this._dmComparison;
    if(!state||state.root!==byId('dm-comparison-results')||state.g!==this.getPartnerLocation())return;
    const filters=[['near','Nearest'],['open','Open now'],['price','Lowest listed pack price'],['time','Fastest estimate']];
    if(!filters.some(f=>f[0]===filter))return;state.filter=filter;
    let list=state.list.slice();
    if(filter==='open')list=list.filter(p=>p.open_now);
    list.sort((a,b)=>{
      if(filter==='price')return (minPrice(a)-minPrice(b))||dist(a)-dist(b);
      if(filter==='time')return ((eta(a)?.[0]??Infinity)-(eta(b)?.[0]??Infinity))||dist(a)-dist(b);
      return dist(a)-dist(b);
    });
    const locationNote=state.radius===4?'Within 4 km':'Expanded to '+state.radius+' km because no open partner reported matching stock within the previous radius.';
    state.root.innerHTML='<div class="dm-compare-head"><h3>Results for “'+esc(state.q)+'”</h3><span class="dm-compare-note">'+list.length+' '+(list.length===1?'pharmacy':'pharmacies')+'</span></div>'+ '<div style="margin:10px 0"><a class="btn btn-p btn-sm" href="#/customer/cart">View Cart ('+countCart(this)+')</a></div>'+
      '<p class="dm-compare-note">'+esc(locationNote)+' · '+(state.g.source==='manual'?'Selected location':'Device location')+'</p>'+
      '<div class="dm-compare-tools" role="group" aria-label="Sort and filter pharmacies">'+filters.map(([key,label])=>'<button type="button" aria-pressed="'+(filter===key)+'" onclick="A.renderMedicineComparison(\''+key+'\')">'+esc(label)+'</button>').join('')+'</div>'+
      (filter==='price'?'<p class="dm-compare-note">Pack sizes and medicine variants may differ; compare the exact product and pack before buying.</p>':'')+
      (list.length?'<div class="dm-compare-grid">'+list.map(card).join('')+'</div>':'<div class="dm-compare-empty"><strong>No '+(filter==='open'?'open ':'')+'partner pharmacies reporting matching stock.</strong><p class="dm-compare-note">No matching stock was reported within '+esc(state.radius)+' km of your selected location. Check the medicine name and strength, try another search, or change your location. Stock reports expire after 24 hours.</p></div>')+
      '<p class="dm-compare-note">Only approved DORMEDS partners with stock reported in the last 24 hours. Prices are pharmacy-reported per listed pack, not including delivery fees. For distant pharmacies, delivery coverage is not confirmed. Distances are straight-line; times are rough estimates, not a delivery promise. Stock, prescription requirements and charges are confirmed through the order process.</p>';
  };

  // Live selections never enter the local demo catalogue or its simulated checkout.
  const cartOwner=a=>a._guestBrowsing?'guest':a.user?.id||'guest';
  const getCart=a=>{
    const owner=cartOwner(a);
    if(a._partnerCart&&a._partnerCart.owner!==owner)a._partnerCart=null;
    return a._partnerCart;
  };
  const countCart=a=>(getCart(a)?.items||[]).reduce((n,i)=>n+i.qty,0);
  P.addPartnerCart=function(btn){
    const s=this._dmComparison;
    if(!s||s.root!==byId('dm-comparison-results')||s.g!==this.getPartnerLocation())return;
    const p=s.list.find(x=>String(x.id)===btn.dataset.pharmacy);
    const i=p?.items.find(x=>x.medicine_name===btn.dataset.medicine);
    if(!p||!i||!priceKnown(i))return;
    let c=getCart(this);
    if(c&&c.pharmacy!==p.id&&!window.confirm('Your cart contains medicines from another pharmacy. Replace that cart?'))return;
    if(!c||c.pharmacy!==p.id)c={owner:cartOwner(this),pharmacy:p.id,name:p.name,open:p.open_now===true,items:[]};
    const existing=c.items.find(x=>x.name===i.medicine_name);
    if(existing){existing.qty=Math.min(99,existing.qty+1);existing.price=Number(i.price);existing.pack=i.pack_label;}
    else {if(c.items.length>=20){this.toast('Maximum 20 different medicines per cart.','error');return;}c.items.push({name:i.medicine_name,price:Number(i.price),pack:i.pack_label,qty:1});}
    c.open=p.open_now===true;this._partnerCart=c;
    this.toast('Medicine added to cart.','success');
    this.renderMedicineComparison(s.filter||'near');
  };
  P.changePartnerCart=function(index,delta){
    const c=getCart(this);
    if(!c||!Number.isInteger(index)||!c.items[index]||![-1,0,1].includes(delta))return;
    const i=c.items[index];i.qty=delta===0?0:Math.min(99,i.qty+delta);
    if(i.qty<=0)c.items.splice(index,1);
    if(!c.items.length)this._partnerCart=null;
    this.route();
  };
  const sampleCart=P.cCart;
  P.cCart=function(){
    const c=getCart(this),items=c?.items||[];
    const total=items.reduce((n,i)=>n+i.qty*i.price,0);
    return '<section class="card" style="margin:12px;padding:16px;display:grid;gap:12px"><h3>Live pharmacy cart'+(items.length?' ('+countCart(this)+')':'')+'</h3>'+
      (items.length?'<strong>'+esc(c.name)+'</strong>'+(!c.open?'<p class="dm-compare-note">Pharmacy closed or opening status unconfirmed. You can save your selection, but availability needs confirmation.</p>':'')+
      items.map((i,n)=>'<div class="card" style="padding:12px;display:grid;gap:8px"><strong>'+esc(i.name)+'</strong><span>'+esc(money(i.price))+' / '+esc(i.pack)+'</span><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><button class="btn btn-g btn-sm" aria-label="Decrease quantity" onclick="A.changePartnerCart('+n+',-1)">−</button><strong>'+i.qty+'</strong><button class="btn btn-g btn-sm" aria-label="Increase quantity" onclick="A.changePartnerCart('+n+',1)">+</button><span>'+esc(money(i.qty*i.price))+'</span><button class="btn btn-g btn-sm" onclick="A.changePartnerCart('+n+',0)">Remove</button></div></div>').join('')+
      '<p>Estimated medicine subtotal: <strong>'+esc(money(total))+'</strong></p><p class="dm-compare-note">Prices and stock must be rechecked before ordering. Delivery fees are not included. Delivery charges and current stock will be confirmed by the pharmacy. No order or payment has been placed.</p>':'<p>No live medicines added yet.</p>')+
      (items.length&&c.open?'<button class="btn btn-p btn-block" onclick="A.beginPartnerCheckout()">Proceed to checkout</button>':'')+'<a class="btn btn-g" href="#/customer/search">Continue searching</a></section>'+
      '<details style="margin:12px"><summary>Sample catalogue cart (demo only)</summary>'+sampleCart.apply(this,arguments)+'</details>';
  };
  const cartLogout=P.logout;
  P.logout=function(){this._partnerCart=null;return cartLogout.apply(this,arguments);};
  // Staff inventory: legacy stock is preserved and may be edited to add the missing price/pack.
  const oldStaff=P.loadPartnerStaff;
  P.loadPartnerStaff=async function(){
    const root=byId('partner-staff-panel'), user=this.user?.id;
    if(!root||!user)return;
    const still=()=>root===byId('partner-staff-panel')&&this.user?.id===user;
    try{
      const {data:p,error}=await window.supabase.from('partner_pharmacies').select('id,name,active,is_open,open_until').eq('owner_user_id',user).maybeSingle();
      if(!still())return;
      if(error||!p||!p.active){root.textContent='Ask Super Admin to add and activate your partner pharmacy.';return;}
      const {data:stock,error:stockError}=await window.supabase.from('partner_pharmacy_stock').select('medicine_name,quantity,selling_price,pack_label,updated_at,price_updated_at').eq('pharmacy_id',p.id).order('medicine_name');
      if(!still())return;
      if(stockError){
        // Preserve earlier stock workflow until the additive migration is installed.
        if(['42703','PGRST204'].includes(stockError.code)){await oldStaff.call(this);if(still())root.insertAdjacentHTML('afterbegin','<p class="dm-compare-note">Price and pack reporting will be enabled after database migration 017.</p>');return;}
        root.textContent='Could not load live inventory. Please retry.';return;
      }
      this._dmStockRows={root,user,rows:stock||[]};
      const openNow=p.is_open&&Date.parse(p.open_until)>Date.now();
      const openingText=openNow?'Reported open until '+new Date(p.open_until).toLocaleString('en-IN'):(p.is_open?'Opening status expired. If your pharmacy is currently open, mark it open again.':'Not reported open. Mark open only when serving customers.');
      root.innerHTML='<h4>'+esc(p.name)+'</h4><p>'+esc(openingText)+'</p><button class="btn btn-p btn-sm" onclick="A.setPartnerOpen(true)">Mark open for 12 hours</button> <button class="btn btn-g btn-sm" onclick="A.setPartnerOpen(false)">Mark closed</button>'+
        '<form id="dm-priced-stock-form" onsubmit="event.preventDefault();A.savePricedPartnerStock(this)" style="margin:12px 0;display:grid;gap:8px"><label>Exact medicine name, strength & form<input class="inp" name="medicine" required maxlength="200" placeholder="Brand, strength, tablet/syrup"></label><label>Available packs (0 if unavailable)<input class="inp" name="quantity" type="number" required min="0" max="2147483647" step="1"></label><label>Selling price (₹ per listed pack)<input class="inp" name="price" type="number" required min="0.01" max="1000000" step="0.01"></label><label>Pack size / unit<input class="inp" name="pack" required maxlength="80" placeholder="e.g. strip of 10 tablets, 100 ml bottle"></label><button class="btn btn-p" type="submit">Save live stock & price</button></form>'+
        '<p class="dm-compare-note">Customers see fresh stock and prices for 24 hours. Update or confirm them daily.</p>'+
        ((stock||[]).map((s,i)=>'<div class="card" style="padding:12px;margin:8px 0"><strong>'+esc(s.medicine_name)+'</strong><p>'+esc(s.quantity)+' available packs · '+(s.selling_price!=null?esc(money(s.selling_price))+' / '+esc(s.pack_label):'Price not set')+'</p><small>Updated '+esc(new Date(s.updated_at).toLocaleString())+'</small><br><button class="btn btn-g btn-sm" onclick="A.editPricedPartnerStock('+i+')">Edit / refresh</button></div>').join('')||'<p>No live stock reports.</p>');
    }catch{if(still())root.textContent='Unable to load live inventory.';}
  };
  P.editPricedPartnerStock=function(i){
    const state=this._dmStockRows, form=byId('dm-priced-stock-form');
    if(!state||state.root!==byId('partner-staff-panel')||state.user!==this.user?.id||!form)return;
    const s=state.rows[i];if(!s)return;
    for(const [k,v] of Object.entries({medicine:s.medicine_name,quantity:s.quantity,price:s.selling_price??'',pack:s.pack_label??''}))form.elements[k].value=v;
    form.elements.medicine.focus();
  };
  P.savePricedPartnerStock=async function(form){
    if(form!==byId('dm-priced-stock-form')||!form.reportValidity()||this._dmSavingStock)return;
    const f=form.elements, button=form.querySelector('button[type=submit]');
    this._dmSavingStock=true;button.disabled=true;
    try{
      const {error}=await window.supabase.rpc('dormeds_partner_set_priced_stock',{p_name:f.medicine.value.trim(),p_quantity:Number(f.quantity.value),p_price:Number(f.price.value),p_pack:f.pack.value.trim()});
      if(error)throw error;
      this.toast('Live stock & price saved','success');await this.loadPartnerStaff();
    }catch{this.toast('Stock update failed. Check your pharmacy approval and database migration.','error');}
    finally{this._dmSavingStock=false;button.disabled=false;}
  };
})();

