/* DORMEDS secure Supabase authentication layer.
 * Customer access is OTP-based. Staff roles are provisioned by the owner only.
 * Super Admin email/password + app_admins owner verification stays in superadmin.js.
 */
(() => {
  'use strict';
  const phoneE164 = value => '+91' + String(value || '').replace(/\D/g, '');
  const validIndianPhone = value => /^[6-9]\d{9}$/.test(String(value || '').replace(/\D/g, ''));

  Object.assign(DormedsApp.prototype, {
    _authMode: 'login',
    _authBusy: false,

    async init() {
      localStorage.removeItem('dmed_user');
      localStorage.removeItem('dmed_role');
      localStorage.removeItem('dmed_admin_role');
      this.user = null; this.role = null; this.adminRole = null;
      window.addEventListener('hashchange', () => this.route());
      window.addEventListener('resize', () => this._onResize());
      const sb = window.supabase;
      if (!sb) {
        document.getElementById('app').innerHTML = '<div class="login"><div class="login-card"><h2>Secure connection unavailable</h2><p>Please refresh after Supabase initializes.</p></div></div>';
        return;
      }
      const { data: { session } } = await sb.auth.getSession();
      if (session) await this._refreshAuthenticatedProfile();
      sb.auth.onAuthStateChange((event, sessionNow) => {
        if (event === 'SIGNED_OUT') {
          this.user = null; this.role = null; this.adminRole = null;
          if (!location.hash.startsWith('#/super-admin')) location.hash = '#/';
        } else if (sessionNow && !this._authBusy && event !== 'TOKEN_REFRESHED') {
          setTimeout(() => this._refreshAuthenticatedProfile().then(() => this.route()), 0);
        }
      });
      this.showSplash();
      setTimeout(() => this._bootExtras && this._bootExtras(), 2500);
    },

    async _refreshAuthenticatedProfile() {
      const sb = window.supabase;
      const { data: { user }, error: userError } = await sb.auth.getUser();
      if (userError || !user) { this.user = null; this.role = null; this.adminRole = null; return null; }
      const { data: profile, error } = await sb.from('user_profiles')
        .select('user_id,full_name,phone,role,admin_role,centre_id,status')
        .eq('user_id', user.id).maybeSingle();
      if (error || !profile || profile.status !== 'active') {
        this.user = null; this.role = null; this.adminRole = null;
        return null;
      }
      this.user = {
        id: user.id, name: profile.full_name || user.user_metadata?.full_name || 'Customer',
        phone: (profile.phone || user.phone || '').replace(/^\+91/, ''),
        role: profile.role, avatar: (profile.full_name || 'D').split(/\s+/).map(x => x[0]).join('').slice(0,2).toUpperCase(),
        adminRole: profile.admin_role, centreId: profile.centre_id
      };
      this.role = profile.role;
      this.adminRole = profile.admin_role || null;
      if (profile.role === 'customer' && this._subscribePhysioNotifications) this._subscribePhysioNotifications();
      return profile;
    },

    async route() {
      const hash = location.hash || '#/';
      const app = document.getElementById('app');
      if (hash.startsWith('#/super-admin')) {
        const [,, view] = hash.split('/');
        await this.routeSuperAdmin(app, view || 'dashboard');
        return;
      }
      const match = hash.match(/#\/([^/]+)\/?([^/]*)\/?(.*)/) || [];
      const role = match[1] || '';
      const view = match[2] || 'home';
      const param = match[3] || '';
      if (!role) {
        const existing = await this._refreshAuthenticatedProfile();
        if (!existing) { this.viewLanding(app); return; }
        location.hash = existing.role === 'service_centre' ? '#/service-centre/bookings' : existing.role === 'admin' ? '#/admin' : '#/'+existing.role+'/home';
        return;
      }
      if (role === 'login') { this.viewLogin(app, view); return; }
      if (role === 'owner-login') { location.hash = '#/super-admin'; return; }

      const profile = await this._refreshAuthenticatedProfile();
      if (location.hash !== hash && location.hash) return;
      if (!profile) {
        location.hash = '#/login/customer';
        return;
      }

      if (role.startsWith('admin-')) {
        const requested = role.slice(6);
        if (profile.role !== 'admin' || profile.admin_role !== requested) {
          this.toast('You do not have permission to access this admin panel.', 'error');
          location.hash = '#/';
          return;
        }
        this.routeAdmin(app, requested, view, param);
        return;
      }
      if (role === 'service-centre') {
        if (profile.role !== 'service_centre') { location.hash = '#/'; return; }
        this.viewServiceCentreBookings(app);
        return;
      }
      if (role === 'admin') {
        if (profile.role !== 'admin') { location.hash = '#/'; return; }
        this.viewAdminRoleSelect(app);
        return;
      }
      if (role === 'customer' && profile.role === 'customer') { this.viewCustomer(app, view, param); return; }
      if (role === 'pharmacy' && profile.role === 'pharmacy') { this.viewDash(app, 'pharmacy', view, param); return; }
      if (role === 'delivery' && profile.role === 'delivery') { this.viewDash(app, 'delivery', view, param); return; }
      this.toast('This account is not authorized for that portal.', 'error');
      location.hash = profile.role === 'service_centre' ? '#/service-centre/bookings' : '#/';
    },

    viewLogin(app, role) {
      if (!['customer','pharmacy','delivery','admin','service-centre'].includes(role)) role = 'customer';
      const isCustomer = role === 'customer';
      app.innerHTML = `
      <div class="login"><div class="login-card anim-up">
        <div class="login-icon">${isCustomer?'📱':role==='pharmacy'?'💊':role==='delivery'?'🏍️':'🛡️'}</div>
        <h2>Welcome to DORMEDS</h2><p class="login-sub">${role[0].toUpperCase()+role.slice(1)} ${this._authMode==='register'&&isCustomer?'Registration':'Login'}</p>
        <div id="auth-error" style="display:none;color:var(--error);font-size:var(--text-sm);margin-bottom:var(--s-3)"></div>
        ${isCustomer ? `
          <div class="inp-grp" id="auth-name-wrap" style="display:${this._authMode==='register'?'block':'none'};margin-bottom:var(--s-3)">
            <label>Full Name *</label><input class="inp" id="auth-name" placeholder="Enter your full name" autocomplete="name"/>
          </div>` : `
          <p style="font-size:var(--text-sm);color:var(--text-secondary);margin-bottom:var(--s-3)">Staff access is invitation-only. Contact DORMEDS Super Admin if your account has not been provisioned.</p>`}
        <div id="auth-step-phone">
          <div class="phone-row"><span class="phone-pre">🇮🇳 +91</span>
            <input class="inp" type="tel" inputmode="numeric" id="phoneInp" placeholder="10-digit mobile number" maxlength="10" style="flex:1"/>
          </div>
          <button class="btn btn-p btn-block btn-lg" id="auth-send-btn" onclick="A.sendOtp('${role}')">Send secure OTP</button>
        </div>
        <div id="auth-step-otp" style="display:none">
          <p style="color:var(--text-secondary);font-size:var(--text-sm);margin:var(--s-3) 0">Enter the OTP sent to your mobile number.</p>
          <input class="inp" type="text" inputmode="numeric" autocomplete="one-time-code" id="auth-otp" maxlength="6" placeholder="Enter OTP"/>
          <button class="btn btn-p btn-block btn-lg" style="margin-top:var(--s-3)" onclick="A.verifyOtp('${role}')">Verify & Continue</button>
          <button class="btn btn-g btn-block" style="margin-top:var(--s-2)" onclick="A.sendOtp('${role}')">Resend OTP</button>
        </div>
        ${isCustomer ? `<p style="margin-top:var(--s-4);font-size:var(--text-sm);text-align:center">
          ${this._authMode==='register'?'Already registered?':'New to DORMEDS?'}
          <span style="color:var(--primary);font-weight:700;cursor:pointer" onclick="A.toggleAuthMode()">${this._authMode==='register'?'Login':'Create account'}</span>
        </p>` : ''}
        <button class="btn btn-g" style="margin-top:var(--s-4)" onclick="location.hash='#/'">← Back</button>
      </div></div>`;
    },

    toggleAuthMode() {
      this._authMode = this._authMode === 'register' ? 'login' : 'register';
      this.viewLogin(document.getElementById('app'), 'customer');
    },

    async sendOtp(role) {
      if (this._authBusy) return;
      const phone = document.getElementById('phoneInp')?.value?.trim();
      const name = document.getElementById('auth-name')?.value?.trim() || '';
      const errorEl = document.getElementById('auth-error');
      const fail = message => { if(errorEl){errorEl.textContent=message;errorEl.style.display='block';} else this.toast(message,'error'); };
      if (!validIndianPhone(phone)) { fail('Enter a valid 10-digit Indian mobile number.'); return; }
      if (role === 'customer' && this._authMode === 'register' && !name) { fail('Enter your full name to register.'); return; }
      this._authBusy = true;
      const btn = document.getElementById('auth-send-btn');
      if (btn) { btn.disabled = true; btn.textContent = 'Sending OTP…'; }
      try {
        const { error } = await window.supabase.auth.signInWithOtp({
          phone: phoneE164(phone),
          options: {
            shouldCreateUser: role === 'customer' && this._authMode === 'register',
            data: role === 'customer' && this._authMode === 'register' ? { full_name: name } : undefined
          }
        });
        if (error) throw error;
        document.getElementById('auth-step-phone').style.display = 'none';
        document.getElementById('auth-step-otp').style.display = 'block';
        document.getElementById('auth-otp')?.focus();
        this.toast('OTP sent. Check your SMS messages.', 'success');
      } catch (error) {
        fail(error.message || 'Unable to send OTP. Please try again.');
      } finally {
        this._authBusy = false;
        if (btn) { btn.disabled = false; btn.textContent = 'Send secure OTP'; }
      }
    },

    async verifyOtp(role) {
      if (this._authBusy) return;
      const phone = document.getElementById('phoneInp')?.value?.trim();
      const token = document.getElementById('auth-otp')?.value?.trim();
      const name = document.getElementById('auth-name')?.value?.trim() || '';
      const errorEl = document.getElementById('auth-error');
      const fail = message => { if(errorEl){errorEl.textContent=message;errorEl.style.display='block';} else this.toast(message,'error'); };
      if (!validIndianPhone(phone) || !/^\d{4,8}$/.test(token || '')) { fail('Enter your phone number and the OTP received by SMS.'); return; }
      this._authBusy = true;
      try {
        const { data, error } = await window.supabase.auth.verifyOtp({ phone: phoneE164(phone), token, type: 'sms' });
        if (error || !data.user) throw error || new Error('OTP verification failed.');
        // Profiles are created by the trusted auth.users trigger; never overwrite role or approval from the browser.
        const profile = await this._refreshAuthenticatedProfile();
        const expectedRole = role === 'service-centre' ? 'service_centre' : role;
        if (!profile || profile.role !== expectedRole) {
          await window.supabase.auth.signOut();
          throw new Error('This mobile number is not approved for the selected portal. Ask Super Admin to provision or approve your account.');
        }
        this.toast('Secure login successful.', 'success');
        this._authMode = 'login';
        if (role === 'admin') location.hash = '#/admin';
        else if (role === 'service-centre') location.hash = '#/service-centre/bookings';
        else location.hash = '#/'+role+'/home';
      } catch (error) {
        fail(error.message || 'Unable to verify OTP.');
      } finally { this._authBusy = false; }
    },

    otpNav() {},
    async logout() {
      await window.supabase?.auth?.signOut();
      for (const key of ['_physioNotifyChannel','_centreBookingChannel','_careLabChannel']) { if(this[key]) { await window.supabase?.removeChannel(this[key]); this[key]=null; } }
      this._bookingDraft=null; this._bookingChoice=null; this._dmCareRows=[]; this._dmNearbySelected={};
      localStorage.removeItem('dmed_user');localStorage.removeItem('dmed_role');localStorage.removeItem('dmed_admin_role');
      this.user = null; this.role = null; this.adminRole = null;
      this._authMode = 'login';
      location.hash = '#/';
    }
  });
})();
