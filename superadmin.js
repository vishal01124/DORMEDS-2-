// =====================================================================
// DORMEDS 3.0 — Super Admin Panel (Completely Separate & Secure)
// Route: #/super-admin
// Only role=super_admin can access
// =====================================================================

Object.assign(DormedsApp.prototype, {

  // =====================================================
  // SUPER ADMIN BOOT — called from router
  // =====================================================
  async routeSuperAdmin(app, view) {
  const sb = window.supabase;
  const requestedHash=location.hash;

  if (!sb) {
    this.viewSuperAdminLogin(app);
    return;
  }

  const { data: { session }, error } = await sb.auth.getSession();

  if(location.hash!==requestedHash)return;
  if(error){this.viewStaffStatus('Unable to verify Super Admin session','Reconnect and retry. Your session has not been deliberately signed out.',true);return;}
  if (!session) {
    this.viewSuperAdminLogin(app);
    return;
  }

  const { data: admin, error: roleError } = await sb
    .from('app_admins')
    .select('role')
    .eq('user_id', session.user.id)
    .eq('role', 'owner')
    .maybeSingle();

  if(location.hash!==requestedHash)return;
  if(roleError){this.viewStaffStatus('Could not verify Super Admin access','Check the connection to Supabase and retry. Admin data remains locked.',true);return;}
  if (!admin) {
    await sb.auth.signOut();
    this.viewSuperAdminLogin(app);
    return;
  }

  await this.viewSuperAdminPanel(app, view || 'dashboard');
},
  viewSuperAdminLogin(app) {
    app.innerHTML = `
    <div class="sa-root">
      <div class="sa-login">
        <div class="sa-login-card anim-up">
          <div class="sa-logo">🛡️</div>
          <div class="sa-brand">DORMEDS</div>
          <div class="sa-subtitle">Super Admin Portal</div>

          <div id="sa-login-error" style="display:none;padding:12px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.3);border-radius:12px;color:var(--error);font-size:var(--text-sm);margin-bottom:16px;text-align:left"></div>

          <div class="sa-inp-wrap">
            <span class="sa-inp-icon">👤</span>
           <input class="sa-inp" type="email" id="sa_user" placeholder="Super Admin Email" autocomplete="username"
              onkeydown="if(event.key==='Enter')document.getElementById('sa_pass').focus()"/>
          </div>
          <div class="sa-inp-wrap">
            <span class="sa-inp-icon">🔒</span>
            <input class="sa-inp" type="password" id="sa_pass" placeholder="Password" autocomplete="current-password"
              onkeydown="if(event.key==='Enter')A.saLogin()"/>
          </div>

          <button class="sa-btn" onclick="A.saLogin()">🔐 Access Super Admin</button>

          <div class="sa-back" onclick="location.hash='#/'">← Back to DORMEDS</div>
        </div>
      </div>
    </div>`;
    setTimeout(() => document.getElementById('sa_user')?.focus(), 300);
  },

  async saLogin() {
  const email = document.getElementById('sa_user')?.value?.trim();
  const password = document.getElementById('sa_pass')?.value;
  const errEl = document.getElementById('sa-login-error');

  const showError = (message) => {
    errEl.style.display = 'block';
    errEl.textContent = message;
  };

  if (!email || !password) {
    showError('Please enter email and password.');
    return;
  }

  if (!window.supabase) {
    showError('Supabase connection not available. Please refresh.');
    return;
  }

  if(this._authBusy)return;
  this._authBusy=true;
  const loginHash=location.hash;
  try {
  const { data, error } = await window.supabase.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    showError('Invalid email or password.');
    return;
  }

  const { data: admin, error: roleError } = await window.supabase
    .from('app_admins')
    .select('role')
    .eq('user_id', data.user.id)
    .eq('role', 'owner')
    .maybeSingle();

  if(location.hash!==loginHash)return;
  if(roleError){this.viewStaffStatus('Unable to verify Super Admin access','Check your connection and retry.',true);return;}
  if (!admin) {
    await window.supabase.auth.signOut();
    showError('Access denied. Super Admin permission required.');
    return;
  }

  this.toast('Welcome to DORMEDS Super Admin! 🛡️');
  if(location.hash==='#/super-admin/dashboard')await this.route();
  else location.hash = '#/super-admin/dashboard';
  }catch{
    if(location.hash===loginHash)showError('Could not complete sign-in. Check your connection and retry.');
  }finally{this._authBusy=false;}
},

async saLogout() {
    if (window.supabase) {
      await window.supabase.auth.signOut();
    }

    this.toast('Super Admin session ended.', 'info');
    location.hash = '#/';
  },

  // =====================================================
  // SUPER ADMIN PANEL SHELL
  // =====================================================
async viewSuperAdminPanel(app, view) {
   const requestedHash=location.hash;
   const renderId=this._saRenderId=(this._saRenderId||0)+1;
   const session = window.supabase?.auth?.getUser
      ? (await window.supabase.auth.getUser()).data?.user
      : null;
    const navItems = [
      { id:'dashboard', icon:'📊', l:'Dashboard' },
      { id:'admins',    icon:'👥', l:'Admin Users' },
      { id:'orders',    icon:'📋', l:'All Orders' },
      { id:'counselling', icon:'🩺', l:'Counselling Logs' },
      { id:'delivery',  icon:'🚴', l:'Delivery Audit' },
      { id:'audit',     icon:'📝', l:'Audit Trail' },
      { id:'centres', icon:'🏥', l:'Service Centres' },
      { id:'access', icon:'🔐', l:'Access Control' },
      { id:'care-bookings', icon:'📅', l:'Care Bookings' },
    ];
    const viewFns = {
      dashboard:   () => this.saDashboard(),
      admins:      () => this.saAdminUsers(),
      orders:      () => this.saAllOrders(),
      counselling: () => this.saCounsellingLogs(),
      delivery:    () => this.saDeliveryAudit(),
      audit:       () => this.saAuditTrail(),
      centres:      () => this.saServiceCentres(),
      access:       () => this.saAccessManagement(),
      'care-bookings': () => this.saCareBookings(),
    };
    const content = await (viewFns[view] || viewFns.dashboard)();
    if(location.hash!==requestedHash||renderId!==this._saRenderId)return;
    const pageTitle = navItems.find(i => i.id === view)?.l || 'Dashboard';

    app.innerHTML = `
    <div class="sa-root">
      <div class="sa-layout">
        <!-- Sidebar -->
        <aside class="sa-sidebar" id="sa-sidebar">
          <div class="sa-sidebar-head">
            <div style="display:flex;align-items:center;gap:10px">
              <span style="font-size:24px">🛡️</span>
              <div>
                <div class="sa-sidebar-brand">DORMEDS</div>
                <div class="sa-sidebar-label">Super Admin</div>
              </div>
            </div>
          </div>
          <nav class="sa-nav">
            ${navItems.map(i => `
            <div class="sa-nav-item ${view === i.id ? 'on' : ''}" onclick="location.hash='#/super-admin/${i.id}'">
              <span class="sa-nav-icon">${i.icon}</span>${i.l}
            </div>`).join('')}
          </nav>
          <div class="sa-sidebar-foot">
            <div class="sa-sidebar-user">
              <div class="sa-sidebar-avatar">${(session?.name || 'SA')[0]}</div>
              <div>
                <div class="sa-sidebar-uname">${session?.name || 'Super Admin'}</div>
                <div class="sa-sidebar-urole">Super Admin</div>
              </div>
            </div>
            <div class="sa-nav-item" onclick="A.saLogout()" style="color:rgba(239,68,68,.7)">
              <span class="sa-nav-icon">🚪</span>Sign Out
            </div>
          </div>
        </aside>

        <!-- Main content -->
        <main class="sa-main">
          <header class="sa-main-head">
            <div style="display:flex;align-items:center;gap:12px">
              <button style="display:none;width:36px;height:36px;border-radius:8px;background:rgba(139,92,246,.1);color:#A78BFA;font-size:18px;align-items:center;justify-content:center" id="sa-menu-btn"
                onclick="document.getElementById('sa-sidebar').classList.toggle('open')">☰</button>
              <h1>${pageTitle}</h1>
            </div>
            <div style="display:flex;align-items:center;gap:12px">
              <span class="role-tag-sa">🛡️ Super Admin</span>
              <span style="font-size:11px;color:rgba(167,139,250,.5)">${new Date().toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric'})}</span>
            </div>
          </header>
          <div class="sa-main-body page">${content}</div>
        </main>
      </div>
    </div>`;

    // Show menu button on mobile
    const btn = document.getElementById('sa-menu-btn');
    if (btn && window.innerWidth <= 1024) btn.style.display = 'flex';
  },

  // =====================================================
  // SA DASHBOARD
  // =====================================================
  saDashboard() {
    const orders = this.db.get('orders');
    const users = this.db.get('users');
    const adminUsers = this.db.get('admin_users');
    const counselling = this.db.get('counselling_requests');
    const checklists = this.db.get('delivery_checklists');
    const counsellingLogs = this.db.get('counselling_logs');

    const delivered = orders.filter(o => o.status === 'delivered' || o.status === 'completed').length;
    const pending = orders.filter(o => o.status === 'pending').length;
    const counsellingPending = counselling.filter(c => c.status === 'counselling_pending').length;
    const totalRevenue = orders.filter(o => o.status === 'delivered' || o.status === 'completed').reduce((s, o) => s + o.total, 0);

    return `
    <div>
      <!-- Stats -->
      <div class="sa-stats">
        <div class="sa-stat">
          <div class="ss-icon" style="background:rgba(59,130,246,.1)">📦</div>
          <div class="ss-val">${orders.length.toLocaleString()}</div>
          <div class="ss-label">Total Orders</div>
          <div class="ss-delta" style="background:var(--success-bg);color:var(--success)">↑ ${delivered} delivered</div>
        </div>
        <div class="sa-stat">
          <div class="ss-icon" style="background:var(--success-bg)">💰</div>
          <div class="ss-val">₹${(totalRevenue/1000).toFixed(1)}K</div>
          <div class="ss-label">Platform Revenue</div>
          <div class="ss-delta" style="background:var(--success-bg);color:var(--success)">↑ 8.3% this month</div>
        </div>
        <div class="sa-stat">
          <div class="ss-icon" style="background:rgba(139,92,246,.1)">👥</div>
          <div class="ss-val">${users.length + adminUsers.length}</div>
          <div class="ss-label">Total Users + Admins</div>
          <div class="ss-delta" style="background:rgba(139,92,246,.12);color:#A78BFA">${adminUsers.length} admins</div>
        </div>
        <div class="sa-stat">
          <div class="ss-icon" style="background:rgba(245,158,11,.1)">🩺</div>
          <div class="ss-val">${counselling.length}</div>
          <div class="ss-label">Counselling Requests</div>
          <div class="ss-delta" style="background:var(--warning-bg);color:var(--warning)">${counsellingPending} pending</div>
        </div>
      </div>

      <!-- Quick Actions -->
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:var(--s-3);margin-bottom:var(--s-6)">
        <button class="btn btn-p btn-block" onclick="location.hash='#/super-admin/admins'">👥 Manage Admins</button>
        <button class="btn btn-g btn-block" onclick="location.hash='#/super-admin/orders'">📋 View All Orders</button>
        <button class="btn btn-g btn-block" onclick="location.hash='#/super-admin/delivery'">🚴 Delivery Audit</button>
        <button class="btn btn-g btn-block" onclick="location.hash='#/super-admin/counselling'">🩺 Counselling Logs</button>
      </div>

      <!-- Recent Activity -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:var(--s-4)">
        <div class="sa-card">
          <h3>📋 Recent Orders</h3>
          ${orders.slice(-5).reverse().map(o => `
          <div style="display:flex;justify-content:space-between;padding:10px 0;border-bottom:1px solid rgba(139,92,246,.07);font-size:var(--text-sm);color:#C4B5FD">
            <span>#${o.id} · ${o.uName}</span>
            <span style="font-weight:700;color:${o.status==='delivered'?'#22C55E':o.status==='pending'?'#F59E0B':'#A78BFA'}">₹${o.total}</span>
          </div>`).join('')}
        </div>
        <div class="sa-card">
          <h3>🩺 Recent Counselling</h3>
          ${counsellingLogs.slice(-5).reverse().map(l => `
          <div style="padding:10px 0;border-bottom:1px solid rgba(139,92,246,.07)">
            <div style="font-size:var(--text-sm);font-weight:600;color:#E2D9F3">${l.patientName}</div>
            <div style="font-size:11px;color:rgba(167,139,250,.6)">${l.type?.replace('_',' ')} · ${new Date(l.createdAt).toLocaleDateString('en-IN')}</div>
          </div>`).join('')}
          ${counsellingLogs.length === 0 ? '<div style="color:rgba(167,139,250,.4);font-size:var(--text-sm)">No logs yet</div>' : ''}
        </div>
      </div>
    </div>`;
  },

  // =====================================================
  // SA ADMIN USERS MANAGEMENT
  // =====================================================
  async saAdminUsers() {
    const safe = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
    const { data: admins, error } = await window.supabase.from('user_profiles')
      .select('user_id,full_name,phone,role,admin_role,status,created_at')
      .eq('role','admin').order('created_at',{ascending:false});
    if(error) return '<div class="sa-card"><h2>Admin Users</h2><p>'+String(error.message)+'</p></div>';
    return `<div><div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--s-5)">
      <div><h2 style="font-size:var(--text-xl);color:#E2D9F3">Admin Users</h2><p style="color:rgba(167,139,250,.6)">Database-backed admin accounts</p></div>
      <button class="btn btn-p btn-sm" onclick="location.hash='#/super-admin/access'">+ Provision Admin</button></div>
      <div class="sa-table-wrap"><table class="sa-table"><thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>
      ${(admins||[]).map(a=>`<tr><td>${safe(a.full_name)}</td><td>${safe(a.phone)}</td><td>${safe(a.admin_role||'admin')}</td><td>${safe(a.status)}</td><td>${a.created_at?new Date(a.created_at).toLocaleDateString('en-IN'):'—'}</td><td><button class="btn btn-g btn-sm" onclick="A.saSetProfileStatus('${a.user_id}','${a.status==='active'?'disabled':'active'}')">${a.status==='active'?'Disable':'Activate'}</button></td></tr>`).join('')}</tbody></table></div></div>`;
  },

  saShowCreateAdmin() { location.hash = '#/super-admin/access'; },

  async saCreateAdmin() {
    const full_name=document.getElementById('na_name')?.value?.trim();
    const phone=document.getElementById('na_phone')?.value?.trim();
    const admin_role=document.getElementById('na_role')?.value || 'support';
    if(!email||!/^\S+@\S+\.\S+$/.test(email)){this.toast('Enter the registered Google email.','error');return;}
    const {data,error}=await window.supabase.functions.invoke('admin-provision-user',{body:{role:'admin',full_name,phone,admin_role}});
    if(error || data?.error){let message=data?.error||error?.message||'Approval failed';try{const response=await error?.context?.json?.();if(response?.error)message=response.error;}catch{}this.toast(String(message).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),'error');return;}
    this.toast('Admin account provisioned. The user can sign in with mobile OTP.','success');
    await this.viewSuperAdminPanel(document.getElementById('app'),'admins');
  },

  async saSetProfileStatus(userId,status) {
    const {error}=await window.supabase.from('user_profiles').update({status}).eq('user_id',userId);
    if(error){this.toast(error.message,'error');return;}
    this.toast('Account status updated.','success');
    await this.viewSuperAdminPanel(document.getElementById('app'),'admins');
  },

  async saAccessManagement() {
    const safe = value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\"/g,'&quot;').replace(/'/g,'&#39;');
    const {data:profiles,error}=await window.supabase.from('user_profiles')
      .select('user_id,full_name,phone,role,admin_role,centre_id,status,created_at')
      .in('role',['admin','pharmacy','delivery','service_centre']).order('created_at',{ascending:false});
    const {data:availableCentres}=await window.supabase.from('service_centres').select('id,name,category').is('auth_user_id',null).order('name');
    return `<div><h2 style="font-size:var(--text-xl);color:#E2D9F3">🔐 Staff Access Control</h2>
      <p style="color:rgba(167,139,250,.6);margin:8px 0 20px">Only the verified Super Admin can provision staff and service-centre accounts. Centre owners register with verified email and password. Other staff sign in with Google first. Verify identity before granting access. No SMS is required.</p>
      <div class="sa-card" style="margin-bottom:var(--s-5)"><h3>Approve an existing staff account</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:12px">
          <div><label>Registered email *</label><input class="sa-inp-dark" type="email" id="provision-email" placeholder="name@gmail.com"/></div>
          <div><label>Account type</label><select class="sa-inp-dark" id="provision-role" onchange="document.getElementById('provision-admin-role').style.display=this.value==='admin'?'block':'none';document.getElementById('provision-centre-id').style.display=this.value==='service_centre'?'block':'none'">
            <option value="pharmacy">Pharmacy</option><option value="delivery">Delivery Partner</option><option value="admin">Admin</option><option value="service_centre">Service Centre</option>
          </select></div>
          <div id="provision-admin-role" style="display:none"><label>Admin permission</label><select class="sa-inp-dark" id="provision-admin-value"><option value="support">Customer Care</option><option value="counsellor">Counsellor</option></select></div>
          <div id="provision-centre-id" style="display:none"><label>Existing service centre *</label><select class="sa-inp-dark" id="provision-centre-value"><option value="">Select unassigned centre</option>${(availableCentres||[]).map(c=>`<option value="${safe(c.id)}">${safe(c.name)} — ${safe(c.category)}</option>`).join('')}</select></div>
        </div>
        <button class="btn btn-p" style="margin-top:16px" onclick="A.saProvisionAccount()">Approve Existing Account</button>
      </div>
      <div class="sa-card"><h3>Provisioned accounts</h3>${error?'<p style="color:#F87171">'+String(error.message)+'</p>':`<div class="sa-table-wrap"><table class="sa-table"><thead><tr><th>Name</th><th>Mobile</th><th>Role</th><th>Centre ID</th><th>Status</th><th>Action</th></tr></thead><tbody>${(profiles||[]).map(p=>`<tr><td>${safe(p.full_name)}</td><td>${safe(p.phone)}</td><td>${safe(p.admin_role||p.role)}</td><td>${safe(p.centre_id||'—')}</td><td>${safe(p.status)}</td><td><button class="btn btn-g btn-sm" onclick="A.saSetAccessStatus('${p.user_id}','${p.status==='active'?'disabled':'active'}')">${p.status==='active'?'Disable':'Activate'}</button></td></tr>`).join('')}</tbody></table></div>`}</div>
    </div>`;
  },

  async saProvisionAccount() {
    const email=document.getElementById('provision-email')?.value?.trim().toLowerCase();
    const role=document.getElementById('provision-role')?.value;
    const admin_role=document.getElementById('provision-admin-value')?.value;
    const centre_id=document.getElementById('provision-centre-value')?.value?.trim();
    const say=message=>this.toast(String(message||'Approval failed').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),'error');
    if(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){say('Enter a valid registered email.');return;}
    if(role==='service_centre' && !centre_id){say('Select an existing unassigned service centre.');return;}
    if(!window.confirm('Approve '+email+' for the selected staff role? Verify the person before granting access.'))return;
    if(this._provisioningAccount)return;
    this._provisioningAccount=true;
    try{
      const sb=window.supabase;
      if(role==='service_centre'){
        const {data:request,error:requestError}=await sb.from('centre_registration_requests').select('status,centre_id').eq('email',email).in('status',['pending','invited','approved']).maybeSingle();
        if(requestError){say(requestError.message);return;}
        if(request?.status==='pending'){say('This account has a registration request. Review and approve it in Centre registration requests above.');return;}
        if(request?.status==='invited'){say('An invitation already exists. The centre owner must sign in with that email and select Claim my invitation.');return;}
        if(request?.status==='approved'){say('This centre account has already been approved. Check its assigned centre and access status.');return;}
      }
      // Existing migration 005 already authorizes this RPC only for verified owners.
      // Direct invocation exposes validation errors without relying on a deployed Edge Function.
      const {data,error}=role==='service_centre'
       ?await sb.rpc('dormeds_approve_email_centre',{p_email:email,p_centre_id:centre_id})
       :await sb.rpc('dormeds_approve_google_staff',{p_email:email,p_role:role,p_admin_role:role==='admin'?admin_role:null,p_centre_id:null});
      if(error){say(error.message);return;}
      if(!data){say('Approval did not return a user ID. Check the account and try again.');return;}
      this.toast('Account approved. Staff can sign in to the assigned portal.','success');
      await this.viewSuperAdminPanel(document.getElementById('app'),'access');
    }catch(error){say(error?.message);}
    finally{this._provisioningAccount=false;}
  },

  async saSetAccessStatus(userId,status) {
    const {error}=await window.supabase.from('user_profiles').update({status}).eq('user_id',userId);
    if(error){this.toast(error.message,'error');return;}
    this.toast('Access status updated.','success');
    await this.viewSuperAdminPanel(document.getElementById('app'),'access');
  },

  saAllOrders() {
    const orders = this.db.get('orders').reverse();
    const sc = {
      pending:'#F59E0B', accepted:'#06B6D4', preparing:'#06B6D4',
      packed:'#A78BFA', out_for_delivery:'#A78BFA',
      pending_physical_verification:'#F59E0B',
      completed:'#22C55E', delivered:'#22C55E', cancelled:'#EF4444'
    };

    return `
    <div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--s-5)">
        <h2 style="font-size:var(--text-xl);color:#E2D9F3">All Orders</h2>
        <span style="color:rgba(167,139,250,.5);font-size:var(--text-sm)">${orders.length} total</span>
      </div>
      <div class="sa-table-wrap">
        <table class="sa-table">
          <thead><tr><th>Order ID</th><th>Customer</th><th>Pharmacy</th><th>Amount</th><th>Status</th><th>Counselling</th><th>OTP</th><th>Date</th></tr></thead>
          <tbody>
            ${orders.map(o => {
              const req = this.db.get('counselling_requests').find(c => c.orderId === o.id);
              return `<tr>
                <td style="font-weight:700;color:#E2D9F3">#${o.id}${o.emergency ? '<span style="color:var(--error);margin-left:4px">🚨</span>' : ''}</td>
                <td>${o.uName}</td>
                <td>${o.phName}</td>
                <td style="font-weight:700;color:#A78BFA">₹${o.total}</td>
                <td><span style="background:${sc[o.status] || '#6B7280'}22;color:${sc[o.status] || '#9CA3AF'};padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700">${o.status.replace(/_/g,' ')}</span></td>
                <td>${req ? `<span style="background:${req.status==='counselling_completed'?'var(--success-bg)':'rgba(139,92,246,.1)'};color:${req.status==='counselling_completed'?'var(--success)':'#A78BFA'};padding:3px 8px;border-radius:999px;font-size:11px">${req.status.replace(/_/g,' ')}</span>` : '<span style="color:rgba(167,139,250,.3);font-size:11px">—</span>'}</td>
                <td>${o.otpVerified ? '<span style="color:var(--success);font-size:12px">✅ Verified</span>' : '<span style="color:rgba(167,139,250,.4);font-size:11px">Pending</span>'}</td>
                <td style="font-size:11px;color:rgba(167,139,250,.5)">${new Date(o.createdAt).toLocaleDateString('en-IN')}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
  },

  // =====================================================
  // SA COUNSELLING LOGS
  // =====================================================
  saCounsellingLogs() {
    const requests = this.db.get('counselling_requests');
    const logs = this.db.get('counselling_logs');

    return `
    <div>
      <h2 style="font-size:var(--text-xl);color:#E2D9F3;margin-bottom:var(--s-6)">🩺 Counselling Audit</h2>

      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:var(--s-4);margin-bottom:var(--s-6)">
        <div class="sa-stat"><div class="ss-icon" style="background:rgba(139,92,246,.1)">📋</div><div class="ss-val">${requests.length}</div><div class="ss-label">Total Requests</div></div>
        <div class="sa-stat"><div class="ss-icon" style="background:var(--warning-bg)">⏳</div><div class="ss-val">${requests.filter(r=>r.status==='counselling_pending').length}</div><div class="ss-label">Pending</div></div>
        <div class="sa-stat"><div class="ss-icon" style="background:var(--success-bg)">✅</div><div class="ss-val">${requests.filter(r=>r.status==='counselling_completed').length}</div><div class="ss-label">Completed</div></div>
      </div>

      <div class="sa-card" style="margin-bottom:var(--s-6)">
        <h3>Auto-Created Counselling Requests (from Delivery)</h3>
        ${requests.length === 0 ? '<div style="color:rgba(167,139,250,.4)">No counselling requests yet.</div>' : ''}
        ${requests.map(r => `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:12px 0;border-bottom:1px solid rgba(139,92,246,.08)">
          <div>
            <div style="font-size:var(--text-sm);font-weight:600;color:#E2D9F3">${r.patientName} · Order #${r.orderId}</div>
            <div style="font-size:11px;color:rgba(167,139,250,.5)">${new Date(r.createdAt).toLocaleString('en-IN')}</div>
            ${r.notes ? `<div style="font-size:11px;color:rgba(167,139,250,.4);margin-top:2px">${r.notes}</div>` : ''}
          </div>
          <span style="background:${r.status==='counselling_completed'?'var(--success-bg)':'rgba(245,158,11,.1)'};color:${r.status==='counselling_completed'?'var(--success)':'var(--warning)'};padding:4px 12px;border-radius:999px;font-size:11px;font-weight:700">${r.status.replace(/_/g,' ')}</span>
        </div>`).join('')}
      </div>

      <div class="sa-card">
        <h3>Manual Counselling Logs</h3>
        ${logs.length === 0 ? '<div style="color:rgba(167,139,250,.4)">No logs yet.</div>' : ''}
        ${logs.reverse().map(l => `
        <div style="padding:12px 0;border-bottom:1px solid rgba(139,92,246,.08)">
          <div style="display:flex;justify-content:space-between;margin-bottom:4px">
            <span style="font-weight:600;color:#E2D9F3;font-size:var(--text-sm)">${l.patientName}</span>
            <span style="font-size:11px;color:rgba(167,139,250,.4)">${new Date(l.createdAt).toLocaleDateString('en-IN')}</span>
          </div>
          <div style="font-size:11px;color:rgba(167,139,250,.5)">${l.type?.replace('_',' ')} · ${l.counsellorName}</div>
          <div style="font-size:var(--text-sm);color:rgba(167,139,250,.6);margin-top:4px">${l.notes?.substring(0,100)}${l.notes?.length>100?'...':''}</div>
        </div>`).join('')}
      </div>
    </div>`;
  },

  // =====================================================
  // SA DELIVERY AUDIT
  // =====================================================
  saDeliveryAudit() {
    const checklists = this.db.get('delivery_checklists');
    const otps = this.db.get('delivery_otps');
    const physVerifs = this.db.get('physical_verifications');
    const orders = this.db.get('orders');

    return `
    <div>
      <h2 style="font-size:var(--text-xl);color:#E2D9F3;margin-bottom:var(--s-6)">🚴 Delivery Audit</h2>

      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:var(--s-4);margin-bottom:var(--s-6)">
        <div class="sa-stat"><div class="ss-icon" style="background:var(--primary-subtle)">✅</div><div class="ss-val">${checklists.length}</div><div class="ss-label">Checklists Done</div></div>
        <div class="sa-stat"><div class="ss-icon" style="background:var(--success-bg)">🔢</div><div class="ss-val">${orders.filter(o=>o.otpVerified).length}</div><div class="ss-label">OTPs Verified</div></div>
        <div class="sa-stat"><div class="ss-icon" style="background:rgba(139,92,246,.1)">📋</div><div class="ss-val">${physVerifs.length}</div><div class="ss-label">Phys. Verified</div></div>
        <div class="sa-stat"><div class="ss-icon" style="background:var(--warning-bg)">🩺</div><div class="ss-val">${checklists.filter(c=>c.counsellingRequired).length}</div><div class="ss-label">Counselling Flagged</div></div>
      </div>

      <div class="sa-card">
        <h3>Delivery Checklists</h3>
        ${checklists.length === 0 ? '<div style="color:rgba(167,139,250,.4)">No checklists completed yet.</div>' : ''}
        <div class="sa-table-wrap" style="border:none">
          <table class="sa-table">
            <thead><tr><th>Order ID</th><th>Picked</th><th>Sealed</th><th>Address</th><th>Counselling?</th><th>Completed</th></tr></thead>
            <tbody>
              ${checklists.map(c => `
              <tr>
                <td style="font-weight:700;color:#E2D9F3">#${c.orderId}</td>
                <td>${c.pickedConfirmed ? '✅' : '❌'}</td>
                <td>${c.sealedConfirmed ? '✅' : '❌'}</td>
                <td>${c.addressConfirmed ? '✅' : '❌'}</td>
                <td>${c.counsellingRequired ? '<span style="color:#F59E0B;font-weight:700">YES</span>' : '<span style="color:rgba(167,139,250,.4)">No</span>'}</td>
                <td style="font-size:11px;color:rgba(167,139,250,.4)">${c.completedAt ? new Date(c.completedAt).toLocaleString('en-IN') : '—'}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>`;
  },

  // =====================================================
  // SA AUDIT TRAIL
  // =====================================================
  saAuditTrail() {
    const orders = this.db.get('orders');
    const logs = this.db.get('counselling_logs');
    const checklists = this.db.get('delivery_checklists');
    const requests = this.db.get('counselling_requests');

    // Build unified audit trail
    const events = [
      ...orders.map(o => ({ time: o.updatedAt, type:'order', icon:'📦', msg:`Order #${o.id} → ${o.status.replace(/_/g,' ')}`, sub: o.uName })),
      ...logs.map(l => ({ time: l.createdAt, type:'counselling', icon:'🩺', msg:`Counselling: ${l.patientName}`, sub: l.counsellorName })),
      ...requests.map(r => ({ time: r.createdAt, type:'request', icon:'💬', msg:`Counselling Request for ${r.patientName} (Order #${r.orderId})`, sub: r.status })),
    ].sort((a, b) => new Date(b.time) - new Date(a.time)).slice(0, 30);

    return `
    <div>
      <h2 style="font-size:var(--text-xl);color:#E2D9F3;margin-bottom:var(--s-6)">📝 System Audit Trail</h2>
      <div class="sa-card">
        <h3>Recent Events (Last 30)</h3>
        ${events.map(e => `
        <div style="display:flex;align-items:flex-start;gap:12px;padding:10px 0;border-bottom:1px solid rgba(139,92,246,.07)">
          <span style="font-size:20px;flex-shrink:0">${e.icon}</span>
          <div style="flex:1">
            <div style="font-size:var(--text-sm);color:#E2D9F3">${e.msg}</div>
            <div style="font-size:11px;color:rgba(167,139,250,.5)">${e.sub}</div>
          </div>
          <div style="font-size:11px;color:rgba(167,139,250,.3);white-space:nowrap">${new Date(e.time).toLocaleString('en-IN',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</div>
        </div>`).join('')}
      </div>
    </div>`;
  },
    // =====================================================
  // SA SERVICE CENTRES
  // =====================================================
  async saServiceCentres() {
    const sb = window.supabase;

    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[ch]));

    const { data: centres, error } = await sb
      .from('service_centres')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      return `
        <div class="sa-card">
          <h2>🏥 Service Centres</h2>
          <p style="color:#F87171">
            Unable to load centres: ${escapeHtml(error.message)}
          </p>
        </div>`;
    }

    const rows = centres || [];

    const active = rows.filter(c =>
      c.subscription_status === 'active' &&
      c.payment_status === 'paid' &&
      c.subscription_end >= new Date().toISOString().slice(0, 10)
    ).length;

    return `
      <div>
        <h2 style="font-size:var(--text-xl);color:#E2D9F3;margin-bottom:var(--s-2)">
          🏥 Service Centres
        </h2>

                <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px">
          <p style="color:rgba(167,139,250,.65);margin:0">
            Manage subscribed physiotherapy centres and diagnostic labs.
          </p>

          <button class="sa-btn" onclick="A.saShowCentreForm()">
            + Add New Centre
          </button>
        </div>

        <div class="sa-card" style="margin-bottom:20px">
          <div style="display:flex;gap:24px;flex-wrap:wrap">

            <div>
              <div style="font-size:12px;color:#A78BFA">Total Centres</div>
              <strong style="font-size:24px;color:#E2D9F3">${rows.length}</strong>
            </div>

            <div>
              <div style="font-size:12px;color:#A78BFA">Active & Paid</div>
              <strong style="font-size:24px;color:#34D399">${active}</strong>
            </div>

            <div>
              <div style="font-size:12px;color:#A78BFA">Physiotherapy</div>
              <strong style="font-size:24px;color:#E2D9F3">
                ${rows.filter(c => c.category === 'physio').length}
              </strong>
            </div>

            <div>
              <div style="font-size:12px;color:#A78BFA">Diagnostic Labs</div>
              <strong style="font-size:24px;color:#E2D9F3">
                ${rows.filter(c => c.category === 'lab').length}
              </strong>
            </div>

          </div>
        </div>

        <div class="sa-card">
          <h3 style="margin-bottom:16px">All Registered Centres</h3>

         ${rows.length ? `
  <div style="overflow-x:auto">
    <table style="width:100%;border-collapse:collapse;min-width:800px">
      <thead>
        <tr style="text-align:left;color:#A78BFA;font-size:12px">
          <th style="padding:12px 8px">Centre</th>
          <th style="padding:12px 8px">Category</th>
          <th style="padding:12px 8px">Phone</th>
          <th style="padding:12px 8px">Subscription</th>
          <th style="padding:12px 8px">Payment</th>
          <th style="padding:12px 8px">Valid Till</th>
          <th style="padding:12px 8px">Action</th>
        </tr>
      </thead>

      <tbody>
        ${rows.map(c => `
          <tr style="border-top:1px solid rgba(139,92,246,.12);color:#E2D9F3;font-size:13px">

            <td style="padding:12px 8px">
              <strong>${escapeHtml(c.name)}</strong><div style="font-size:10px;color:#8B83A8;overflow-wrap:anywhere">ID: ${escapeHtml(c.id)}</div>
              <div style="font-size:11px;color:#A78BFA">
                ${escapeHtml(c.address)}
              </div>
            </td>

            <td style="padding:12px 8px">
              ${c.category === 'physio' ? 'Physiotherapy' : 'Diagnostic Lab'}
            </td>

            <td style="padding:12px 8px">
              ${escapeHtml(c.phone)}
            </td>

            <td style="padding:12px 8px">
              ${escapeHtml(c.subscription_status)}
            </td>

            <td style="padding:12px 8px">
              ${escapeHtml(c.payment_status)}
            </td>

            <td style="padding:12px 8px">
              ${escapeHtml(c.subscription_end || '—')}
            </td>

            <td style="padding:12px 8px">
              <button
                class="sa-btn"
                style="background:#DC2626"
                onclick="A.saDeleteCentre('${c.id}')">
                Delete
              </button>
            </td>

          </tr>
        `).join('')}
      </tbody>
    </table>
  </div>
` : `
  <p style="color:#A78BFA;text-align:center;padding:24px">
    </p>
`}
        </div>
      </div>`;
  },
    // =====================================================
  // ADD SERVICE CENTRE FORM
  // =====================================================
  saShowCentreForm() {
    const oldForm = document.getElementById('sa-centre-form');
    if (oldForm) oldForm.remove();

    const form = document.createElement('div');
    form.id = 'sa-centre-form';
    form.style.cssText = `
      position:fixed;inset:0;background:rgba(0,0,0,.75);
      z-index:9999;display:flex;align-items:center;
      justify-content:center;padding:16px;overflow-y:auto;
    `;

    form.innerHTML = `
      <div class="sa-card" style="width:100%;max-width:600px;max-height:90vh;overflow-y:auto;background:#17152B">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px">
          <h2 style="color:#E2D9F3">➕ Add New Centre</h2>
          <button class="sa-btn" onclick="document.getElementById('sa-centre-form').remove()">✕</button>
        </div>

        <form id="sa-new-centre-form">
          <label>Centre Name *</label>
          <input class="sa-inp" name="name" required placeholder="Centre name">

          <label>Category *</label>
          <select class="sa-inp" name="category" required>
            <option value="physio">Physiotherapy</option>
            <option value="lab">Diagnostic Lab</option>
          </select>

          <label>Owner Name</label>
          <input class="sa-inp" name="owner_name" placeholder="Owner name">

          <label>Phone *</label>
          <input class="sa-inp" name="phone" required type="tel" placeholder="Phone number">

          <label>Address *</label>
          <textarea class="sa-inp" name="address" required placeholder="Full address"></textarea>

          <label>Latitude</label>
          <input class="sa-inp" name="latitude" type="number" step="any" placeholder="23.0225">

          <label>Longitude</label>
          <input class="sa-inp" name="longitude" type="number" step="any" placeholder="72.5714">

          <label>Services</label>
          <textarea class="sa-inp" name="services" placeholder="Services offered"></textarea>

          <label>Subscription Start *</label>
          <input class="sa-inp" name="subscription_start" type="date" required>

          <label>Subscription End *</label>
          <input class="sa-inp" name="subscription_end" type="date" required>

          <label>Subscription Status</label>
          <select class="sa-inp" name="subscription_status">
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="suspended">Suspended</option>
          </select>

          <label>Payment Status</label>
          <select class="sa-inp" name="payment_status">
            <option value="paid">Paid</option>
            <option value="pending">Pending</option>
            <option value="unpaid">Unpaid</option>
          </select>

          <button class="sa-btn" type="submit" style="width:100%;margin-top:20px">
            Save Centre
          </button>
        </form>
      </div>
    `;

    document.body.appendChild(form);

    document.getElementById('sa-new-centre-form').addEventListener('submit', (e) => {
      e.preventDefault();
      this.saSaveCentre(e.target);
    });
  },
    // =====================================================
  // SAVE SERVICE CENTRE TO SUPABASE
  // =====================================================
  async saSaveCentre(form) {
    const sb = window.supabase;
    const btn = form.querySelector('button[type="submit"]');

    try {
      btn.disabled = true;
      btn.textContent = 'Saving...';

      const fd = new FormData(form);

      const centre = {
        name: fd.get('name').trim(),
        category: fd.get('category'),
        owner_name: fd.get('owner_name')?.trim() || null,
        phone: fd.get('phone').trim(),
        address: fd.get('address').trim(),
        latitude: fd.get('latitude') ? Number(fd.get('latitude')) : null,
        longitude: fd.get('longitude') ? Number(fd.get('longitude')) : null,
        services: fd.get('services')?.trim() || null,
        subscription_start: fd.get('subscription_start'),
        subscription_end: fd.get('subscription_end'),
        subscription_status: fd.get('subscription_status'),
        payment_status: fd.get('payment_status')
      };

      if (centre.subscription_end < centre.subscription_start) {
        throw new Error('Subscription end date cannot be before start date.');
      }

      const { error } = await sb
        .from('service_centres')
        .insert([centre]);

      if (error) throw error;

      this.toast('Service Centre added successfully!');

      document.getElementById('sa-centre-form')?.remove();

      await this.viewSuperAdminPanel(
        document.getElementById('app'),
        'centres'
      );

    } catch (error) {
      this.toast(error.message || 'Unable to save centre.', 'error');
      btn.disabled = false;
      btn.textContent = 'Save Centre';
    }
  },
    // =====================================================
  // DELETE SERVICE CENTRE
  // =====================================================
  async saDeleteCentre(id) {
    const confirmed = confirm(
      'Are you sure you want to permanently delete this centre?'
    );

    if (!confirmed) return;

    try {
      const { error } = await window.supabase
        .from('service_centres')
        .delete()
        .eq('id', id);

      if (error) throw error;

      this.toast('Service Centre deleted successfully!');

      await this.viewSuperAdminPanel(
        document.getElementById('app'),
        'centres'
      );

    } catch (error) {
      this.toast(error.message || 'Unable to delete centre.', 'error');
    }
  },
}); // end superadmin mixin
