/* DORMEDS secure Supabase authentication layer.
 * Customer browsing is public; customer accounts use email/password. Centre Admin uses email/password; other staff sign in with Google. Staff roles are approved by the owner only.
 * Super Admin email/password + app_admins owner verification stays in superadmin.js.
 */
(() => {
  'use strict';
  const safeName = value => String(value || 'Customer').replace(/[<>&"']/g,'').replace(/[\u0000-\u001F\u007F]/g,'').slice(0,120) || 'Customer';
  const phoneE164 = value => '+91' + String(value || '').replace(/\D/g, '');
  const validIndianPhone = value => /^[6-9]\d{9}$/.test(String(value || '').replace(/\D/g, ''));

  Object.assign(DormedsApp.prototype, {
    _authMode: 'login',
    _authBusy: false,

    duplicateSignup(data,error) {
      return ['email_exists','user_already_exists'].includes(error?.code)
        || /already (?:been )?registered|email already exists/i.test(error?.message||'')
        || (!error && !data?.session && data?.user?.identities?.length===0);
    },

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
      const staffSite=window.DORMEDS_STAFF_PORTAL===true;
      if(staffSite)this.viewStaffStatus('Signing in…','Checking your secure session and approved staff access.',false);
      try {
        const {data:{session},error}=await sb.auth.getSession();
        if(error)throw error;
        if(session&&!staffSite)await this._refreshAuthenticatedProfile();
      }catch(e){
        console.error('DORMEDS session initialization failed',e?.code||e?.name||'unknown');
        let centreIntent=staffSite&&location.hash==='#/centre-register';
        try{centreIntent=centreIntent||staffSite&&window.sessionStorage?.getItem('dm_centre_registration_intent')==='1';}catch{}
        if(centreIntent){if(typeof history!=='undefined')history.replaceState(null,'',location.pathname+'#/login/service-centre');this._centreAuthMode='login';this.viewCentreEmailLogin(document.getElementById('app'));const msg=document.getElementById('centre-auth-message');if(msg)msg.textContent='Could not restore the verification session. Sign in using your verified email and password, or resend the verification email.';return;}
        this.viewStaffStatus('Unable to verify session','Please refresh the page and try again.',true);
        return;
      }
      sb.auth.onAuthStateChange((event, sessionNow) => {
        if (event === 'SIGNED_OUT') {
          this.user = null; this.role = null; this.adminRole = null;
          if(staffSite && location.hash.startsWith('#/super-admin') && !this._authBusy){
            this.viewSuperAdminLogin(document.getElementById('app'));
          }else if (!location.hash.startsWith('#/super-admin')) {
            if(staffSite && !this._authBusy){
              if(location.hash==='#/portals')this.viewStaffLanding(document.getElementById('app'),null);
              else location.hash='#/portals';
            }else if(!staffSite)location.hash='#/';
          }
        } else if (sessionNow && !this._authBusy && !['TOKEN_REFRESHED','INITIAL_SESSION'].includes(event)) {
          // Repeated SIGNED_IN events on tab focus must not erase a centre registration in progress.
          if(event==='SIGNED_IN'&&location.hash==='#/centre-register'&&this.user?.id===sessionNow.user?.id)return;
          setTimeout(() => this.route(), 0);
        }
      });
      if(staffSite){await this.route();}else this.showSplash();
      setTimeout(() => this._bootExtras && this._bootExtras(), 2500);
    },

    async _refreshAuthenticatedProfile() {
      this._staffAccessIssue=null;
      this._verifiedStaffId=null;
      this._centreOnboardingHint=false;
      const sb = window.supabase;
      const { data: { user }, error: userError } = await sb.auth.getUser();
      if (userError || !user) {
        if(window.DORMEDS_STAFF_PORTAL && (userError && userError.name!=='AuthSessionMissingError' ||
            (await sb.auth.getSession?.())?.data?.session))
          this._staffAccessIssue='Could not verify your sign-in. Check your connection and retry, or sign in again.';
        this.user = null; this.role = null; this.adminRole = null; return null; }
      this._verifiedStaffId=user.id;
      const { data: storedProfile, error } = await sb.from('user_profiles')
        .select('user_id,full_name,phone,contact_phone,role,admin_role,centre_id,status')
        .eq('user_id', user.id).maybeSingle();
      // Personal UI projection only. The database still enforces centre assignment.
      const profile=window.DORMEDS_STAFF_PORTAL!==true && storedProfile?.role==='service_centre'
        ? {...storedProfile,role:'customer',centre_id:null,admin_role:null} : storedProfile;
      if (error || !profile || profile.status !== 'active') {
        this._staffAccessIssue=error?'Unable to read your staff profile. Please retry.':!profile?'Your profile is not available yet. Ask Super Admin to verify your account.':'Your staff access is pending or disabled. Contact Super Admin.';
        this.user = null; this.role = null; this.adminRole = null;
        return null;
      }
      this._centreOnboardingHint=user.user_metadata?.dormeds_onboarding==='centre'; // navigation hint only, never authorization
      this.user = {
        id: user.id, name: safeName(profile.full_name || user.user_metadata?.full_name || user.user_metadata?.name),
        phone: String(profile.contact_phone || profile.phone || user.phone || '').replace(/^\+91/, '').replace(/\D/g,''),
        phoneVerified: Boolean(user.phone && user.phone_confirmed_at && (!profile.contact_phone || user.phone.replace(/^\+91/,'')===profile.contact_phone)),
        role: profile.role, avatar: safeName(profile.full_name || 'D').split(/\s+/).map(x => x[0]).join('').slice(0,2).toUpperCase(),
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
      try {
      this._guestBrowsing=false;
      const staffSite=window.DORMEDS_STAFF_PORTAL===true;
      const staffHash=/^#\/(?:super-admin|owner-login|portals|centre-register|centre-password-reset|pharmacy|delivery|service-centre|admin(?:-[^/]+)?|login\/(?:pharmacy|delivery|service-centre|admin))(?:\/|$)/.test(hash);
      if(staffSite){const oauthError=/(?:[?&])error(?:_description)?=/.test(location.search||'')||/^#(?:error|error_description)=/.test(hash);if(oauthError){
        let centreIntent=hash==='#/centre-register'||hash==='#/login/service-centre';
        try{centreIntent=centreIntent||window.sessionStorage?.getItem('dm_centre_registration_intent')==='1';}catch{}
        if(centreIntent){if(typeof history!=='undefined')history.replaceState(null,'',location.pathname+'#/login/service-centre');this._centreAuthMode='login';this.viewCentreEmailLogin(app);const msg=document.getElementById('centre-auth-message');if(msg)msg.textContent='Email link could not restore a session. If email is verified, sign in with your password. Otherwise resend verification.';return;}
        this.viewStaffStatus('Sign-in or email verification could not finish','Check the Supabase redirect URL, then return to staff sign-in and try again.',true);return;
      }}
      if(!staffSite&&staffHash){this.openStaffPortal(hash);return;}
      if(staffSite&&/^#\/(?:customer|login\/customer|reset-password)(?:\/|$)/.test(hash)){this.openCustomerPortal();return;}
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
        if (location.hash && location.hash !== hash) return;
        if(staffSite){
          let requested;
          try{requested=window.sessionStorage?.getItem('dm_google_portal');}catch{}
          // Owner authorization lives independently of the ordinary staff profile.
          if(this._verifiedStaffId && (!existing || existing.role==='customer')){
            const owner=await window.supabase.from('app_admins').select('role')
              .eq('user_id',this._verifiedStaffId).eq('role','owner').maybeSingle();
            if((location.hash||'#/')!==hash)return;
            if(owner.data?.role==='owner'&&!owner.error){
              try{window.sessionStorage?.removeItem('dm_google_portal');}catch{}
              location.hash='#/super-admin/dashboard';return;
            }
            if(owner.error&&!existing&&!requested){
              this.viewStaffStatus('Unable to verify staff access','Retry or open Super Admin to verify owner access.',true);return;
            }
          }
          if(requested && !this._staffAccessIssue && !this._centreOnboardingHint){
            if(!existing){
              this.viewStaffStatus('Google sign-in incomplete','No active session was restored. Return to sign-in and select your approved staff account.',true);return;
            }
            if(existing.role==='customer'){
              this.viewStaffStatus('Staff approval required','This Google account has no active staff role. Ask Super Admin to approve the account or sign in with another one.',true);return;
            }
            try{window.sessionStorage?.removeItem('dm_google_portal');}catch{}
          }
        }
        if(staffSite&&this._staffAccessIssue){this.viewStaffStatus('Staff access unavailable',this._staffAccessIssue,true);return;}
        if(staffSite&&existing){let intent=this._centreOnboardingHint;try{intent=intent||window.sessionStorage?.getItem('dm_centre_registration_intent')==='1';window.sessionStorage?.removeItem('dm_centre_registration_intent');}catch{}if(intent&&existing.role==='customer'){location.hash='#/centre-register';return;}}
        if(staffSite&&(!existing||existing.role==='customer')){this.viewStaffLanding(app,existing);return;}
        if (!existing) { location.hash='#/customer/home'; return; }
        location.hash = existing.role === 'service_centre' ? '#/service-centre/bookings' : existing.role === 'admin' ? '#/admin' : '#/'+existing.role+'/home';
        return;
      }
      if(role==='centre-password-reset'&&staffSite){
        const profile=await this._refreshAuthenticatedProfile();
        if(location.hash!==hash)return;
        if(profile&&['customer','service_centre'].includes(profile.role))this.viewCentrePasswordReset(app);
        else this.viewStaffStatus('Open a valid centre password reset link','Request a password reset from Centre Admin sign-in, then open the link in the same browser.',true);
        return;
      }
      if(role==='reset-password'){
        const profile=await this._refreshAuthenticatedProfile();
        if(location.hash!==hash)return;
        if(profile?.role==='customer')this.viewCustomerPasswordReset(app);
        else{this.toast('Open a valid customer password reset link.','error');location.hash='#/login/customer';}
        return;
      }
      if (role === 'portals') { const existing=await this._refreshAuthenticatedProfile();if(location.hash===hash)this.viewStaffLanding(app,existing);return; }
      if (role === 'login') {
        const profile = await this._refreshAuthenticatedProfile();
        if(staffSite&&this._staffAccessIssue&&location.hash===hash){this.viewStaffStatus('Staff access unavailable',this._staffAccessIssue,true);return;}
        if(profile&&location.hash===hash){
          if(staffSite&&view==='service-centre'&&['customer','service_centre'].includes(profile.role)){location.hash=profile.role==='customer'?'#/centre-register':'#/service-centre/bookings';return;}
          if(staffSite&&profile.role==='customer')this.viewStaffLanding(app,profile);else location.hash='#/';
          return;
        }
        if (location.hash === hash) this.viewLogin(app, view);
        return;
      }
      if (role === 'owner-login') { location.hash = '#/super-admin'; return; }

      const profile = await this._refreshAuthenticatedProfile();
      if (location.hash !== hash && location.hash) return;
      if(role==='centre-register'&&staffSite){if(this._staffAccessIssue){this.viewStaffStatus('Staff access unavailable',this._staffAccessIssue,true);return;}await this.viewCentreRegistration(app,profile);return;}
      if (!profile) {
        if(staffSite&&this._staffAccessIssue){this.viewStaffStatus('Staff access unavailable',this._staffAccessIssue,true);return;}
        if(role==='customer') {
          this._guestBrowsing=true;
          if(!this.ensurePartnerGps(app))return;
          if(['home','search','product','services','cart'].includes(view)) {
            this.viewGuestCustomer(app,view,param);return;
          }
          this._customerReturn=hash;
          location.hash='#/login/customer';return;
        }
        const staffRole=role==='service-centre'?'service-centre':role.startsWith('admin')?'admin':role;
        location.hash=['pharmacy','delivery','admin','service-centre'].includes(staffRole)?'#/login/'+staffRole:'#/portals';return;
      }

      if(staffSite&&profile.role==='customer'){if(role==='service-centre'){location.hash='#/centre-register';return;}this.viewStaffLanding(app,profile);return;}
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
        this.viewStaffStatus('Loading Centre Admin','Fetching your assigned centre and bookings…',false);
        await this.viewServiceCentreBookings(app);
        return;
      }
      if (role === 'admin') {
        if (profile.role !== 'admin') { location.hash = '#/'; return; }
        if(['support','counsellor'].includes(profile.admin_role)){
          location.hash='#/admin-'+profile.admin_role+'/home';return;
        }
        this.viewAdminRoleSelect(app);
        return;
      }
      if (role === 'customer' && profile.role === 'customer') {
        if(view==='contact') { if(this.ensurePartnerGps(app))this.viewSecureContact(app); return; }
        this.viewCustomer(app, view, param); return;
      }
      if (role === 'pharmacy' && profile.role === 'pharmacy') { this.viewDash(app, 'pharmacy', view, param); return; }
      if (role === 'delivery' && profile.role === 'delivery') { this.viewDash(app, 'delivery', view, param); return; }
      this.toast('This account is not authorized for that portal.', 'error');
      location.hash = profile.role === 'service_centre' ? '#/service-centre/bookings' : '#/';
      }catch(e){console.error('DORMEDS route failed',e?.code||e?.name||'unknown');if((location.hash||'#/')===hash)this.viewStaffStatus('Unable to open dashboard','A network or dashboard error occurred. Retry or return to sign-in.',true);}
    },

    async clearFailedStaffSession() {
      try{await this.logout();}catch(e){console.error('Session cleanup failed',e?.code||e?.name||'unknown');}
      finally{location.replace(location.origin+location.pathname+(window.DORMEDS_STAFF_PORTAL?'#/portals':'#/'));}
    },

    viewStaffStatus(title,message,actions=true) {
      const app=document.getElementById('app');if(!app)return;
      app.innerHTML='<div class="login"><div class="login-card"><h2 id="dm-staff-status-title"></h2><p id="dm-staff-status-message" role="status"></p>'+(actions?'<button class="btn btn-p btn-block" onclick="location.reload()">Retry</button><button class="btn btn-g btn-block" onclick="A.clearFailedStaffSession()">Sign out / change account</button>':'')+'</div></div>';
      const h=document.getElementById('dm-staff-status-title'),p=document.getElementById('dm-staff-status-message');if(h)h.textContent=title;if(p)p.textContent=message;
    },

    viewLogin(app, role) {
      if (!['customer','pharmacy','delivery','admin','service-centre'].includes(role)) role = 'customer';
      const customer = role === 'customer';
      if(customer){this.viewCustomerEmailLogin(app);return;}
      if(role==='service-centre'){this._selectedGoogleRole=null;this.viewCentreEmailLogin(app);return;}
      const title = {customer:'Customer',pharmacy:'Pharmacy',delivery:'Delivery Partner',admin:'Admin','service-centre':'Centre Admin'}[role];
      this._selectedGoogleRole=role;
      app.innerHTML = '<div class="login"><div class="login-card anim-up"><div class="login-icon">🔐</div><h2>Welcome to DORMEDS</h2><p class="login-sub">'+title+' sign in</p><div id="auth-error" role="alert" style="display:none;color:var(--error);margin:12px 0"></div><p style="color:var(--text-secondary);margin-bottom:16px">'+'Sign in with your Google account. Staff access requires Super Admin approval.'+'</p><button class="btn btn-p btn-lg btn-block" id="google-login-btn" onclick="A.signInGoogle()">Continue with Google</button><button class="btn btn-g btn-block" style="margin-top:12px" onclick="location.hash=\'#/portals\'">← Back</button></div></div>';
    },

    async signInGoogle() {
      if (this._authBusy||this._selectedGoogleRole==='service-centre'||location.hash==='#/login/service-centre'||location.hash==='#/centre-register') return;
      this._authBusy = true;
      const btn=document.getElementById('google-login-btn'), errorEl=document.getElementById('auth-error');
      if(btn){btn.disabled=true;btn.textContent='Connecting to Google…';}
      try {
        const redirectTo=location.origin+location.pathname;
        // Browser state is only a navigation hint; Supabase continues to verify role and identity.
        try{window.sessionStorage?.setItem('dm_google_portal',this._selectedGoogleRole);window.sessionStorage?.removeItem('dm_centre_registration_intent');}catch{}
        const {error}=await window.supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo,queryParams:{prompt:'select_account'}}});
        if(error)throw error;
      } catch(error) {
        if(errorEl){errorEl.textContent=error.message||'Unable to connect to Google.';errorEl.style.display='block';}
      } finally {
        this._authBusy=false;
        if(btn){btn.disabled=false;btn.textContent='Continue with Google';}
      }
    },

    viewSecureContact(app) {
      const phone=/^[6-9]\d{9}$/.test(this.user?.phone||'')?this.user.phone:'';
      app.innerHTML='<div class="login"><div class="login-card"><h2>Contact mobile number</h2><p class="login-sub">For appointment communication only — not SMS-verified.</p><label for="contact-mobile">Indian mobile number</label><input id="contact-mobile" class="inp" type="tel" inputmode="numeric" maxlength="10" value="'+phone+'" placeholder="10-digit mobile"/><div id="contact-error" role="alert" style="color:var(--error)"></div><button class="btn btn-p btn-block" onclick="A.saveSecureContact()" style="margin-top:12px">Save contact</button><button class="btn btn-g btn-block" onclick="location.hash=\'#/customer/profile\'">Back</button></div></div>';
    },

    async saveSecureContact() {
      const phone=document.getElementById('contact-mobile')?.value?.trim()||'', el=document.getElementById('contact-error');
      if(!validIndianPhone(phone)){if(el)el.textContent='Enter a valid 10-digit mobile number.';return;}
      const {error}=await window.supabase.rpc('dormeds_set_contact_phone',{p_phone:phone});
      if(error){if(el)el.textContent=error.message;return;}
      await this._refreshAuthenticatedProfile();
      location.hash='#/customer/profile';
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
      try{window.sessionStorage?.removeItem('dm_google_portal');}catch{}
      const staff=this.role && this.role!=='customer';
      this._customerReturn=null;
      await window.supabase?.auth?.signOut();
      for (const key of ['_physioNotifyChannel','_centreBookingChannel','_careLabChannel']) { if(this[key]) { await window.supabase?.removeChannel(this[key]); this[key]=null; } }
      this._bookingDraft=null; this._bookingChoice=null; this._dmCareRows=[]; this._dmNearbySelected={};
      localStorage.removeItem('dmed_user');localStorage.removeItem('dmed_role');localStorage.removeItem('dmed_admin_role');
      this.user = null; this.role = null; this.adminRole = null;
      this._authMode = 'login';
      location.hash = (window.DORMEDS_STAFF_PORTAL||staff)?'#/portals':'#/';
    }
  });
})();
