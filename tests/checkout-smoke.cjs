const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const nodes={},location={hash:'#/customer/cart'},calls=[];
class DormedsApp{constructor(){this.user={id:'patient',name:'Patient',phone:'9876543210'};this.cart=[];this.toast=()=>{};} viewCustomer(){} logout(){} getPartnerLocation(){return {lat:23,lon:72}}}
const ctx={DormedsApp,window:{},document:{getElementById:id=>nodes[id]},location,crypto:{randomUUID:()=>'request-id'},console,setTimeout,setInterval:()=>1};
const base=fs.existsSync(path.join(__dirname,'medicine-orders.js'))?__dirname:path.join(__dirname,'..');
vm.runInNewContext(fs.readFileSync(path.join(base,'medicine-orders.js'),'utf8'),ctx);
vm.runInNewContext(fs.readFileSync(path.join(base,'delivery-dispatch.js'),'utf8'),ctx);
(async()=>{
const a=new DormedsApp();a._partnerCart={owner:'patient',open:true,pharmacy:'p',name:'Pharmacy',items:[{name:'Test A',qty:2,price:25,pack:'strip'}]};a.beginPartnerCheckout();assert.equal(location.hash,'#/customer/checkout');
assert.match(a.cCheckout(),/Saved delivery address/);assert.match(a.cCheckout(),/Add new address/);assert.match(a.cCheckout(),/Cash on Delivery/);assert.match(a.cCheckout(),/Confirm delivery location/);
const fld=v=>({value:v}),btn={};const f={dataset:{},elements:{saved:fld(''),name:fld('Patient'),phone:fld('9876543210'),address:fld(''),label:fld('Home'),save_address:{checked:false},delivery_lat:fld(''),delivery_lon:fld(''),delivery_consent:{checked:false},pharmacy:{value:'p',selectedOptions:[{textContent:'Pharmacy'}]},payment:fld('cash_on_delivery'),rx:{files:[]},note:fld('')},querySelectorAll:()=>[{querySelector:k=>fld(k.includes('medicine')?'Test A':'2')}],querySelector:()=>btn,reportValidity:()=>true};
nodes['dm-live-order-form']=f;for(const k of ['dm-address-step','dm-payment-step','dm-payment-summary','dm-address-message','dm-live-order-message'])nodes[k]={style:{}};
ctx.window.supabase={from:()=>({select:()=>({eq:()=>({order:()=>({limit:async()=>({data:[{id:'a',label:'Home',recipient_name:'Patient',phone:'9876543210',address:'Saved address',delivery_lat:23,delivery_lon:72}]})})})}),insert:async x=>{calls.push(x);return {};}}),rpc:async(n,p)=>{calls.push({n,p});return {data:'request-id'}}};
await a.loadSavedDeliveryAddresses();assert.equal(f.elements.address.value,'Saved address');a.selectSavedDeliveryAddress(f);assert.equal(f.elements.address.value,'Saved address');
f.elements.saved.value='';a.selectSavedDeliveryAddress(f);assert.equal(f.elements.address.value,'');f.elements.address.value='New test address';f.elements.save_address.checked=true;f.elements.delivery_lat.value='23.02';f.elements.delivery_lon.value='72.02';f.elements.delivery_consent.checked=true;
a.advanceLiveCheckout(f);assert.equal(f.dataset.step,'payment');assert.match(nodes['dm-payment-summary'].innerHTML,/₹50/);assert.equal(calls.length,0);
a.editLiveCheckout();assert.equal(f.dataset.step,'address');a.advanceLiveCheckout(f);
await a.submitLiveMedicine(f);assert.equal(location.hash,'#/customer/orders');assert.equal(calls[0].address,'New test address');assert.equal(calls[1].n,'dormeds_submit_dispatch_checkout');assert.equal(calls[1].p.p_lat,23.02);assert.equal(calls[1].p.p_lon,72.02);assert.equal(calls[1].p.p_payment,'cash_on_delivery');assert.equal(calls[1].p.p_pharmacy,'p');assert.equal(calls[1].p.p_expected[0].price,25);assert.equal(a._partnerCart,null);
console.log('PASS: saved/new address, cart selection, payment review, COD, final request and cart reset.');
})().catch(e=>{console.error(e);process.exitCode=1});
