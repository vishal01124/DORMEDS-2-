const vm=require('node:vm');const fs=require('node:fs');const assert=require('node:assert/strict');
const context=vm.createContext({console,DormedsApp:function(){},document:{getElementById:()=>null,createElement:()=>({}),head:{appendChild(){}}}});
for(const file of ['secure-auth.js','physio-booking.js','care-marketplace.js','booking-flow.js','subscriptions.js'])vm.runInContext(fs.readFileSync(file,'utf8'),context,{filename:file});
const p=context.DormedsApp.prototype;
for(const name of ['verifyOtp','cBptBook','cLabBook','cCareStage','chooseCareCentre','reviewCareBooking','submitReviewedBooking','loadCareNotifications','saCareBookings'])assert.equal(typeof p[name],'function',name);
assert.match(p.cCareStage.call({},'lab','details'),/Choose a centre/);
const app=Object.create(p);app._dmCareRows=[{id:'lab1',name:'Test lab',servicesList:[{service_name:'Blood test',charge:150,home_collection_fee:50}]}];app._dmCareKind='lab';app._dmCareLabVisit='home';context.location={hash:''};app.chooseCareCentre('lab','lab1');assert.equal(context.location.hash,'#/customer/labbook/therapy');assert.match(app.cCareStage('lab','therapy'),/₹200.00/);app.choosePublishedService(0);assert.equal(context.location.hash,'#/customer/labbook/details');assert.equal(app._bookingChoice.charge,200);
console.log('Care module smoke checks passed');
