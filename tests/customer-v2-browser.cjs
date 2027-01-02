/* Isolated browser regression: never contacts Supabase or real customers. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const root=path.resolve(__dirname,'..');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp','.json':'application/json','.png':'image/png'};
const mock=`
export function createClient() {
 const profile={user_id:'fixture-patient',full_name:'Test Patient',contact_phone:'9876543210',role:'customer',status:'active'};
 const user=()=>window.__signedIn?{id:profile.user_id,user_metadata:{}}:null;
 const pharmacy={id:'fixture-pharmacy',name:'Fixture Pharmacy',address:'Test area',distance_km:1.4,open_now:true,stock_reported:true,items:[{medicine_name:'Paracetamol 500 mg',price:25,pack_label:'strip'}]};
 const queries=[];
 return {
 auth:{getSession:async()=>({data:{session:user()?{user:user()}:null}}),getUser:async()=>({data:{user:user()}}),onAuthStateChange:()=>({}),signOut:async()=>({})},
 channel:()=>({on(){return this},subscribe(){return this}}),removeChannel:async()=>{},
 from(table){let filters={}; const finish=()=> {
 const result=table==='service_centres'?[{id:'fixture-'+filters.category,name:'Fixture '+filters.category+' centre',category:filters.category,address:'Test area',phone:'9876543210',latitude:23.01,longitude:72.01,service_centre_services:[{id:'service-a',service_name:filters.category==='lab'?'CBC':'Pain management',charge:300,home_collection_fee:100,home_visit_fee:100,active:true},{id:'service-b',service_name:'Additional service',charge:400,home_collection_fee:100,home_visit_fee:100,active:true}],service_centre_reviews:[]}]:table==='medicine_order_requests'?[{id:'fixture-order',status:'accepted',pharmacy_name:pharmacy.name,customer_name:profile.full_name,phone:'9876543210',address:'Test address',items:[],created_at:'2026-12-31T10:00:00Z'}]:[];
 return {data:result,error:null};};
 const q={select(){return q},eq(k,v){filters[k]=v;return q},not(){return q},gte(){return q},order(){return q},limit(){return q},in(){return q},maybeSingle:async()=>({data:profile,error:null}),then(resolve,reject){return Promise.resolve(finish()).then(resolve,reject)}};return q;},
 rpc:async(name,p)=>{queries.push(name); window.__rpcs=queries; if(name==='dormeds_find_partner_pharmacies'||name==='dormeds_compare_medicine_pharmacies')return {data:{radius_km:4,pharmacies:[pharmacy]}};if(name==='dormeds_dispatch')return {data:{state:'out_for_delivery',pin_set:true,otp:'845203',otp_expiry:'2027-01-02T12:00:00Z',distance_basis:'gps_drop',rider:{name:'Fixture Rider',phone:'9876543210',lat:23.01,lon:72.01}}};if(name==='dormeds_order_pharmacy_contact')return {data:'9876543210'};if(name==='dormeds_centre_opening_status')return {data:[{centre_id:'fixture-lab',open_now:true},{centre_id:'fixture-physio',open_now:true}]};return {data:[]};}
 };
}
`;
const server=http.createServer((req,res)=>{
 const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname), f=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));
});
async function noOverflow(page,label){await page.waitForTimeout(350);const {scroll,w}=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,w:innerWidth}));assert.ok(scroll<=w+2,`${label}: horizontal overflow ${scroll} / ${w}`);}
async function checkPhoto(page,selector,label){
 const result=await page.locator(selector).evaluate(async el=>{
  const style=getComputedStyle(el,'::before'), match=style.backgroundImage.match(/url\("?([^")]+)"?\)/);
  const image=new Image();if(match)image.src=match[1];await image.decode();
  const w=parseFloat(style.width),h=parseFloat(style.height);
  return {w,h,ratio:image.naturalWidth/image.naturalHeight,mode:style.backgroundSize,card:el.clientWidth};
 });
 assert.equal(result.mode,'contain',label+' should never crop a face');
 assert.ok(Math.abs(result.w/result.h-result.ratio)<.015,label+' native framing');
 assert.ok(result.w<=result.card+1,label+' photo fully fits card');
}
async function main(){
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--no-sandbox']});
 try{
 for(const width of [360,390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:width>1000?1000:844},geolocation:{latitude:23,longitude:72,accuracy:10},permissions:['geolocation'],serviceWorkers:'block'});
  await ctx.addInitScript(()=>{window.__signedIn=false;});
  await ctx.route('**/*',async r=>{const u=r.request().url();if(u.startsWith(base))return r.continue();if(u.includes('cdn.jsdelivr.net/npm/@supabase/supabase-js'))return r.fulfill({contentType:'text/javascript',body:mock});return r.abort();});
  const page=await ctx.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/#/customer/home');
  await page.locator('.dv-home-hero').waitFor();await page.getByText('Fixture Pharmacy',{exact:true}).waitFor();
  await noOverflow(page,'home '+width);await checkPhoto(page,'.dv-home-hero','Doctor '+width);await checkPhoto(page,'.dv-lab-banner','Lab banner '+width);assert.equal(await page.locator('#homeSearch').count(),1);
  assert.equal(await page.locator('#partner-pharmacy-results').count(),1);assert.equal(await page.locator('.dv-service').count(),3);
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'home-'+width+'.png'),fullPage:true});
  await page.locator('.dv-location').click();await page.locator('#dm-locate-manual').waitFor();assert.equal(await page.locator('.dv-home-hero').count(),0);
  await page.locator('#dm-locate-manual').click();await page.locator('#dm-manual-coordinates').waitFor();
  await page.locator('#dm-manual-coordinates').evaluate(el=>el.open=true);
  await page.locator('[name=lat]').fill('23');await page.locator('[name=lon]').fill('72');
  await page.getByRole('button',{name:'Confirm location'}).click();await page.locator('.dv-home-hero').waitFor();
  assert.match(await page.locator('.dv-location').innerText(),/Selected map location/);
  await page.locator('#homeSearch').fill('Paracetamol');await page.locator('#homeSearch').press('Enter');await page.getByRole('button',{name:'Add to Cart'}).waitFor();await noOverflow(page,'search '+width);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'search-'+width+'.png'),fullPage:true});
  await page.getByRole('button',{name:'Add to Cart'}).click();await page.getByRole('link',{name:'View Cart (1)'}).click();await page.getByText('Live pharmacy cart (1)').waitFor();await noOverflow(page,'cart '+width);
  await page.evaluate(()=>location.hash='#/customer/labbook');await page.getByRole('heading',{name:'Customer sign in'}).waitFor();
  assert.equal(await page.locator('.dv-care-hero').count(),0);
  // Authenticate only the isolated fixture; existing router still grants access.
  await page.evaluate(()=>{window.__signedIn=true;location.hash='#/customer/home';});
  await page.locator('.dv-home-hero').waitFor();
  if(await page.locator('#dm-locate-action').count())await page.locator('#dm-locate-action').click();
  await page.evaluate(()=>location.hash='#/customer/search/Paracetamol');
  await page.getByRole('button',{name:'Add to Cart'}).waitFor();await page.getByRole('button',{name:'Add to Cart'}).click();
  await page.getByRole('link',{name:'View Cart (1)'}).click();await page.getByRole('button',{name:'Proceed to checkout'}).click();
  await page.locator('#dm-live-order-form').waitFor();
  await page.locator('[name=address]').fill('Synthetic test address');
  await page.locator('[name=delivery_lat]').fill('23.02');await page.locator('[name=delivery_lon]').fill('72.02');
  await page.locator('[name=delivery_consent]').check();
  await page.getByRole('button',{name:'Continue to payment'}).click();await page.getByText('2. Payment & review').waitFor();
  assert.equal(await page.getByRole('radio',{name:'Cash on Delivery'}).isChecked(),true);await noOverflow(page,'checkout '+width);
  assert.equal(await page.evaluate(()=>window.__rpcs.includes('dormeds_submit_dispatch_checkout')),false);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'checkout-'+width+'.png'),fullPage:true});
  await page.evaluate(()=>location.hash='#/customer/home');await page.locator('.dv-home-hero').waitFor();
  await page.locator('.dv-service[href="#/customer/labbook"]').click();await page.getByText('Book Laboratory Tests').waitFor();await page.locator('.dv-care-lab').waitFor();await noOverflow(page,'lab '+width);await checkPhoto(page,'.dv-care-lab','Lab booking '+width);if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'lab-banner-'+width+'.png'),fullPage:true});
  await page.getByRole('button',{name:/Lab Visit/}).click();await page.getByRole('button',{name:/Find centres near selected location/}).click();await page.getByText('Fixture lab centre',{exact:true}).waitFor();await page.getByRole('button',{name:'Select',exact:true}).click();
  await page.getByText('Choose one or more tests').waitFor();await page.locator('.dm-care-grid input[type=checkbox]').nth(0).check();await page.locator('.dm-care-grid input[type=checkbox]').nth(1).check();assert.match(await page.locator('#lab-total').innerText(),/2 selected/);
  await page.getByRole('button',{name:'Continue to patient details'}).click();await page.locator('#care-date').waitFor();await noOverflow(page,'lab details '+width);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'lab-'+width+'.png'),fullPage:true});
  await page.evaluate(()=>location.hash='#/customer/bptbook');await page.locator('.dv-care-physio').waitFor();await checkPhoto(page,'.dv-care-physio','Physio booking '+width);await noOverflow(page,'physio banner '+width);if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'physio-banner-'+width+'.png'),fullPage:true});await page.getByRole('button',{name:/Clinic Visit/}).click();await page.getByRole('button',{name:/Find centres near selected location/}).click();await page.getByText('Fixture physio centre',{exact:true}).waitFor();await page.getByRole('button',{name:'Select',exact:true}).click();
  await page.getByRole('button',{name:/Pain management/}).click();await page.locator('#care-date').waitFor();await noOverflow(page,'physio '+width);
  await page.evaluate(()=>location.hash='#/customer/orders');await page.getByText('Customer delivery OTP',{exact:true}).waitFor();assert.equal(await page.getByText('Pharmacy pickup OTP',{exact:true}).count(),0);assert.match(await page.locator('[data-dd-card]').innerText(),/845203/);await noOverflow(page,'orders '+width);
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'orders-'+width+'.png'),fullPage:true});
  await page.evaluate(()=>{localStorage.setItem('dmed_theme','dark');document.documentElement.dataset.theme='dark';location.hash='#/customer/home';});await page.locator('.dv-home-hero').waitFor();await noOverflow(page,'dark home '+width);await checkPhoto(page,'.dv-home-hero','Dark doctor '+width);await checkPhoto(page,'.dv-lab-banner','Dark lab '+width);assert.equal(await page.locator('.dv-live-finder .ph-info').evaluate(e=>getComputedStyle(e).color),'rgb(239, 249, 250)');
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'dark-'+width+'.png'),fullPage:true});
  assert.deepEqual(errors,[]);console.log('PASS',width,'GPS/manual, home, medicine/cart/checkout, guest auth gate, multi-test lab, physio, delivery OTP, dark theme; all using isolated fixtures.');
  await ctx.close();
 }
 }finally{await browser.close();server.close();}
}
main().catch(e=>{console.error(e);server.close();process.exitCode=1;});
