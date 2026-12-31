// Tests the rider GPS lifecycle without requesting real device location or production APIs.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {setImmediate:turn}=require('node:timers/promises');
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function harness(){
 const gps=[],calls=[],routes=[],timers=new Map(),watches=new Map();let n=0,hold=null,routeHold=null;
 class App{constructor(){this.user={id:'test-rider',role:'delivery'};}logout(){this.user=null;}}
 const win={supabase:{rpc:async(name,args={})=>{
  if(name==='dormeds_dispatch_gps_offers'){routes.push(true);if(routeHold){const h=routeHold;routeHold=null;return h.promise;}return {data:{quoted:0}};}
  if(args.p_action==='location'){calls.push(args.p_data);if(hold&&args.p_data.online){const h=hold;hold=null;await h.promise;}}
  return {data:{ok:true}};
 },functions:{invoke:async()=>{routes.push(true);if(routeHold){const h=routeHold;routeHold=null;return h.promise;}return {data:{quoted:0,failed:0}};}}}};
 const context={window:win,DormedsApp:App,document:{getElementById:()=>null},navigator:{geolocation:{
  getCurrentPosition:cb=>gps.push(cb),watchPosition:cb=>{const id=++n;watches.set(id,cb);return id;},clearWatch:id=>watches.delete(id)
 }},setInterval:cb=>{const id=++n;timers.set(id,cb);return id;},clearInterval:id=>timers.delete(id),setTimeout,Date,Promise,Number,Math,Error};
 vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'../delivery-dispatch.js'),'utf8'),context);
 return {app:new App(),gps,calls,routes,timers,watches,hold(){hold=deferred();return hold;},holdRoute(){routeHold=deferred();return routeHold;},fix(){gps.shift()({coords:{latitude:23,longitude:72}});}};
}
(async()=>{
 // Delayed permission response must not restart a rider who has already gone offline.
 let h=harness();let a=h.app.startDispatchGPS();await h.app.offlineDispatchGPS();h.fix();await a;assert.deepEqual(h.calls.map(x=>x.online),[false]);assert.equal(h.watches.size,0);
 // An in-flight online update must complete before the final offline update.
 h=harness();let gate=h.hold();a=h.app.startDispatchGPS();h.fix();await turn();const off=h.app.offlineDispatchGPS();await turn();assert.deepEqual(h.calls.map(x=>x.online),[true]);gate.resolve();await Promise.all([a,off]);assert.deepEqual(h.calls.map(x=>x.online),[true,false]);assert.equal(h.watches.size,0);assert.equal(h.routes.length,0);
 // A late route response must not change stopped state or trigger new route calls.
 h=harness();gate=h.holdRoute();a=h.app.startDispatchGPS();h.fix();await a;await turn();assert.equal(h.routes.length,1);await h.app.offlineDispatchGPS();gate.resolve({error:{message:'late failure'}});await turn();assert.equal(h.app._ddRoutingError,undefined);assert.equal(h.watches.size,0);assert.equal(h.calls.at(-1).online,false);
 // Logout invalidates the permission request before it can send a location.
 h=harness();a=h.app.startDispatchGPS();await h.app.logout();h.fix();await a;assert.equal(h.app.user,null);assert.deepEqual(h.calls.map(x=>x.online),[false]);assert.equal(h.watches.size,0);
 console.log('PASS: stale GPS permission, serialized online/offline, late routing reply and logout cancellation');
})().catch(e=>{console.error(e);process.exitCode=1;});
