const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class DormedsApp {cCart(){return 'sample cart';} toast(){} route(){} getPartnerLocation(){return g;} logout(){}}
const root={innerHTML:''},g={source:'manual'},document={getElementById:id=>id==='dm-comparison-results'?root:null};
let confirm=true;const context={DormedsApp,document,window:{confirm:()=>confirm},location:{hash:''},console};vm.createContext(context);vm.runInContext(fs.readFileSync(require('node:path').join(__dirname,'..','medicine-comparison.js'),'utf8'),context);
const a=new DormedsApp();a._guestBrowsing=true;a._dmComparison={root,g,q:'Dolo',radius:4,filter:'near',list:[{id:'p1',name:'Loki',open_now:false,address:'A',distance_km:1,items:[{medicine_name:'Dolo',price:20,pack_label:'15 tabs'},{medicine_name:'Missing price',price:null}]},{id:'p2',name:'Other',open_now:true,address:'B',distance_km:2,items:[{medicine_name:'Dolo',price:30,pack_label:'10 tabs'}]}]};
a.renderMedicineComparison('near');assert.match(root.innerHTML,/Add to Cart/);assert.match(root.innerHTML,/View Cart \(0\)/);assert.doesNotMatch(root.innerHTML,/tel:/);
const btn=(p,m)=>({dataset:{pharmacy:p,medicine:m}});
a.addPartnerCart(btn('p1','Missing price'));assert.equal(a._partnerCart,undefined);
a.addPartnerCart(btn('p1','Dolo'));a.addPartnerCart(btn('p1','Dolo'));assert.equal(a._partnerCart.items[0].qty,2);assert.match(root.innerHTML,/View Cart \(2\)/);assert.match(a.cCart(),/₹40/);assert.match(a.cCart(),/opening status unconfirmed/);assert.match(a.cCart(),/Live checkout is not enabled yet/);
confirm=false;a.addPartnerCart(btn('p2','Dolo'));assert.equal(a._partnerCart.pharmacy,'p1');
a.changePartnerCart(0,-1);assert.equal(a._partnerCart.items[0].qty,1);
a.changePartnerCart(0,0);assert.equal(a._partnerCart,null);
a.addPartnerCart(btn('p2','Dolo'));assert.match(a.cCart(),/₹30/);
a._guestBrowsing=false;a.user={id:'second'};assert.match(a.cCart(),/No live medicines/);assert.equal(a._partnerCart,null);
a.addPartnerCart(btn('p2','Dolo'));a.logout();assert.equal(a._partnerCart,null);
console.log('PASS: live add, missing price, closed pharmacy, quantity, subtotal, cross-pharmacy confirmation, account isolation, logout and contact privacy');
