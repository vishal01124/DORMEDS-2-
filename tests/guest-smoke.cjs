const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
class DormedsApp {
  toast(){}
  go(){}
  viewCustomer(app,view){this.sharedView=view;app.innerHTML='original dashboard';}
  viewDash(){this.staffRendered=true;}
  addCart(){throw Error('Guest used persistent cart');}
  rmCart(){} updQty(){} saveItem(){} validateAndCheckout(){}
}
const location={hash:'#/customer/home',origin:'https://example.org',pathname:'/index.html',href:'https://example.org/index.html',assign(url){this.redirected=url;}};
const app={innerHTML:''}, document={getElementById:id=>id==='app'?app:null};
const ctx={DormedsApp,location,document,window:{},console,Date,URL};
vm.runInNewContext(fs.readFileSync('secure-auth.js','utf8'),ctx);
vm.runInNewContext(fs.readFileSync('guest-customer.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();
 a._refreshAuthenticatedProfile=async()=>null;
 a.ensurePartnerGps=()=>false;
 a.cart=[{mid:'private'}];
 await a.route();assert.equal(a.sharedView,undefined);
 a.ensurePartnerGps=()=>true;
 await a.route();assert.equal(a.sharedView,'home');assert.equal(a.cart.length,0);
 location.hash='#/customer/cart';await a.route();assert.equal(a.sharedView,'cart');
 location.hash='#/customer/bptbook';await a.route();
 assert.equal(location.hash,'#/login/customer');assert.equal(a._customerReturn,'#/customer/bptbook');
 location.hash='#/pharmacy/home';await a.route();
 assert.equal(location.redirected,'https://example.org/staff.html#/pharmacy/home');
 assert.equal(a.staffRendered,undefined);
 ctx.window.DORMEDS_STAFF_PORTAL=true;
 location.hash='#/';await a.route();assert.match(app.innerHTML,/Staff Portal/);
 location.hash='#/pharmacy/home';await a.route();assert.equal(location.hash,'#/login/pharmacy');
 location.hash='#/customer/home';await a.route();assert.equal(location.redirected,'https://example.org/index.html#/customer/home');
 a.viewLogin(app,'customer');assert.match(app.innerHTML,/Customer sign in/);assert.doesNotMatch(app.innerHTML,/Continue with Google/);
 a.viewLogin(app,'pharmacy');assert.match(app.innerHTML,/Pharmacy sign in/);assert.doesNotMatch(app.innerHTML,/Google/);
 assert.match(fs.readFileSync('staff.html','utf8'),/DORMEDS_STAFF_PORTAL = true/);
 console.log('Shared customer dashboard and separate staff portal smoke tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
