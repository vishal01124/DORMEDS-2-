/* DORMEDS physiotherapy booking and service-centre request dashboard. */
(() => {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const dateMin = () => { const d=new Date(); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };

  Object.assign(DormedsApp.prototype, {
    _dmPhysioVisitType: 'home',
    _dmPhysioSlot: null,
    _dmPhysioSlots: [],

    cBptBook(stage) {
      if (stage !== 'details') {
        this._dmPhysioVisitType = this._dmPhysioVisitType || 'home';
        return `<div class="c-home">
          <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🧘 Book Physiotherapy</h2>
          <p style="color:var(--text-secondary);margin-bottom:var(--s-4)">Choose how you want to visit, then select a nearby centre and therapy.</p>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-3);margin-bottom:var(--s-4)">
            <button type="button" class="card" onclick="A.setPhysioVisitType('home')" id="dm-physio-home" style="padding:var(--s-4);text-align:center;border:2px solid ${this._dmPhysioVisitType==='home'?'var(--primary)':'var(--border)'}">
              <div style="font-size:28px">🏠</div><strong>Home Visit</strong>
            </button>
            <button type="button" class="card" onclick="A.setPhysioVisitType('clinic')" id="dm-physio-clinic" style="padding:var(--s-4);text-align:center;border:2px solid ${this._dmPhysioVisitType==='clinic'?'var(--primary)':'var(--border)'}">
              <div style="font-size:28px">🏥</div><strong>Clinic Visit</strong>
            </button>
          </div>
          ${this._dmNearbyPanel ? this._dmNearbyPanel('physio') : '<p>Nearby centre finder unavailable.</p>'}
        </div>`;
      }
      const centre = this._dmNearbySelected?.physio;
      if (!centre || !centre.selectedService) return `<div class="c-home"><h2>Choose a centre and therapy first</h2><button class="btn btn-p" onclick="location.hash='#/customer/bptbook'">Back to centres</button></div>`;
      return `<div class="c-home">
        <button class="btn btn-g btn-sm" onclick="location.hash='#/customer/bptbook'" style="margin-bottom:var(--s-3)">← Change centre or therapy</button>
        <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🧘 Patient & Visit Details</h2>
        <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:var(--s-4)">Your request will remain pending until the centre accepts it.</p>
        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3>Selected centre</h3><strong>${esc(centre.name)}</strong>
          <p style="font-size:var(--text-sm);color:var(--text-secondary)">${esc(centre.address)}</p>
          <p style="margin-top:6px"><strong>Therapy:</strong> ${esc(centre.selectedService)}</p>
          <p><strong>Visit:</strong> ${this._dmPhysioVisitType==='home'?'Home Visit':'Clinic Visit'}</p>
          <p><strong>Charges:</strong> ${centre.charge == null ? 'To be confirmed by centre' : '₹'+Number(centre.charge).toFixed(2)}</p>
        </div>
        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3 style="margin-bottom:var(--s-3)">Patient details</h3>
          <div class="inp-grp"><label>Patient Full Name *</label><input class="inp" id="phy-name" maxlength="120" autocomplete="name" placeholder="Full name"/></div>
          <div class="inp-grp" style="margin-top:var(--s-3)"><label>Mobile Number *</label><input class="inp" id="phy-phone" type="tel" inputmode="numeric" maxlength="10" value="${esc(this.user?.phone || '')}" placeholder="10-digit mobile number"/></div>
          <div class="inp-grp" style="margin-top:var(--s-3)"><label>Age (optional)</label><input class="inp" id="phy-age" type="number" min="1" max="120" placeholder="Age"/></div>
          <div class="inp-grp" style="margin-top:var(--s-3)"><label>Medical Condition / Reason *</label><textarea class="inp" id="phy-condition" rows="2" maxlength="1000" placeholder="Briefly describe why physiotherapy is needed"></textarea></div>
          <div class="inp-grp" style="margin-top:var(--s-3)"><label>Notes for physiotherapist (optional)</label><textarea class="inp" id="phy-notes" rows="2" maxlength="1000" placeholder="Any additional information"></textarea></div>
        </div>
        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3 style="margin-bottom:var(--s-3)">Visit details</h3>
          ${this._dmPhysioVisitType==='home' ? `
            <div class="inp-grp"><label>Complete Residential Address *</label><textarea class="inp" id="phy-address" rows="3" placeholder="House / flat, street, area, city, PIN code"></textarea></div>
            <div class="inp-grp" style="margin-top:var(--s-3)"><label>Landmark</label><input class="inp" id="phy-landmark" placeholder="Nearby landmark (optional)"/></div>
            <p style="font-size:var(--text-xs);color:var(--text-secondary);margin-top:8px">Payment: Pay at Home</p>
          ` : `
            <div><strong>Clinic address</strong><p style="color:var(--text-secondary);font-size:var(--text-sm)">${esc(centre.address || 'Centre address not provided')}</p></div>
            <p style="font-size:var(--text-xs);color:var(--text-secondary);margin-top:8px">Payment: Pay at Centre</p>
          `}
          <div class="inp-grp" style="margin-top:var(--s-3)"><label>Preferred Appointment Date *</label><input class="inp" id="phy-date" type="date" min="${dateMin()}" value="${dateMin()}" onchange="A.clearPhysioSlots()"/></div>
          <button class="btn btn-g btn-block" style="margin-top:var(--s-3)" onclick="A.loadPhysioSlots()">Show available time slots</button>
          <div id="phy-slot-list" style="margin-top:var(--s-3)"><p style="font-size:var(--text-sm);color:var(--text-secondary)">Choose a date and load slots available at this centre.</p></div>
        </div>
        <div id="phy-summary" style="display:none" class="card card-i"></div>
        <div id="phy-form-error" style="display:none;color:var(--error);margin:var(--s-3) 0"></div>
        <button class="btn btn-p btn-block btn-lg" onclick="A.reviewPhysioBooking()">Review Booking</button>
        <button class="btn btn-g btn-block" style="margin-top:var(--s-2)" onclick="location.hash='#/customer/bptbook'">Cancel</button>
      </div>`;
    },

    setPhysioVisitType(type) {
      this._dmPhysioVisitType = type === 'clinic' ? 'clinic' : 'home';
      this._dmNearbySelected = this._dmNearbySelected || {};
      delete this._dmNearbySelected.physio;
      this._dmPhysioSlot = null;
      this.route();
    },

    clearPhysioSlots() {
      this._dmPhysioSlot=null;this._dmPhysioSlots=[];
      const root=document.getElementById('phy-slot-list');
      if(root)root.innerHTML='<p style="font-size:var(--text-sm);color:var(--text-secondary)">Date changed. Load slots again for the selected date.</p>';
    },

    async loadPhysioSlots() {
      const centre = this._dmNearbySelected?.physio;
      const date = document.getElementById('phy-date')?.value;
      const root = document.getElementById('phy-slot-list');
      if (!centre || !date || date < dateMin()) { if(root)root.textContent='Select a valid appointment date.'; return; }
      root.innerHTML = '<p class="dm-nearby-state">Loading this centre’s available slots…</p>';
      const { data, error } = await window.supabase.rpc('get_available_physio_slots',{p_centre_id:centre.id,p_date:date});
      if (error) { root.textContent = error.message; return; }
      this._dmPhysioSlots = data || [];
      this._dmPhysioSlot = null;
      if (!this._dmPhysioSlots.length) {
        root.innerHTML = '<p style="font-size:var(--text-sm);color:var(--text-secondary)">No available slots are published for this date. Choose another date.</p>';
        return;
      }
      root.innerHTML = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px">'+this._dmPhysioSlots.map((s,i)=>`
        <button type="button" class="btn btn-g btn-sm" id="phy-slot-${i}" onclick="A.selectPhysioSlot(${i})">${esc(String(s.slot_start||'').slice(0,5))} – ${esc(String(s.slot_end||'').slice(0,5))}</button>
      `).join('')+'</div>';
    },

    selectPhysioSlot(index) {
      const slot = this._dmPhysioSlots[index];
      if (!slot) return;
      this._dmPhysioSlot = slot;
      this._dmPhysioSlots.forEach((_,i)=>{
        const el=document.getElementById('phy-slot-'+i);
        if(el){el.classList.toggle('btn-p',i===index);el.classList.toggle('btn-g',i!==index);}
      });
    },

    reviewPhysioBooking() {
      const get = id => document.getElementById(id)?.value?.trim() || '';
      const name=get('phy-name'), phone=get('phy-phone'), condition=get('phy-condition');
      const age=get('phy-age'), notes=get('phy-notes'), address=get('phy-address'), landmark=get('phy-landmark');
      const date=get('phy-date'), centre=this._dmNearbySelected?.physio, slot=this._dmPhysioSlot;
      let error='';
      if(!name) error='Enter patient full name.';
      else if(!/^[6-9]\d{9}$/.test(phone)) error='Enter a valid 10-digit Indian mobile number.';
      else if(age && (!Number.isInteger(Number(age)) || Number(age)<1 || Number(age)>120)) error='Enter a valid age.';
      else if(!condition) error='Enter the medical condition or reason for physiotherapy.';
      else if(this._dmPhysioVisitType==='home' && !address) error='Enter the complete home address.';
      else if(!date || date<dateMin()) error='Choose a valid appointment date.';
      else if(!slot) error='Select an available time slot.';
      const errorEl=document.getElementById('phy-form-error');
      if(error){errorEl.textContent=error;errorEl.style.display='block';return;}
      errorEl.style.display='none';
      const pay=this._dmPhysioVisitType==='home'?'Pay at Home':'Pay at Centre';
      const summary=document.getElementById('phy-summary');
      summary.style.display='block';
      summary.innerHTML=`<h3 style="margin-bottom:var(--s-2)">Booking Summary</h3>
        <p><strong>Patient:</strong> ${esc(name)} · ${esc(phone)}</p>
        <p><strong>Centre:</strong> ${esc(centre.name)}</p><p><strong>Therapy:</strong> ${esc(centre.selectedService)}</p>
        <p><strong>Visit:</strong> ${this._dmPhysioVisitType==='home'?'Home Visit':'Clinic Visit'}</p>
        <p><strong>Address:</strong> ${esc(this._dmPhysioVisitType==='home'?address:centre.address)}</p>
        <p><strong>Date & time:</strong> ${esc(date)} · ${esc(slot.slot_start.slice(0,5))}–${esc(slot.slot_end.slice(0,5))}</p>
        <p><strong>Charges:</strong> ${centre.charge==null?'To be confirmed by centre':'₹'+Number(centre.charge).toFixed(2)}</p>
        <p><strong>Payment:</strong> ${pay} · Status Pending</p>
        <p style="margin-top:8px;color:var(--warning)">Status after submission: Pending Confirmation. The centre must accept your request.</p>
        <button class="btn btn-p btn-block" style="margin-top:var(--s-3)" onclick="A.confirmPhysioBooking()">Confirm Booking Request</button>`;
      summary.scrollIntoView({behavior:'smooth',block:'center'});
    },

    async confirmPhysioBooking() {
      const get = id => document.getElementById(id)?.value?.trim() || '';
      const centre=this._dmNearbySelected?.physio, slot=this._dmPhysioSlot;
      if(!centre || !slot) return this.toast('Select a centre, therapy and available slot.','error');
      const payload = {
        p_centre_id: centre.id, p_therapy: centre.selectedService,
        p_visit_type: this._dmPhysioVisitType, p_patient_name: get('phy-name'),
        p_patient_phone: '+91'+get('phy-phone'), p_patient_age: get('phy-age')?Number(get('phy-age')):null,
        p_medical_condition: get('phy-condition'), p_patient_notes: get('phy-notes') || null,
        p_home_address: this._dmPhysioVisitType==='home'?get('phy-address'):null,
        p_landmark: this._dmPhysioVisitType==='home'?get('phy-landmark'):null,
        p_appointment_date: get('phy-date'), p_slot_start: slot.slot_start,
        p_slot_end: slot.slot_end, p_payment_method: this._dmPhysioVisitType==='home'?'pay_at_home':'pay_at_centre'
      };
      const button=document.querySelector('#phy-summary button');
      if(button){button.disabled=true;button.textContent='Submitting…';}
      const { data, error } = await window.supabase.rpc('create_physio_booking', payload);
      if(error){this.toast(error.message || 'Unable to submit booking.','error');if(button){button.disabled=false;button.textContent='Confirm Booking Request';}return;}
      const root=document.querySelector('.c-home');
      root.innerHTML=`<div class="card" style="padding:var(--s-6);text-align:center">
        <div style="font-size:44px">✅</div><h2>Booking Request Submitted</h2>
        <p style="margin-top:var(--s-2)">Booking ID: <strong>${esc(data.booking_code)}</strong></p>
        <p>Status: <strong>Pending Confirmation</strong></p>
        <p style="margin-top:var(--s-3)">Centre: ${esc(centre.name)}</p><p>Contact: ${esc(centre.phone || 'Contact details unavailable')}</p>
        <p>Therapy: ${esc(centre.selectedService)}</p><p>Appointment: ${esc(payload.p_appointment_date)} · ${esc(slot.slot_start.slice(0,5))}</p>
        <p>Patient: ${esc(payload.p_patient_name)} · ${esc(payload.p_patient_phone)}</p><p>Address: ${esc(this._dmPhysioVisitType==='home'?payload.p_home_address:centre.address)}</p><p>Reason: ${esc(payload.p_medical_condition)}</p>
        <p style="color:var(--text-secondary);margin-top:var(--s-3)">Payment status: Pending. Pay ${this._dmPhysioVisitType==='home'?'at Home':'at Centre'} after service as arranged.</p>
        <button class="btn btn-p btn-block" style="margin-top:var(--s-4)" onclick="location.hash='#/customer/services'">Back to Services</button>
      </div>`;
      this.toast('Booking request sent to the centre.','success');
      this._subscribePhysioNotifications();
    },

    cServices() {
      return `<div class="c-home">
        <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🏥 Healthcare Services</h2>
        <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:var(--s-4)">Book services from nearby subscribed centres.</p>
        <div class="service-tile" onclick="location.hash='#/customer/bptbook'" style="background:linear-gradient(135deg,#1E40AF,#3B82F6);border-radius:var(--r-xl);padding:var(--s-6);cursor:pointer;margin-bottom:var(--s-4)">
          <div style="font-size:36px">🧘</div><h3 style="color:#fff">Physiotherapy</h3><p style="color:rgba(255,255,255,.8)">Home visits and clinic appointments</p>
        </div>
        <div class="card" style="padding:var(--s-4)">
          <h3>My Physiotherapy Bookings</h3>
          <p style="color:var(--text-secondary);font-size:var(--text-sm)">View requests, acceptance status and rejected appointments.</p>
          <button class="btn btn-p" style="margin-top:var(--s-3)" onclick="location.hash='#/customer/physio-bookings'">View My Bookings</button>
        </div>
        <div class="service-tile" onclick="location.hash='#/customer/labbook'" style="background:linear-gradient(135deg,#14532D,#16A34A);border-radius:var(--r-xl);padding:var(--s-5);cursor:pointer;margin-top:var(--s-4)">
          <div style="font-size:32px">🧪</div><h3 style="color:#fff">Lab Tests</h3><p style="color:rgba(255,255,255,.8)">Book diagnostic tests and home collection</p>
        </div>
        <button class="btn btn-g" style="margin-top:12px" onclick="location.hash='#/customer/lab-bookings'">My Laboratory Bookings</button>
      </div>`;
    },

    cPhysioBookings() {
      setTimeout(() => this.loadCustomerPhysioBookings(), 0);
      return `<div class="c-home"><h2 style="font-size:var(--text-xl)">My Physiotherapy Bookings</h2><div id="my-physio-bookings" style="margin-top:var(--s-4)">Loading your bookings…</div><button class="btn btn-p" style="margin-top:var(--s-4)" onclick="location.hash='#/customer/bptbook'">Book another appointment</button></div>`;
    },

    async loadCustomerPhysioBookings() {
      const root=document.getElementById('my-physio-bookings');
      if(!root)return;
      const {data,error}=await window.supabase.from('physio_bookings')
        .select('id,booking_code,centre_name,centre_phone,centre_address,therapy,visit_type,patient_name,appointment_date,slot_start,slot_end,charge,payment_method,payment_status,status,created_at')
        .order('created_at',{ascending:false});
      if(error){root.textContent=error.message;return;}
      root.innerHTML=(data||[]).map(b=>`
        <div class="card" style="padding:var(--s-4);margin:var(--s-3) 0">
          <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(b.booking_code)}</strong><span class="badge ${b.status==='accepted'?'badge-s':b.status==='rejected'?'badge-e':'badge-w'}">${esc(b.status.replaceAll('_',' '))}</span></div>
          <p><strong>${esc(b.centre_name)}</strong> · ${esc(b.centre_phone||'')}</p><p>${esc(b.therapy)} · ${b.visit_type==='home'?'Home Visit':'Clinic Visit'}</p>
          <p>${esc(b.appointment_date)} · ${esc(String(b.slot_start||'').slice(0,5))}–${esc(String(b.slot_end||'').slice(0,5))}</p>
          <p>Payment: ${esc(b.payment_status)} · ${b.charge==null?'Charge to be confirmed':'₹'+b.charge}</p>
          ${['pending_confirmation','accepted'].includes(b.status)&&b.payment_status==='pending'?'<button class="btn btn-g btn-sm" onclick="A.cancelCareBooking(\'physio\',\''+b.id+'\')">Cancel booking</button>':''}
          ${b.status==='rejected'?'<p style="color:var(--warning);margin-top:8px">The centre could not accept this slot. Please choose another available slot or centre.</p><button class="btn btn-p btn-sm" style="margin-top:8px" onclick="location.hash=\'#/customer/bptbook\'">Choose another slot / centre</button>':''}
        </div>`).join('')||'<p>No physiotherapy bookings yet.</p>';
      this._subscribePhysioNotifications();
    },

    _subscribePhysioNotifications() {
      if(this._physioNotifyChannel || !this.user?.id) return;
      this._physioNotifyChannel=window.supabase.channel('physio-notifications-'+this.user.id)
        .on('postgres_changes',{event:'INSERT',schema:'public',table:'user_notifications',filter:'user_id=eq.'+this.user.id},payload=>{
          const n=payload.new||{};
          this.toast(n.title+': '+n.body,'info');
          const panel=document.getElementById('care-notifications');if(panel)this.loadCareNotifications?.(panel.parentElement);
          if(document.getElementById('my-physio-bookings'))this.loadCustomerPhysioBookings();
          if(document.getElementById('my-lab-bookings'))this.loadCareCustomerBookings('lab');
        }).subscribe();
    },

    async viewServiceCentreBookings(app) {
      const profile=await this._refreshAuthenticatedProfile();
      if(!profile || profile.role!=='service_centre'){
        this.viewStaffStatus('Centre Admin access required',this._staffAccessIssue||'Ask Super Admin to approve your centre account.',true);return;
      }
      if(!profile.centre_id){
        this.viewStaffStatus('Centre not assigned','Ask Super Admin to link your account to an existing physiotherapy centre or laboratory.',true);return;
      }
      const currentHash=location.hash;
      const {data:centre,error:centreError}=await window.supabase.from('service_centres').select('id,name,category,auth_user_id,subscription_status,subscription_end').eq('id',profile.centre_id).maybeSingle();
      if(location.hash!==currentHash||this.user?.id!==profile.user_id)return;
      if(centreError||!centre||centre.auth_user_id!==profile.user_id){
        this.viewStaffStatus('Centre assignment unavailable','Your assigned centre could not be verified. Ask Super Admin to check the centre link, then retry.',true);return;
      }
      // Approved accounts can open their assigned centre even with an inactive public listing.
      if(centre.subscription_status && (centre.subscription_status!=='active'||!centre.subscription_end||centre.subscription_end<dateMin())){
        app.innerHTML='<div class="dash"><main class="main"><header class="main-head"><h1>'+esc(centre.name)+'</h1></header><div class="main-body"><div class="card" style="padding:20px"><h2>Centre Admin access approved</h2><p>Centre type: '+esc(centre.category==='physio'?'Physiotherapy':'Laboratory')+'</p><p>Your account is linked. Public listing is not active. Ask Super Admin to activate the centre listing before managing bookings or services.</p><button class="btn btn-p" onclick="A.route()">Check status</button> <button class="btn btn-g" onclick="location.hash=\'#/centre-password-reset\'">Set / change password</button> <button class="btn btn-g" onclick="A.logout()">Sign out</button></div></div></main></div>';
        return;
      }
      const isPhysio=centre.category==='physio';
      if(!isPhysio&&centre.category!=='lab'){this.viewStaffStatus('Unknown centre category','Ask Super Admin to verify the assigned category.',true);return;}
      const {data:bookings,error}=isPhysio?await window.supabase.from('physio_bookings')
        .select('id,booking_code,centre_name,centre_phone,centre_address,therapy,visit_type,patient_name,patient_phone,patient_age,medical_condition,patient_notes,home_address,landmark,appointment_date,slot_start,slot_end,charge,payment_method,payment_status,status,created_at')
        .eq('centre_id',profile.centre_id).order('created_at',{ascending:false}):{data:[],error:null};
      const {data:slots,error:slotsError}=!isPhysio?await window.supabase.from('service_centre_slots')
        .select('id,slot_date,slot_start,slot_end,capacity,active')
        .eq('centre_id',profile.centre_id).order('slot_date',{ascending:true}):{data:[],error:null};
      const {data:services,error:servicesError}=await window.supabase.from('service_centre_services')
        .select('id,service_name,charge,active').eq('centre_id',profile.centre_id);
      if(location.hash!==currentHash||this.user?.id!==profile.user_id)return;
      app.innerHTML=`<div class="dash"><aside class="side"><div class="side-head"><span class="side-brand">DORMEDS Centre</span></div><div class="side-foot"><div class="side-link" onclick="A.logout()">Logout</div></div></aside>
        <main class="main"><header class="main-head"><h1>${esc(centre.name)} — ${centre.category==='lab'?'Laboratory':'Physiotherapy'}</h1><div style="display:flex;gap:8px"><button class="btn btn-g btn-sm" onclick="A.route()">Refresh</button><button class="btn btn-g btn-sm" onclick="location.hash=\'#/centre-password-reset\'">Change password</button><button class="btn btn-g btn-sm" onclick="A.logout()">Sign out</button></div></header><div class="main-body page">
        ${isPhysio?`<h2>Physiotherapy booking requests</h2>${error?'<p class="badge badge-e">Unable to load requests</p>':(bookings||[]).map(b=>`
          <div class="card" style="padding:var(--s-4);margin:var(--s-3) 0">
            <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>${esc(b.booking_code)}</strong><span class="badge ${b.status==='accepted'?'badge-s':b.status==='rejected'?'badge-e':'badge-w'}">${esc(b.status)}</span></div>
            <p><strong>${esc(b.patient_name)}</strong> · ${esc(b.patient_phone)} ${b.patient_age?'· '+b.patient_age+' yrs':''}</p>
            <p>${esc(b.therapy)} · ${b.visit_type==='home'?'Home Visit':'Clinic Visit'}</p>
            <p>${esc(b.appointment_date)} · ${esc(String(b.slot_start||'').slice(0,5))}–${esc(String(b.slot_end||'').slice(0,5))}</p>
            <p>Condition: ${esc(b.medical_condition)}</p><p>Notes: ${esc(b.patient_notes||'—')}</p><p>Address: ${esc(b.home_address||b.centre_address||'Clinic visit')} · Landmark: ${esc(b.landmark||'—')}</p>
            <p>Payment: ${esc(b.payment_method)} · ${esc(b.payment_status)} · ${b.charge==null?'Charge not set':'₹'+b.charge}</p>
            ${b.status==='pending_confirmation'?'<div style="display:flex;gap:8px;margin-top:12px"><button class="btn btn-p btn-sm" onclick="A.updatePhysioRequest(\''+b.id+'\',\'accepted\')">Accept</button><button class="btn btn-g btn-sm" onclick="A.updatePhysioRequest(\''+b.id+'\',\'rejected\')">Reject</button></div>':''}${['pending_confirmation','accepted'].includes(b.status)?`<details style="margin-top:12px"><summary>Change appointment time</summary><label>New date <input class="inp" id="reschedule-date-${esc(b.id)}" type="date" min="${dateMin()}" value="${esc(b.appointment_date||'')}"></label><label>New time (IST) <input class="inp" id="reschedule-time-${esc(b.id)}" type="time" step="1800" value="${esc(String(b.slot_start||'').slice(0,5))}"></label><button class="btn btn-p btn-sm" onclick="A.reschedulePhysioRequest('${esc(b.id)}')">Change time & confirm</button></details>`:''}${b.status==='accepted'?'<button class="btn btn-s btn-sm" onclick="A.completeCareBooking(\'physio\',\''+b.id+'\')">Mark completed</button>':''}${b.payment_status==='pending' && ['accepted','completed'].includes(b.status)?'<button class="btn btn-s btn-sm" style="margin-top:8px" onclick="A.markPhysioPaymentPaid(\''+b.id+'\')">Mark payment received</button>':''}
          </div>`).join('')||'<p>No physiotherapy requests yet.</p>'}<p style="margin-top:12px">Patients choose their preferred time automatically. Accept, reject or reschedule each request; no slots to publish.</p>`:''}
        ${!isPhysio?`<hr style="margin:var(--s-5) 0"/>
        <h2>Publish available time slots</h2><div class="card" style="padding:var(--s-4);margin-top:var(--s-3)">
          <label>Date</label><input class="inp" id="centre-slot-date" type="date" min="${dateMin()}"/>
          <label style="display:block;margin-top:8px">Start time</label><input class="inp" id="centre-slot-start" type="time"/>
          <label style="display:block;margin-top:8px">End time</label><input class="inp" id="centre-slot-end" type="time"/>
          <label style="display:block;margin-top:8px">Capacity</label><input class="inp" id="centre-slot-capacity" type="number" min="1" max="50" value="1"/>
          <button class="btn btn-p" style="margin-top:12px" onclick="A.addCentreSlot()">Publish slot</button>
        </div>
        <h3 style="margin-top:var(--s-4)">Published slots</h3>${slotsError?'<p>Unable to load slots. Refresh to retry.</p>':''}${(slots||[]).map(s=>`<p>${esc(s.slot_date)} · ${esc(String(s.slot_start||'').slice(0,5))}–${esc(String(s.slot_end||'').slice(0,5))} · Capacity ${s.capacity} · ${s.active?'Active':'Inactive'}</p>`).join('')}`:''}
        <hr style="margin:var(--s-5) 0"/><h2>Services & charges</h2>
        <div class="card" style="padding:var(--s-4);margin-top:var(--s-3)">
          <label>${isPhysio?'Therapy name':'Laboratory test name'}</label><input class="inp" id="centre-service-name" placeholder="${isPhysio?'e.g. Sports injury rehabilitation':'e.g. Complete blood count'}"/>
          <label style="display:block;margin-top:8px">Charge (₹, optional)</label><input class="inp" id="centre-service-charge" type="number" min="0" step="0.01" placeholder="Leave blank if not configured"/>
          <button class="btn btn-p" style="margin-top:12px" onclick="A.addCentreService()">Save service</button>
        </div>
        ${servicesError?'<p>Unable to load services. Refresh to retry.</p>':''}${(services||[]).map(s=>`<p>${esc(s.service_name)} · ${s.charge==null?'Charge not set':'₹'+s.charge} · ${s.active?'Active':'Inactive'}</p>`).join('')}
        </div></main></div>`;
      if(isPhysio&&!this._centreBookingChannel) this._centreBookingChannel=window.supabase.channel('centre-physio-'+profile.centre_id).on('postgres_changes',{event:'INSERT',schema:'public',table:'physio_bookings',filter:'centre_id=eq.'+profile.centre_id},()=>{if(location.hash.startsWith('#/service-centre'))this.viewServiceCentreBookings(document.getElementById('app'));}).subscribe();
    },

    async updatePhysioRequest(id,status) {
      const {error}=await window.supabase.rpc('set_physio_booking_status',{p_booking_id:id,p_status:status});
      if(error){this.toast(error.message,'error');return;}
      this.toast('Booking '+status+'. Patient notification created.','success');
      this.viewServiceCentreBookings(document.getElementById('app'));
    },

    async reschedulePhysioRequest(id) {
      const date=document.getElementById('reschedule-date-'+id)?.value,time=document.getElementById('reschedule-time-'+id)?.value;
      if(!date||date<dateMin()||!/^([01]\d|2[0-3]):(00|30)$/.test(time||''))return this.toast('Choose a future date and a time on the hour or half-hour.','error');
      if(this._reschedulingPhysio||!window.confirm('Confirm this new appointment time? The patient will receive an in-app notification.'))return;
      this._reschedulingPhysio=true;
      try{
        const {error}=await window.supabase.rpc('reschedule_physio_booking',{p_booking_id:id,p_date:date,p_start:time});
        if(error)throw error;
        this.toast('Appointment time changed. Patient notified.','success');
        if(location.hash.startsWith('#/service-centre'))await this.viewServiceCentreBookings(document.getElementById('app'));
      }catch(e){this.toast(e.message||'Unable to change appointment. Refresh to check the saved result.','error');}
      finally{this._reschedulingPhysio=false;}
    },

    async markPhysioPaymentPaid(id) {
      if(!window.confirm('Confirm that payment was actually received and verified.'))return;
      const {error}=await window.supabase.rpc('set_physio_payment_paid',{p_booking_id:id});
      if(error){this.toast(error.message,'error');return;}
      this.toast('Payment marked paid after centre verification.','success');
      this.viewServiceCentreBookings(document.getElementById('app'));
    },

    async addCentreSlot() {
      const profile=await this._refreshAuthenticatedProfile();
      const {data:centre}=await window.supabase.from('service_centres').select('category').eq('id',profile?.centre_id).maybeSingle();
      if(centre?.category!=='lab')return this.toast('Physiotherapy uses patient-selected appointment requests.','error');
      const date=document.getElementById('centre-slot-date')?.value;
      const start=document.getElementById('centre-slot-start')?.value;
      const end=document.getElementById('centre-slot-end')?.value;
      const capacity=Number(document.getElementById('centre-slot-capacity')?.value||1);
      if(!date||!start||!end||start>=end||date<dateMin()||!Number.isInteger(capacity)||capacity<1){this.toast('Enter a valid date, time range and capacity.','error');return;}
      const {error}=await window.supabase.from('service_centre_slots').insert({centre_id:profile.centre_id,slot_date:date,slot_start:start,slot_end:end,capacity,active:true});
      if(error){this.toast(error.message,'error');return;}
      this.toast('Availability slot published.','success');
      this.viewServiceCentreBookings(document.getElementById('app'));
    },

    async addCentreService() {
      const profile=await this._refreshAuthenticatedProfile();
      const name=document.getElementById('centre-service-name')?.value?.trim();
      const chargeValue=document.getElementById('centre-service-charge')?.value;
      const charge=chargeValue===''?null:Number(chargeValue);
      if(!name|| (charge!==null&&(!Number.isFinite(charge)||charge<0))){this.toast('Enter a valid service name and charge.','error');return;}
      const {error}=await window.supabase.from('service_centre_services').upsert({centre_id:profile.centre_id,service_name:name,charge,active:true},{onConflict:'centre_id,service_name'});
      if(error){this.toast(error.message,'error');return;}
      this.toast('Service saved.','success');
      this.viewServiceCentreBookings(document.getElementById('app'));
    }
  });

  const originalSelect = DormedsApp.prototype.selectNearbyService;
  if(typeof originalSelect==='function'){
    DormedsApp.prototype.selectNearbyService=function(kind,id,index){
      const visitType=this._dmPhysioVisitType||'home';
      originalSelect.call(this,kind,id,index);
      if(kind==='physio' && this._dmNearbySelected?.physio) {
        const selected=this._dmNearbySelected.physio;
        selected.visitType=visitType;
        window.supabase.from('service_centre_services').select('charge')
          .eq('centre_id',selected.id).eq('service_name',selected.selectedService).maybeSingle()
          .then(({data})=>{selected.charge=data?.charge ?? null;if(location.hash.includes('/bptbook/details'))this.route();});
      }
    };
  }
})();
