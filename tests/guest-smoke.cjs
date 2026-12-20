const assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
class DormedsApp {
  toast(){}
  viewLanding(){this.landing=true;}
  go(){}
  viewCustomer(){this.privateRendered=true;}
  viewDash(){this.staffRendered=true;}
  viewLogin(){}
}
const location={hash:'#/customer/home',origin:'https://example.org',pathname:'/'};
const app={innerHTML:''}, document={getElementById:id=>id==='app'?app:null};
const ctx={DormedsApp,location,document,window:{},console,Date};
vm.runInNewContext(fs.readFileSync('secure-auth.js','utf8'),ctx);
vm.runInNewContext(fs.readFileSync('guest-customer.js','utf8'),ctx);
(async()=>{
 const a=new DormedsApp();
 a._refreshAuthenticatedProfile=async()=>null;
 a.ensurePartnerGps=()=>false;
 a.viewGuestCustomer=()=>{a.guestRendered=true;};
 await a.route();assert.equal(a.guestRendered,undefined);
 a.ensurePartnerGps=()=>true;
 await a.route();assert.equal(a.guestRendered,true);
 location.hash='#/customer/bptbook';await a.route();
 assert.equal(location.hash,'#/login/customer');assert.equal(a._customerReturn,'#/customer/bptbook');
 assert.equal(a.privateRendered,undefined);
 location.hash='#/pharmacy/home';await a.route();
 assert.equal(location.hash,'#/login/pharmacy');assert.equal(a.staffRendered,undefined);
 location.hash='#/';await a.route();assert.equal(location.hash,'#/customer/home');
 location.hash='#/portals';await a.route();assert.equal(a.landing,true);
 a.viewLogin(app,'customer');assert.match(app.innerHTML,/Customer sign in/);assert.doesNotMatch(app.innerHTML,/Continue with Google/);
 a.viewLogin(app,'pharmacy');assert.match(app.innerHTML,/Continue with Google/);
 console.log('Guest routing and role separation smoke tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1;});
