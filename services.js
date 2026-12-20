// =====================================================================
// DORMEDS 3.0 — BPT & Lab Services
// Physiotherapy booking, Lab test booking, Reports
// =====================================================================

Object.assign(DormedsApp.prototype, {

  // ===== SERVICES HUB =====
  cServices() {
    const { active, plan } = this._guestBrowsing?{active:false,plan:null}:this.db.checkSubscription(this.user?.id);
    const bptBookings = this._guestBrowsing?[]:this.db.get('bpt_bookings').filter(b => b.userId === this.user?.id);
    const labBookings = this._guestBrowsing?[]:this.db.get('lab_bookings').filter(b => b.userId === this.user?.id);

    return `<div class="c-home">
      <div style="margin-bottom:var(--s-5)">
        <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-1)">🏥 Healthcare Services</h2>
        <p style="color:var(--text-secondary);font-size:var(--text-sm)">Book physiotherapy sessions, lab tests, and more from home.</p>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:var(--s-4);margin-bottom:var(--s-6)">
        <div class="service-tile" onclick="location.hash='#/customer/bptbook'" style="background:linear-gradient(135deg,#1E40AF,#3B82F6);border-radius:var(--r-xl);padding:var(--s-6);cursor:pointer;position:relative;overflow:hidden">
          <div style="position:absolute;top:-10px;right:-10px;font-size:80px;opacity:.12">🦴</div>
          <div class="sub-lock-badge" style="background:#22C55E">✅ Free for All</div>
          <div style="font-size:40px;margin-bottom:var(--s-3)">🧘</div>
          <h3 style="color:#fff;margin-bottom:var(--s-1)">Physiotherapy</h3>
          <p style="color:rgba(255,255,255,.8);font-size:var(--text-sm);margin-bottom:var(--s-3)">Home & clinic BPT sessions by certified therapists</p>
          <div style="display:flex;gap:var(--s-2);flex-wrap:wrap">
            <span style="background:rgba(255,255,255,.15);color:#fff;font-size:11px;padding:4px 10px;border-radius:var(--r-full)">Free Sessions</span>
            <span style="background:rgba(255,255,255,.15);color:#fff;font-size:11px;padding:4px 10px;border-radius:var(--r-full)">Home Visit Available</span>
          </div>
        </div>
        <div class="service-tile" onclick="location.hash='#/customer/labbook'" style="background:linear-gradient(135deg,#14532D,#16A34A);border-radius:var(--r-xl);padding:var(--s-6);cursor:pointer;position:relative;overflow:hidden">
          <div style="position:absolute;top:-10px;right:-10px;font-size:80px;opacity:.12">🔬</div>
          <div class="sub-lock-badge" style="background:#22C55E">${active?'Priority Slots':'Open Access'}</div>
          <div style="font-size:40px;margin-bottom:var(--s-3)">🧪</div>
          <h3 style="color:#fff;margin-bottom:var(--s-1)">Lab Tests</h3>
          <p style="color:rgba(255,255,255,.8);font-size:var(--text-sm);margin-bottom:var(--s-3)">Blood tests, X-rays, and more with home sample collection</p>
          <div style="display:flex;gap:var(--s-2);flex-wrap:wrap">
            <span style="background:rgba(255,255,255,.15);color:#fff;font-size:11px;padding:4px 10px;border-radius:var(--r-full)">From ₹200</span>
            <span style="background:rgba(255,255,255,.15);color:#fff;font-size:11px;padding:4px 10px;border-radius:var(--r-full)">Home Collection</span>
          </div>
        </div>
      </div>

      ${bptBookings.length?`
      <div class="sec-h"><h3>🧘 My BPT Sessions</h3><span class="see-all" onclick="location.hash='#/customer/bptbook'">Book More</span></div>
      ${bptBookings.map(b=>`
        <div class="card" style="margin-bottom:var(--s-3);padding:var(--s-4)">
          <div style="display:flex;align-items:center;gap:var(--s-3)">
            <div style="width:48px;height:48px;background:linear-gradient(135deg,#1E40AF,#3B82F6);border-radius:var(--r-md);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🧘</div>
            <div style="flex:1">
              <div style="font-weight:600">${b.therapist}</div>
              <div style="font-size:var(--text-sm);color:var(--text-secondary)">${b.day} · ${b.slot} · ${b.visitType==='home'?'🏠 Home Visit':'🏥 Clinic'}</div>
              <div style="font-size:11px;color:var(--text-muted)">Condition: ${b.condition}</div>
            </div>
            <div style="text-align:right">
              <span class="badge ${b.status==='confirmed'?'badge-s':'badge-w'}">${b.status}</span>
              <div style="font-size:var(--text-sm);font-weight:700;margin-top:4px"><span style="color:var(--success)">Free</span></div>
            </div>
          </div>
        </div>`).join('')}
      `:''}

      ${labBookings.length?`
      <div class="sec-h" style="margin-top:var(--s-2)"><h3>🧪 My Lab Tests</h3><span class="see-all" onclick="location.hash='#/customer/labbook'">Book More</span></div>
      ${labBookings.map(b=>`
        <div class="card" style="margin-bottom:var(--s-3);padding:var(--s-4)">
          <div style="display:flex;align-items:center;gap:var(--s-3)">
            <div style="width:48px;height:48px;background:linear-gradient(135deg,#14532D,#16A34A);border-radius:var(--r-md);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">🧪</div>
            <div style="flex:1">
              <div style="font-weight:600">${b.testName}</div>
              <div style="font-size:var(--text-sm);color:var(--text-secondary)">${b.bookingDate} · ${b.slot} · ${b.homeCollection?'🏠 Home Collection':'🏥 Visit Lab'}</div>
            </div>
            <div style="text-align:right">
              <span class="badge ${b.status==='confirmed'?'badge-s':'badge-w'}">${b.status}</span>
              <div style="font-size:var(--text-sm);font-weight:700;margin-top:4px">₹${b.price}</div>
              ${b.reportUrl?`<button class="btn btn-s btn-sm" style="margin-top:var(--s-2)" onclick="A.downloadReport('${b.id}')">📄 Report</button>`:''}
            </div>
          </div>
        </div>`).join('')}
      `:''}
    </div>`;
  },

  // ===== BPT BOOKING SCREEN — FREE FOR ALL =====
  cBptBook(stage) {
    if (stage !== 'details') {
      return `<div class="c-home">
        <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🧘 Book Physiotherapy</h2>
        <p style="color:var(--text-secondary);margin-bottom:var(--s-4)">
          First choose your visit type.
        </p>

        <input type="hidden" id="dmPhysioVisitType" value="home"/>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-3);margin-bottom:var(--s-4)">
          <div class="card" id="dm-physio-home"
            onclick="document.getElementById('dmPhysioVisitType').value='home';document.getElementById('dm-physio-home').style.border='2px solid var(--primary)';document.getElementById('dm-physio-clinic').style.border='1px solid var(--border)'"
            style="padding:var(--s-4);text-align:center;cursor:pointer;border:2px solid var(--primary)">
            <div style="font-size:28px">🏠</div>
            <strong>Home Visit</strong>
          </div>

          <div class="card" id="dm-physio-clinic"
            onclick="document.getElementById('dmPhysioVisitType').value='clinic';document.getElementById('dm-physio-clinic').style.border='2px solid var(--primary)';document.getElementById('dm-physio-home').style.border='1px solid var(--border)'"
            style="padding:var(--s-4);text-align:center;cursor:pointer;border:1px solid var(--border)">
            <div style="font-size:28px">🏥</div>
            <strong>Clinic Visit</strong>
          </div>
        </div>

        <h3 style="margin-bottom:var(--s-3)">📍 Select Nearby Physiotherapy Centre</h3>
        ${this._dmNearbyPanel ? this._dmNearbyPanel('physio') : '<p>Nearby centre finder unavailable.</p>'}
      </div>`;
    }

    const sessions = this.db.get('bpt_sessions');
    const selected = this._dmNearbySelected?.physio;
    return `<div class="c-home">
      <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🧘 Book Physiotherapy Session</h2>
      <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:var(--s-5)">Certified BPT therapists · Home & clinic visits available · <strong style="color:var(--success)">Free for all users</strong></p>

      <div class="card card-i" style="padding:var(--s-4);margin-bottom:var(--s-5);display:flex;align-items:center;gap:var(--s-3)">
        <div style="font-size:24px">🎁</div>
        <div>
          <div style="font-weight:600;color:var(--primary)">Free Physiotherapy for Everyone</div>
          <div style="font-size:11px;color:var(--text-muted)">No subscription required · Book sessions at no cost · Connect with nearby therapists</div>
        </div>
      </div>

      <div class="card" style="padding:var(--s-5);margin-bottom:var(--s-4)">
        <h4 style="margin-bottom:var(--s-4)">📋 Session Details</h4>
        <div class="inp-grp" style="margin-bottom:var(--s-4)">
  <label>Patient Full Name *</label>
  <input class="inp" id="bpt_patient_name"
    placeholder="Enter patient name" required/>
</div>

<div class="inp-grp" style="margin-bottom:var(--s-4)">
  <label>Mobile Number *</label>
  <input class="inp" id="bpt_patient_phone"
    type="tel" inputmode="numeric" maxlength="10"
    placeholder="10-digit mobile number" required/>
</div>
       <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
  <h4 style="margin-bottom:var(--s-2)">Booking Summary</h4>
  <p><strong>Visit Type:</strong> ${selected?.visitType === 'clinic' ? 'Clinic Visit' : 'Home Visit'}</p>
  <p><strong>Centre:</strong> ${esc(selected?.name || '')}</p>
  <p><strong>Selected Therapy:</strong> ${esc(selected?.selectedService || '')}</p>
</div>

<input type="hidden" id="bpt_visit_type"
  value="${selected?.visitType || 'home'}"/>

${selected?.visitType !== 'clinic' ? `
  <div class="inp-grp" style="margin-bottom:var(--s-4)">
    <label>Complete Home Address *</label>
    <textarea class="inp" id="bpt_patient_address"
      rows="3"
      placeholder="House no., street, area, city, PIN code"></textarea>
  </div>
` : ''}

        <div id="bptClinicFields" style="display:none;margin-bottom:var(--s-4)">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-3)">
            <label class="visit-opt" id="vopt-home" onclick="A.selectVisitType('home')" style="border:2px solid var(--primary);border-radius:var(--r-lg);padding:var(--s-4);cursor:pointer;text-align:center;background:var(--primary-subtle)">
              <div style="font-size:28px;margin-bottom:var(--s-2)">🏠</div>
              <div style="font-weight:600;font-size:var(--text-sm)">Home Visit</div>
              <div style="font-size:11px;color:var(--success);font-weight:600">FREE</div>
            </label>
            <label class="visit-opt" id="vopt-clinic" onclick="A.selectVisitType('clinic')" style="border:2px solid var(--border);border-radius:var(--r-lg);padding:var(--s-4);cursor:pointer;text-align:center">
              <div style="font-size:28px;margin-bottom:var(--s-2)">🏥</div>
              <div style="font-weight:600;font-size:var(--text-sm)">Clinic Visit</div>
              <div style="font-size:11px;color:var(--success);font-weight:600">FREE</div>
            </label>
          </div>
          <input type="hidden" id="bpt_visit_type" value="home"/>
          <div id="bptHomeAddress" style="margin-bottom:var(--s-4)">
  <label>Complete Home Address *</label>
  <textarea class="inp" id="bpt_patient_address"
    rows="3"
    placeholder="House no., street, area, city, PIN code"></textarea>
</div>

<div id="bptClinicFields" style="display:none;margin-bottom:var(--s-4)">
  <h4 style="margin-bottom:var(--s-3)">🏥 Select Physiotherapy Centre</h4>
  ${this._dmNearbyPanel ? this._dmNearbyPanel('physio') : '<p>Nearby centre finder unavailable.</p>'}
</div>
        </div>
        <div class="inp-grp" style="margin-bottom:var(--s-4)">
  <label>Appointment Date *</label>
  <input class="inp" type="date" id="bpt_date"
    min="${new Date(Date.now() + 86400000).toISOString().split('T')[0]}"
    value="${new Date(Date.now() + 86400000).toISOString().split('T')[0]}"
    required/>
</div>
          <label style="font-size:11px;font-weight:600;color:var(--text-muted);margin-bottom:6px;display:block">SELECT DAY & SLOT</label>
          <div style="overflow-x:auto;display:flex;gap:var(--s-2);padding-bottom:var(--s-2);margin-bottom:var(--s-3)">
            ${sessions.map((s,i)=>`<div class="day-tab ${i===0?'on':''}" id="day-${s.id}" onclick="A.selectDay('${s.id}')" style="flex-shrink:0;padding:var(--s-2) var(--s-4);border-radius:var(--r-full);border:1.5px solid ${i===0?'var(--primary)':'var(--border)'};cursor:pointer;font-size:var(--text-sm);font-weight:${i===0?'600':'400'};background:${i===0?'var(--primary-subtle)':'transparent'};white-space:nowrap">${s.day}</div>`).join('')}
          </div>
          <input type="hidden" id="bpt_day" value="${sessions[0]?.day}"/>
          <input type="hidden" id="bpt_therapist" value="${sessions[0]?.therapist}"/>
          <div id="slotGrid" class="slot-grid">
            ${sessions[0]?.slots.map(sl=>`<div class="slot-item" onclick="A.selectSlot(this,'${sl}')">${sl}</div>`).join('')}
          </div>
          <input type="hidden" id="bpt_slot" value=""/>
        </div>
      </div>

      <button class="btn btn-p btn-block btn-lg" onclick="A.confirmBptBooking()">
        🧘 Confirm Free Booking — Connect with Nearby Therapist
      </button>
    </div>`;
  },

selectVisitType(type) {
  document.getElementById('bpt_visit_type').value = type;

  document.getElementById('vopt-home').style.border =
    type === 'home' ? '2px solid var(--primary)' : '2px solid var(--border)';
  document.getElementById('vopt-home').style.background =
    type === 'home' ? 'var(--primary-subtle)' : 'transparent';

  document.getElementById('vopt-clinic').style.border =
    type === 'clinic' ? '2px solid var(--primary)' : '2px solid var(--border)';
  document.getElementById('vopt-clinic').style.background =
    type === 'clinic' ? 'var(--primary-subtle)' : 'transparent';

  const homeAddress = document.getElementById('bptHomeAddress');
  const clinicFields = document.getElementById('bptClinicFields');

  if (homeAddress) homeAddress.style.display = type === 'home' ? 'block' : 'none';
  if (clinicFields) clinicFields.style.display = type === 'clinic' ? 'block' : 'none';
},
  selectDay(sessionId) {
    const sessions = this.db.get('bpt_sessions');
    const s = sessions.find(s=>s.id===sessionId);
    if (!s) return;
    document.getElementById('bpt_day').value = s.day;
    document.getElementById('bpt_therapist').value = s.therapist;
    sessions.forEach(ss => {
      const el = document.getElementById('day-'+ss.id);
      if (el) { el.style.borderColor=ss.id===sessionId?'var(--primary)':'var(--border)'; el.style.background=ss.id===sessionId?'var(--primary-subtle)':'transparent'; el.style.fontWeight=ss.id===sessionId?'600':'400'; }
    });
    document.getElementById('slotGrid').innerHTML = s.slots.map(sl=>`<div class="slot-item" onclick="A.selectSlot(this,'${sl}')">${sl}</div>`).join('');
    document.getElementById('bpt_slot').value = '';
  },

  selectSlot(el, slot) {
    document.querySelectorAll('.slot-item').forEach(e=>e.classList.remove('on'));
    el.classList.add('on');
    document.getElementById('bpt_slot').value = slot;
  },

 
confirmBptBooking() {
  const condition = document.getElementById('bpt_condition')?.value?.trim();
  const name = document.getElementById('bpt_patient_name')?.value?.trim();
  const phone = document.getElementById('bpt_patient_phone')?.value?.trim();
  const address = document.getElementById('bpt_patient_address')?.value?.trim();
  const date = document.getElementById('bpt_date')?.value;
  const day = document.getElementById('bpt_day')?.value;
  const slot = document.getElementById('bpt_slot')?.value;
  const visitType = document.getElementById('bpt_visit_type')?.value || 'home';
  const therapist = document.getElementById('bpt_therapist')?.value;
  const selected = this._dmNearbySelected?.physio;

  if (!name) {
    this.toast('Please enter patient name.', 'error');
    return;
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    this.toast('Enter a valid 10-digit mobile number.', 'error');
    return;
  }

  if (!condition) {
    this.toast('Please describe your condition.', 'error');
    return;
  }

  if (!date || date < new Date(Date.now() + 86400000).toISOString().split('T')[0]) {
    this.toast('Please select a valid appointment date.', 'error');
    return;
  }

  if (!slot || !day) {
    this.toast('Please select an available day and time slot.', 'error');
    return;
  }

  if (visitType === 'home' && !address) {
    this.toast('Please enter your complete home address.', 'error');
    return;
  }

  if (visitType === 'clinic' && !selected) {
    this.toast('Please select a physiotherapy centre and service.', 'error');
    return;
  }

  const now = new Date();

  this.db.add('bpt_bookings', {
    id: 'BB' + Date.now(),
    userId: this.user?.id,
    patientName: name,
    patientPhone: phone,
    condition,
    day,
    bookingDate: date,
    slot,
    visitType,
    therapist,
    centreId: visitType === 'clinic' ? selected.id : null,
    centreName: visitType === 'clinic' ? selected.name : null,
    centreAddress: visitType === 'clinic' ? selected.address : null,
    centreService: visitType === 'clinic' ? selected.selectedService : null,
    address: visitType === 'home' ? address : null,
    price: 0,
    status: 'confirmed',
    usedCredit: false,
    createdAt: now.toISOString(),
    sessionDate: date + ' (' + day + ')'
  });

  this.toast('Physiotherapy booking confirmed successfully!');
  location.hash = '#/customer/services';
},


  // ===== LAB BOOKING SCREEN =====
 cLabBook(testId) {
   if (testId) return this.cLabCheckout(testId);
    const tests = this.db.get('lab_tests');
    const cats = [...new Set(tests.map(t=>t.category))];
    const { active } = this.db.checkSubscription(this.user?.id);

    return `<div class="c-home">
      <h2 style="font-size:var(--text-xl);margin-bottom:var(--s-2)">🧪 Book a Lab Test</h2>
      <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:var(--s-5)">Home sample collection available · Results in 12–48 hrs</p>

      ${cats.map(cat=>`
        <div class="sec-h"><h3>${cat}</h3></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:var(--s-3);margin-bottom:var(--s-5)">
          ${tests.filter(t=>t.category===cat).map(t=>`
            <div class="card" style="padding:var(--s-4);cursor:pointer" onclick="location.hash='#/customer/labbook/${t.id}'">              <div style="display:flex;align-items:center;gap:var(--s-3)">
                <div style="font-size:28px;width:48px;height:48px;background:var(--success-bg);border-radius:var(--r-md);display:flex;align-items:center;justify-content:center">${t.icon}</div>
                <div style="flex:1">
                  <div style="font-weight:600;font-size:var(--text-sm)">${t.name}</div>
                  <div style="font-size:11px;color:var(--text-muted);margin-top:2px">Report in ${t.reportTime} ${t.homeCollection?'· 🏠 Home Collection':''}</div>
                </div>
                <div style="text-align:right">
                  <div style="font-weight:700;color:var(--primary)">₹${t.price}</div>
                  ${active?`<div style="font-size:10px;color:var(--success)">Priority</div>`:''}
                </div>
              </div>
            </div>`).join('')}
        </div>`).join('')}
    </div>`;
  },

  // ===== PROFESSIONAL LAB CHECKOUT PAGE =====
  cLabCheckout(testId) {
    const t = this.db.getOne('lab_tests', testId);
    if (!t) {
      this.toast('Selected test was not found.', 'error');
      location.hash = '#/customer/labbook';
      return '';
    }

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const minDate = tomorrow.toISOString().split('T')[0];

    const nearbyPanel = this._dmNearbyPanel
      ? this._dmNearbyPanel('lab')
      : '<p>Nearby laboratory finder is unavailable.</p>';

    const slots = [
      '06:00 AM','07:00 AM','08:00 AM',
      '09:00 AM','10:00 AM','11:00 AM'
    ];

    return `
      <div class="c-home" style="max-width:850px;margin:auto">
        <button class="btn btn-g btn-sm"
          onclick="location.hash='#/customer/labbook'">
          ← Back to Tests
        </button>

        <div style="margin:var(--s-4) 0">
          <h2 style="font-size:var(--text-xl)">🧪 Book Your Lab Test</h2>
          <p style="color:var(--text-secondary);font-size:var(--text-sm)">
            Enter your details and schedule your appointment.
          </p>
        </div>

        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <div style="display:flex;align-items:center;gap:var(--s-3)">
            <div style="font-size:32px">${t.icon}</div>
            <div style="flex:1">
              <div style="font-weight:700">${t.name}</div>
              <div style="font-size:12px;color:var(--text-muted)">
                Report in ${t.reportTime}
              </div>
            </div>
            <div style="font-weight:700;color:var(--primary)">₹${t.price}</div>
          </div>
        </div>

        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3 style="margin-bottom:var(--s-4)">👤 Patient Details</h3>

          <div class="inp-grp" style="margin-bottom:var(--s-3)">
            <label>Patient Full Name *</label>
            <input class="inp" id="labPatientName"
              placeholder="Enter patient name" required/>
          </div>

          <div class="inp-grp">
            <label>Mobile Number *</label>
            <input class="inp" id="labPatientPhone"
              type="tel" inputmode="numeric" maxlength="10"
              placeholder="10-digit mobile number" required/>
          </div>
        </div>

        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3 style="margin-bottom:var(--s-3)">📍 Collection Method</h3>

          <label style="display:flex;gap:10px;align-items:center;padding:var(--s-3);border:1px solid var(--border);border-radius:var(--r-md);margin-bottom:var(--s-3)">
            <input type="checkbox" id="homeCol" checked
              onchange="
                document.getElementById('labHomeFields').style.display=this.checked?'block':'none';
                document.getElementById('labCentreFields').style.display=this.checked?'none':'block';
              "/>
            <span>🏠 Home Sample Collection (+₹50)</span>
          </label>

          <div id="labHomeFields">
            <label>Complete Home Address *</label>
            <textarea class="inp" id="labPatientAddress"
              rows="3" placeholder="House no., street, area, city, PIN code"></textarea>
          </div>

          <div id="labCentreFields" style="display:none">
            <h4 style="margin-bottom:var(--s-2)">Select Diagnostic Laboratory</h4>
            ${nearbyPanel}
          </div>
        </div>

        <div class="card" style="padding:var(--s-4);margin-bottom:var(--s-4)">
          <h3 style="margin-bottom:var(--s-3)">📅 Appointment Schedule</h3>

          <div class="inp-grp" style="margin-bottom:var(--s-4)">
            <label>Appointment Date *</label>
            <input class="inp" type="date" id="labDate"
              min="${minDate}" value="${minDate}" required/>
          </div>

          <label style="display:block;margin-bottom:var(--s-2)">
            Available Time Slot *
          </label>
          <div class="slot-grid" style="grid-template-columns:repeat(3,1fr)">
            ${slots.map(sl => `
              <div class="slot-item" onclick="A.selectSlot(this,'${sl}')">
                ${sl}
              </div>
            `).join('')}
          </div>
          <input type="hidden" id="bpt_slot" value=""/>
        </div>

        <button class="btn btn-p btn-block btn-lg"
          onclick="A.confirmLabBooking('${testId}')">
          Confirm Lab Test Booking →
        </button>
      </div>
    `;
  },

  showLabBookModal(testId) {
    const t = this.db.getOne('lab_tests', testId);
    if (!t) return;
    const slots = ['06:00 AM','07:00 AM','08:00 AM','09:00 AM','10:00 AM','11:00 AM'];
    const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate()+1);
    document.getElementById('modal-root').innerHTML = `
      <div class="modal-ov" onclick="document.getElementById('modal-root').innerHTML=''">
      <div class="modal" onclick="event.stopPropagation()" style="max-width:420px">
        <div class="modal-h"><h3>${t.icon} Book ${t.name}</h3><button class="modal-x" onclick="document.getElementById('modal-root').innerHTML=''">✕</button></div>
        <div class="modal-b">
          <div style="display:flex;justify-content:space-between;margin-bottom:var(--s-4);background:var(--bg-surface);padding:var(--s-3);border-radius:var(--r-md)">
            <span style="font-size:var(--text-sm);color:var(--text-secondary)">Test Price</span>
            <span style="font-weight:700">₹${t.price}${t.homeCollection?` + ₹50 home collection`:''}</span>
          </div>
          ${t.homeCollection?`
          <div style="display:flex;align-items:center;gap:var(--s-3);margin-bottom:var(--s-4);padding:var(--s-3);border:1.5px solid var(--border);border-radius:var(--r-md)">
            <input type="checkbox" id="homeCol" style="width:18px;height:18px" checked/>
            <label for="homeCol" style="font-size:var(--text-sm);cursor:pointer">🏠 Home sample collection (+₹50)</label>
          </div>`:``}
          <div class="inp-grp" style="margin-bottom:var(--s-4)">
            <label style="font-size:11px;font-weight:600;color:var(--text-muted);margin-bottom:6px;display:block">DATE</label>
            <input class="inp" type="date" id="labDate" value="${tomorrow.toISOString().split('T')[0]}" min="${tomorrow.toISOString().split('T')[0]}"/>
          </div>
          <div class="inp-grp" style="margin-bottom:var(--s-4)">
            <label style="font-size:11px;font-weight:600;color:var(--text-muted);margin-bottom:6px;display:block">TIME SLOT</label>
            <div class="slot-grid" style="grid-template-columns:repeat(3,1fr)">
              ${slots.map(sl=>`<div class="slot-item" onclick="A.selectSlot(this,'${sl}')">${sl}</div>`).join('')}
            </div>
            <input type="hidden" id="bpt_slot" value=""/>
          </div>
        </div>
        <div class="modal-f">
          <button class="btn btn-g" onclick="document.getElementById('modal-root').innerHTML=''">Cancel</button>
          <button class="btn btn-p" onclick="A.confirmLabBooking('${testId}')">Confirm Booking</button>
        </div>
      </div></div>`;
  },

 
confirmLabBooking(testId) {
  const t = this.db.getOne('lab_tests', testId);
  if (!t) {
    this.toast('Selected test not found.', 'error');
    return;
  }

  const name = document.getElementById('labPatientName')?.value.trim();
  const phone = document.getElementById('labPatientPhone')?.value.trim();
  const date = document.getElementById('labDate')?.value;
  const slot = document.getElementById('bpt_slot')?.value;
  const homeCol = document.getElementById('homeCol')?.checked;
  const address = document.getElementById('labPatientAddress')?.value.trim();
  const selected = this._dmNearbySelected?.lab;

  if (!name) {
    this.toast('Please enter patient name.', 'error');
    return;
  }

  if (!/^[6-9]\d{9}$/.test(phone)) {
    this.toast('Enter a valid 10-digit mobile number.', 'error');
    return;
  }

  if (!date || date < new Date(Date.now() + 86400000).toISOString().split('T')[0]) {
    this.toast('Please select a valid appointment date.', 'error');
    return;
  }

  if (!slot) {
    this.toast('Please select a time slot.', 'error');
    return;
  }

  if (homeCol && !address) {
    this.toast('Please enter complete home address.', 'error');
    return;
  }

  if (!homeCol && !selected) {
    this.toast('Please select a laboratory and its service.', 'error');
    return;
  }

  const price = t.price + (homeCol && t.homeCollection ? 50 : 0);

  this.db.add('lab_bookings', {
    id: 'LB' + Date.now(),
    userId: this.user?.id,
    testId,
    testName: t.name,
    patientName: name,
    patientPhone: phone,
    homeCollection: !!homeCol,
    address: homeCol ? address : selected.address,
    centreId: homeCol ? null : selected.id,
    centreName: homeCol ? null : selected.name,
    centreAddress: homeCol ? null : selected.address,
    centreService: homeCol ? null : selected.selectedService,
    slot,
    bookingDate: date,
    price,
    status: 'confirmed',
    reportUrl: null,
    createdAt: new Date().toISOString()
  });

  this.toast('Lab test booking confirmed successfully!');
  location.hash = '#/customer/services';
},


  downloadReport(bookingId) {
    const b = this.db.getOne('lab_bookings', bookingId);
    if (!b?.reportUrl) { this.toast('Report not yet available', 'info'); return; }
    this.toast('Downloading report...', 'info');
  },

  showFeatureLock(feature) {
    const featureNames = { counsellor:'Patient Counsellor', health_reports:'Health Reports' };
    document.getElementById('modal-root').innerHTML = `
      <div class="modal-ov" onclick="document.getElementById('modal-root').innerHTML=''">
      <div class="modal" onclick="event.stopPropagation()" style="max-width:360px;text-align:center">
        <div class="modal-b" style="padding:var(--s-8) var(--s-6)">
          <div style="font-size:48px;margin-bottom:var(--s-4)">🔒</div>
          <h3 style="margin-bottom:var(--s-2)">Premium Feature</h3>
          <p style="color:var(--text-secondary);font-size:var(--text-sm);margin-bottom:var(--s-5)">${featureNames[feature]||'This feature'} is available exclusively for Premium subscribers.</p>
          <button class="btn btn-p btn-block" onclick="document.getElementById('modal-root').innerHTML='';location.hash='#/customer/subscription'">⭐ Upgrade to Premium</button>
          <button class="btn btn-g btn-block" style="margin-top:var(--s-2)" onclick="document.getElementById('modal-root').innerHTML=''">Maybe Later</button>
        </div>
      </div></div>`;
  },

}); // end services mixin
