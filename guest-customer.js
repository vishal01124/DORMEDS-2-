/* Customer guest entry: no anonymous auth account, no private data or mutations. */
(() => {
  'use strict';
  const P=DormedsApp.prototype;
  const byId=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const base=()=>location.origin+location.pathname;
  const go=P.go;
  P.go=function(role){if(role==='customer')location.hash='#/customer/home';else go.apply(this,arguments);};
  P.viewGuestCustomer=function(app,view,param){
    let query='';try{query=decodeURIComponent(param||'');}catch{}
    if(view==='product'){query=this.db.getOne('medicines',query)?.name||'';}
    app.innerHTML='<div class="m-head"><div style="display:flex;align-items:center;gap:10px"><img src="assets/icon.png" alt="" class="hdr-logo-img"><strong>DORMEDS</strong></div><button class="btn btn-g btn-sm" onclick="location.hash=\'#/login/customer\'">Sign in</button></div><main class="mob-content page" style="max-width:1000px;margin:0 auto;padding:16px"><h2>Find healthcare near you</h2><p style="margin:8px 0 16px;color:var(--text-secondary)">Browse without an account. Sign in to book appointments or access private records.</p>'+this.partnerFinder(query)+'<h3 style="margin:18px 0 10px">Healthcare services</h3><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px"><button class="card btn" style="padding:20px;display:grid;gap:8px;justify-items:start" onclick="location.hash=\'#/customer/bptbook\'"><span style="font-size:24px">🧘</span>Physiotherapy <small>Home / clinic visit</small></button><button class="card btn" style="padding:20px;display:grid;gap:8px;justify-items:start" onclick="location.hash=\'#/customer/labbook\'"><span style="font-size:24px">🧪</span>Laboratory <small>Home / lab visit</small></button></div><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:20px"><button class="btn btn-p" onclick="location.hash=\'#/customer/orders\'">My bookings & orders</button><button class="btn btn-g" onclick="location.hash=\'#/customer/profile\'">My account</button><button class="btn btn-g" onclick="location.hash=\'#/portals\'">Staff / Super Admin</button></div></main>';
    this.findPartnerPharmacies();
  };
  P.viewCustomerEmailLogin=function(app){
    const register=this._authMode==='register';
    app.innerHTML='<div class="login"><div class="login-card"><div class="login-icon">🔐</div><h2>'+(register?'Create your customer account':'Customer sign in')+'</h2><p class="login-sub">Use your email and password to book or manage private records. No Google login required.</p><form onsubmit="event.preventDefault();A.submitCustomerEmail(this)">'+(register?'<label>Full name<input class="inp" name="full_name" required maxlength="120" autocomplete="name"></label>':'')+'<label>Email<input class="inp" id="customer-email" name="email" type="email" required autocomplete="email" maxlength="254"></label><label>Password<input class="inp" name="password" type="password" required minlength="8" autocomplete="'+(register?'new-password':'current-password')+'"></label><div id="customer-auth-message" role="status" style="margin:12px 0"></div><button class="btn btn-p btn-block" type="submit">'+(register?'Create account':'Sign in')+'</button></form><button class="btn btn-g btn-block" onclick="A.toggleAuthMode()">'+(register?'Already have an account? Sign in':'New customer? Create account')+'</button>'+(!register?'<button class="btn btn-g btn-block" onclick="A.sendCustomerPasswordReset()">Forgot password / set password for existing email</button>':'')+'<button class="btn btn-g btn-block" onclick="A._customerReturn=null;location.hash=\'#/customer/home\'">Continue browsing</button></div></div>';
  };
  P.submitCustomerEmail=async function(form){
    if(this._authBusy)return;
    this._authBusy=true;const button=form.querySelector('button[type=submit]');button.disabled=true;
    const message=byId('customer-auth-message'), f=new FormData(form);
    const email=String(f.get('email')||'').trim(), password=String(f.get('password')||'');
    try{
      const sb=window.supabase;
      const {data,error}=this._authMode==='register'
        ?await sb.auth.signUp({email,password,options:{data:{full_name:String(f.get('full_name')||'').trim()},emailRedirectTo:base()}})
        :await sb.auth.signInWithPassword({email,password});
      if(error)throw error;
      if(!data.session){message.textContent='Check your email for the confirmation link, then return to DORMEDS and sign in.';return;}
      const profile=await this._refreshAuthenticatedProfile();
      if(!profile||profile.role!=='customer'){
        await sb.auth.signOut();
        this.toast('Use the appropriate approved staff portal for staff accounts.','error');return;
      }
      if(this._partnerGps?.user==='guest')this._partnerGps.user=this.user.id;
      this._authMode='login';
      const target=this._customerReturn;this._customerReturn=null;
      location.hash=target&&/^#\/customer\//.test(target)?target:'#/customer/home';
    }catch(e){message.textContent=e.message||'Could not sign in. Try again.';}
    finally{this._authBusy=false;button.disabled=false;}
  };
  P.sendCustomerPasswordReset=async function(){
    const email=byId('customer-email')?.value.trim(), message=byId('customer-auth-message');
    if(!email||!byId('customer-email').checkValidity()){message.textContent='Enter your email first.';return;}
    if(this._authBusy)return;this._authBusy=true;
    try{
      const {error}=await window.supabase.auth.resetPasswordForEmail(email,{redirectTo:base()+'#/reset-password'});
      message.textContent=error?error.message:'If this account exists, check your email for the password link.';
    }catch(e){message.textContent='Unable to send the email. Try again later.';}finally{this._authBusy=false;}
  };
  P.viewCustomerPasswordReset=function(app){
    app.innerHTML='<div class="login"><div class="login-card"><h2>Set your customer password</h2><form onsubmit="event.preventDefault();A.updateCustomerPassword(this)"><label>New password<input class="inp" name="password" type="password" required minlength="8" autocomplete="new-password"></label><p id="customer-reset-message" role="status"></p><button class="btn btn-p btn-block">Save password</button></form><button class="btn btn-g btn-block" onclick="location.hash=\'#/customer/home\'">Back</button></div></div>';
  };
  P.updateCustomerPassword=async function(form){
    if(this._authBusy)return;this._authBusy=true;
    const p=byId('customer-reset-message');
    try{
      const profile=await this._refreshAuthenticatedProfile();
      if(profile?.role!=='customer'){p.textContent='Open a valid customer password reset link.';return;}
      const {error}=await window.supabase.auth.updateUser({password:new FormData(form).get('password')});
      if(error)throw error;
      this.toast('Password saved.','success');location.hash='#/customer/home';
    }catch(e){p.textContent=e.message||'Unable to save password.';}finally{this._authBusy=false;}
  };
})();
