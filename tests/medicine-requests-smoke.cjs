const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes={},location={hash:'#/customer/prescription'},calls=[];
class DormedsApp{
 constructor(){this.user={id:'patient'};this.cart=[];this.toast=msg=>this.message=msg;}
 viewCustomer(){} logout(){} getPartnerLocation(){return {lat:23,lon:72};}
}
const context={DormedsApp,window:{confirm:()=>true},document:{getElementById:id=>nodes[id]},location,crypto:{randomUUID:()=>'request-id'},console,setTimeout};
vm.runInNewContext(fs.readFileSync('medicine-orders.js','utf8'),context);
(async()=>{
 const app=new DormedsApp();
 assert.match(app.cPrescription(),/Read prescription text/);
 assert.match(app.cPrescription(),/PDF, JPG, PNG/);
 assert.doesNotMatch(app.cCheckout(),/Create Demo Order|AI-powered OCR/);
 assert.match(app.cCart(),/No live pharmacy items selected/);
 const root=nodes['dm-comparison-results']={};
 app._dmComparison={root,list:[{id:'ph',name:'Pharmacy & Co.',open_now:true,items:[{medicine_name:'Test item',price:5,pack_label:'strip'}]}]};
 app.chooseLiveMedicine({dataset:{pharmacy:'ph',medicine:'Test item'}});
 assert.equal(location.hash,'#/customer/checkout');assert.match(app.cCart(),/Test item/);
 const file={type:'image/png',size:100,name:'rx.png',lastModified:1};
 const form=nodes['dm-live-order-form']={elements:{pharmacy:{value:'ph'},name:{value:'Patient'},phone:{value:'9876543210'},address:{value:'Test address'},note:{value:''},rx:{files:[file]}},querySelectorAll:()=>[],reportValidity:()=>true,querySelector:()=>({disabled:false})};
 const msg=nodes['dm-live-order-message']={};nodes['dm-live-ocr-status']={};
 await app.readLiveRxText(form);assert.match(nodes['dm-live-ocr-status'].textContent,/unavailable/);assert.equal(form.elements.note.value,'');
 context.window.supabase={storage:{from:n=>({upload:async(path,f,options)=>{calls.push({n,path,options});return {};}})},rpc:async(n,p)=>{calls.push({n,p});return {error:{message:'Database failed'}}}};
 await app.submitLiveMedicine(form);assert.match(msg.textContent,/Database failed/);assert.equal(location.hash,'#/customer/checkout');
 context.window.supabase.rpc=async(n,p)=>{calls.push({n,p});return {data:'request-id'}};
 await app.submitLiveMedicine(form);assert.equal(location.hash,'#/customer/orders');assert.equal(calls.filter(c=>c.path).length,1);assert.equal(calls.filter(c=>c.p).length,2);
 assert.equal(calls[0].n,'dormeds-medicine-prescriptions');assert.equal(calls[0].options.upsert,false);
 assert.equal(calls[1].p.p_id,calls[2].p.p_id);
 const ord=nodes['dm-live-orders']={};context.window.supabase.from=()=>({select:()=>({eq:()=>({order:()=>({limit:async()=>({data:[{id:'x',status:'accepted',pharmacy_name:'<test>',customer_name:'P',items:[],subtotal:0}]})})})})});
 await app.loadLiveMedicineOrders(false);assert.match(ord.innerHTML,/Accepted by pharmacy/);assert.match(ord.innerHTML,/&lt;test&gt;/);assert.doesNotMatch(ord.innerHTML,/Completed|<test>/);
 app.logout();assert.equal(app._liveRows,null);
 console.log('Medicine request UI: live selection, manual fallback, private upload, lost-response retry, no premature success, status and escaping passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
