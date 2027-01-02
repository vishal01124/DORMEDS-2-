/* Presentation only: preserve existing route, session, GPS and RPC implementations. */
(() => {
  'use strict';
  if (window.DORMEDS_STAFF_PORTAL === true) return;
  const P = DormedsApp.prototype;
  const icon = name => '<svg class="dv-icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24"><use href="assets/customer-v2/icons.svg#'+name+'"></use></svg>';
  const items = [
    ['search','pill','Medicines','Find nearby pharmacy stock'],
    ['labbook','lab','Lab tests','Book diagnostic tests'],
    ['bptbook','physio','Physiotherapy','Clinic or home visits']
  ];
  const shortcuts = [
    ['prescription','rx','Upload prescription'],
    ['orders','orders','My orders'],
    ['physio-bookings','calendar','Physio bookings'],
    ['lab-bookings','report','Lab bookings & reports']
  ];
  const link = (route, title, desc, name) => '<a class="dv-service" href="#/customer/'+route+'"><span class="dv-service-icon">'+icon(name)+'</span><span><strong>'+title+'</strong><small>'+desc+'</small></span><span class="dv-service-arrow">'+icon('arrow')+'</span></a>';
  const quick = ([route,name,title]) => '<a class="dv-quick" href="#/customer/'+route+'"><span>'+icon(name)+'</span><strong>'+title+'</strong></a>';
  const insert = (el, html, where='beforeend') => el.insertAdjacentHTML(where,html);
  const navIcons={home:'home',search:'search',services:'services',orders:'orders',profile:'profile',prescription:'rx',subscription:'wallet',exercises:'physio',loyalty:'wallet',reminders:'clock',health:'shield',support:'help',cart:'cart'};
  // Existing stored theme is honored. New customers start with the approved light theme.
  try { if (!localStorage.getItem('dmed_theme')) document.documentElement.dataset.theme='light'; } catch {}
  function keyboard(el) {
    if(el.tagName==='DIV' && el.hasAttribute('onclick') && !el.hasAttribute('tabindex')){
      el.tabIndex=0;el.setAttribute('role','link');
      el.addEventListener('keydown',e=>{if(e.target===el&&(e.key==='Enter'||e.key===' ')){e.preventDefault();el.click();}});
    }
  }
  function replaceTextIcon(el,name) {
    if(!el)return;
    const t=Array.from(el.childNodes).find(n=>n.nodeType===3&&n.textContent.trim());
    if(t){const holder=document.createElement('span');holder.className='dv-header-icon';holder.innerHTML=icon(name);t.replaceWith(holder);}
  }
  function decorateShell(app,view) {
    app.querySelectorAll('.hdr-logo-img').forEach(img=>{img.src='assets/customer-v2/brand.svg';img.removeAttribute('onerror');});
    app.querySelectorAll('.cwn-item,.b-nav .n-item').forEach(el=>{
      const route=(el.getAttribute('onclick')||'').match(/#\/customer\/([\w-]+)/)?.[1];
      const slot=el.querySelector('.cwn-icon,.n-icon');
      if(slot && navIcons[route])slot.innerHTML=icon(navIcons[route]);
      if(el.classList.contains('active')||el.classList.contains('on'))el.setAttribute('aria-current','page');
      keyboard(el);
    });
    app.querySelectorAll('.hdr-btn').forEach(el=>{
      const handler=el.getAttribute('onclick')||'';
      const key=handler.includes('history.back')?'back':handler.includes('/cart')?'cart':el.id.startsWith('notif-btn')?'bell':null;
      if(key){replaceTextIcon(el,key);el.setAttribute('aria-label',key==='bell'?'Notifications':key==='back'?'Go back':'Cart');}
    });
    app.querySelectorAll('.search .s-icon').forEach(el=>el.innerHTML=icon('search'));
    app.querySelectorAll('.service-tile,.cat-c,.see-all').forEach(keyboard);
    app.dataset.dvView=view||'home';
  }
  function decorateHome(app,a) {
    const home=app.querySelector('.c-home');
    if(!home||home.querySelector('.dv-home-hero'))return;
    const finder=home.querySelector('#partner-pharmacy-results')?.closest('.card');
    const search=home.querySelector('#homeSearch')?.closest('.search');
    const greeting=home.querySelector('.greet');
    const old=Array.from(home.children);
    const top=document.createElement('section');top.className='dv-home-top';
    const g=a.getPartnerLocation?.();
    insert(top,'<button class="dv-location" type="button" onclick="A.refreshPartnerLocation()">'+icon('pin')+'<span><small>Your location</small><strong>'+(g?.source==='manual'?'Selected map location':'Current location')+'</strong></span><span class="dv-location-change">Change '+icon('arrow')+'</span></button>');
    insert(top,'<section class="dv-home-hero"><div class="dv-hero-copy"><h1>Healthcare,<br>closer to you.</h1><p>Medicines, lab tests and physiotherapy in one place.</p><a href="#/customer/search" class="dv-hero-link">Find medicines '+icon('arrow')+'</a></div></section>');
    if(search){search.classList.add('dv-home-search');top.append(search);}
    insert(top,'<section class="dv-home-section"><h2>Healthcare services</h2><div class="dv-services">'+items.map(([r,n,t,d])=>link(r,t,d,n)).join('')+'</div></section>');
    insert(top,'<section class="dv-home-section"><h2>Your healthcare records</h2><div class="dv-quick-grid">'+shortcuts.map(quick).join('')+'</div></section>');
    insert(top,'<a class="dv-lab-banner" href="#/customer/labbook"><span><strong>Book a lab test</strong><small>Choose a nearby lab or home sample collection.</small><b>Explore tests '+icon('arrow')+'</b></span></a>');
    home.prepend(top);
    // Keep the original live finder DOM and its in-flight result node intact.
    if(finder){finder.classList.add('dv-live-finder');top.append(finder);}
    if(greeting)greeting.classList.add('dv-greeting');
    const demo=document.createElement('details');demo.className='dv-legacy';demo.innerHTML='<summary>More features &amp; sample catalogue</summary>';
    for(const el of old)if(el!==finder&&el!==search)demo.append(el);
    home.append(demo);
  }
  function decorateCare(app,view,param){
    if(!['labbook','bptbook'].includes(view))return;
    const page=app.querySelector('.c-home');
    if(!page||page.querySelector('.dv-care-hero'))return;
    const kind=view==='labbook'?'lab':'physio';
    const step=param==='therapy'?1:param==='details'?2:0;
    const steps=['Choose centre',kind==='lab'?'Choose tests':'Choose therapy','Patient & appointment'];
    insert(page,'<ol class="dv-booking-steps" aria-label="Booking steps">'+steps.map((label,i)=>'<li'+(i===step?' aria-current="step"':'')+(i<step?' class="done"':'')+'>'+label+'</li>').join('')+'</ol>','afterbegin');
    if(!param){
      const heading=page.querySelector(':scope > h2');
      if(heading){
        const intro=heading.nextElementSibling;
        const banner=document.createElement('div');banner.className='dv-care-hero dv-care-'+kind;
        const copy=document.createElement('div');copy.className='dv-care-copy';
        copy.append(heading);
        if(intro?.tagName==='P')copy.append(intro);
        banner.append(copy);page.prepend(banner);
      }
    }
  }
  // Existing dispatch RPC remains the sole source of OTP and status. Only decorate its rendered status.
  const dispatchLoad=P.loadDispatchCards;
  P.loadDispatchCards=async function(staff){
    const result=await dispatchLoad.apply(this,arguments);
    if(staff)return result;
    const milestones=['Accepted','Preparing','Rider assigned','Out for delivery','Delivered'];
    const statusIndex={'Accepted':0,'Preparing Order':1,'Ready to Dispatch · Searching for Rider':1,'Rider Assigned':2,'Rider En Route to Pharmacy':2,'Pickup Verified · Out for Delivery':3,'Pending Physical Verification':3,'Delivered / Completed':4};
    document.querySelectorAll('[data-dd-card]').forEach(card=>{
      const status=card.querySelector('p:first-child strong');
      const stage=statusIndex[status?.textContent.trim()];
      if(stage===undefined||card.querySelector('.dv-delivery-progress'))return;
      insert(status.parentElement,'<ol class="dv-delivery-progress" aria-label="Delivery progress">'+milestones.map((label,i)=>'<li'+(i===stage?' aria-current="step"':'')+(i<stage?' class="done"':'')+'><span></span>'+label+'</li>').join('')+'</ol>','afterend');
    });
    return result;
  };
  const original=P.viewCustomer;
  P.viewCustomer=function(app,view,param){
    const result=original.apply(this,arguments);
    // GPS gate is intentionally never bypassed or replaced.
    if(app.querySelector('.dm-locate'))return result;
    if(!app.querySelector('.mob-content'))return result;
    decorateShell(app,view);
    if(view==='home'||!view)decorateHome(app,this);
    decorateCare(app,view,param);
    return result;
  };
})();
