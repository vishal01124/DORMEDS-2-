/* Customer guest entry: no anonymous auth account, no private data or mutations. */
(() => {
  'use strict';
  const P=DormedsApp.prototype;
  const byId=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const base=()=>location.origin+location.pathname;
  const go=P.go;
  P.go=function(role){if(role==='customer')location.hash='#/customer/home';else go.apply(this,arguments);};
  // Reuse the original responsive customer shell and all public catalogue views.
  P.viewGuestCustomer=function(app,view,param){
    this._guestCart=this._guestCart||[];
    this.cart=this._guestCart;
    this.viewCustomer(app,view,param);
  };
  const add=P.addCart, remove=P.rmCart, quantity=P.updQty, save=P.saveItem, checkout=P.validateAndCheckout, logout=P.logout;
  P.addCart=function(id){
    if(!this._guestBrowsing)return add.apply(this,arguments);
    const m=this.db.getOne('medicines',id);if(!m)return;
    const cart=this._guestCart=this._guestCart||[];
    const row=cart.find(c=>c.mid===id);
    if(row)row.qty=Math.min(99,row.qty+1);
    else cart.push({mid:id,name:m.name,price:m.price,mrp:m.mrp,icon:m.icon,qty:1,rx:m.rx});
    this.cart=cart;this.toast('Added to sample cart');this.route();
  };
  P.rmCart=function(id){
    if(!this._guestBrowsing)return remove.apply(this,arguments);
    this.cart=this._guestCart=(this._guestCart||[]).filter(c=>c.mid!==id);this.route();
  };
  P.updQty=function(id,d){
    if(!this._guestBrowsing)return quantity.apply(this,arguments);
    const c=(this._guestCart||[]).find(x=>x.mid===id);if(!c)return;
    c.qty=Math.min(99,c.qty+d);if(c.qty<=0){this.rmCart(id);return;}this.route();
  };
  P.saveItem=function(){if(this._guestBrowsing){location.hash='#/customer/profile';return;}return save.apply(this,arguments);};
  P.validateAndCheckout=function(){if(this._guestBrowsing){location.hash='#/customer/checkout';return;}return checkout.apply(this,arguments);};
  P.logout=function(){this._guestCart=[];this.cart=[];return logout.apply(this,arguments);};
  // Staff portal is a separate entry point, with the same Supabase session and approved roles.
  P.openStaffPortal=function(hash='#/portals'){
    const url=new URL('staff.html',location.href);url.hash=hash;location.assign(url.href);
  };
  P.openCustomerPortal=function(){
    const url=new URL('index.html',location.href);url.hash='#/customer/home';location.assign(url.href);
  };
  P.viewStaffLanding=function(app,profile){
    app.innerHTML='<div class="landing"><div class="land-content anim-up"><div class="land-logo"><img src="assets/logo.png" class="logo-img" alt="DORMEDS"></div><h1>DORMEDS <span class="hl">Staff Portal</span></h1><p class="land-sub">For approved pharmacy, delivery, centre and administrative staff only.</p>'+ (profile?.role==='customer'?'<p class="card" style="padding:12px">For Centre Admin access, choose Centre Admin or Register / Check my request below. Other staff accounts require Super Admin approval.</p><button class="btn btn-g btn-block" onclick="A.staffPortalSignOut()">Sign out</button>':'')+'<div class="roles">'+[['pharmacy','🏪','Pharmacy'],['delivery','🚴','Delivery Partner'],['service-centre','🏥','Centre Admin'],['admin','⚙️','Staff Admin']].map(([role,icon,label])=>'<div class="role-c" onclick="location.hash=\'#/login/'+role+'\'"><span class="rc-icon">'+icon+'</span><h3>'+label+'</h3><p>'+ (role==='service-centre'?'Email &amp; password':'Google sign in') +'</p></div>').join('')+'<div class="role-c" onclick="location.hash=\'#/super-admin\'"><span class="rc-icon">🔐</span><h3>Super Admin</h3><p>Owner login</p></div></div><button class="btn btn-g btn-block" onclick="A.openCustomerPortal()">Customer website</button></div></div>';
  };
  P.staffPortalSignOut=async function(){
    await window.supabase.auth.signOut();this.user=null;this.role=null;location.hash='#/portals';this.route();
  };
  P.viewCustomerEmailLogin=function(app){
    const register=this._authMode==='register';
    app.innerHTML='<div class="login"><div class="login-card"><div class="login-icon">🔐</div><h2>'+(register?'Create your customer account':'Customer sign in')+'</h2><p class="login-sub">Use your email and password to book or manage private records. Already registered as a centre? Sign in with that same email and password.</p><form onsubmit="event.preventDefault();A.submitCustomerEmail(this)">'+(register?'<label>Full name<input class="inp" name="full_name" required maxlength="120" autocomplete="name"></label>':'')+'<label>Email<input class="inp" id="customer-email" value="'+esc(this._customerEmailHint||'')+'" name="email" type="email" required autocomplete="email" maxlength="254"></label><label>Password<input class="inp" name="password" type="password" required minlength="8" autocomplete="'+(register?'new-password':'current-password')+'"></label><div id="customer-auth-message" role="status" style="margin:12px 0"></div><button class="btn btn-p btn-block" type="submit">'+(register?'Create account':'Sign in')+'</button></form><button class="btn btn-g btn-block" onclick="A.toggleAuthMode()">'+(register?'Already have an account? Sign in':'New customer? Create account')+'</button><button class="btn btn-g btn-block" onclick="A.sendCustomerPasswordReset()">Forgot password / set password for existing email</button><button class="btn btn-g btn-block" onclick="A._customerReturn=null;location.hash=\'#/customer/home\'">Continue browsing</button></div></div>';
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
      if(this._authMode==='register' && this.duplicateSignup(data,error)){
        this._customerEmailHint=email;
        this._authMode='login';
        this.viewCustomerEmailLogin(byId('app'));
        byId('customer-auth-message').textContent='Email already registered. Sign in or choose Forgot password below.';
        this._customerEmailHint='';
        return;
      }
      if(error)throw error;
      if(!data.session){message.textContent='Check your email for the confirmation link. Already registered? Sign in or choose Forgot password.';return;}
      const profile=await this._refreshAuthenticatedProfile();
      if(!profile||profile.role!=='customer'){
        await sb.auth.signOut();
        this.toast('Use the appropriate approved staff portal for staff accounts.','error');return;
      }
      if(this._partnerGps?.user==='guest')this._partnerGps.user=this.user.id;
      if(this._guestCart?.length){this.cart=this._guestCart.slice();this._guestCart=[];}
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
