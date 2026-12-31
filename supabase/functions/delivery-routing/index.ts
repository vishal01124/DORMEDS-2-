// Geoapify Free plan. Never expose the routing API key to the browser.
import { createClient } from "npm:@supabase/supabase-js@2.89.0";
const origins = new Set(["https://vishal01124.github.io"]);
function point(lat:unknown,lon:unknown): string {
 if(lat==null||lon==null||lat===""||lon===""||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||Math.abs(Number(lat))>90||Math.abs(Number(lon))>180)throw new Error("Invalid coordinate");
 return Number(lat)+","+Number(lon);
}
Deno.serve(async (req) => {
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://vishal01124.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Vary":"Origin","Cache-Control":"no-store"};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), anon=Deno.env.get("SUPABASE_ANON_KEY"), key=Deno.env.get("GEOAPIFY_API_KEY");
 if(!url||!service||!anon||!key||Deno.env.get("GEOAPIFY_APPROVED_FOR_CUSTOMER_COORDINATES")!=="true")return reply({error:"Routing not configured"},503);
 const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user)return reply({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await db.rpc("dormeds_dispatch_route_inputs",{p_rider:user.id});
 if(error)return reply({error:"Rider unavailable"},403);
 let quoted=0,failed=0,limited=false;
 for(const x of data||[]){
  try{
   // Coordinates only. Never forward names, phone, medicines, order IDs or user IDs.
   // Two waypoint pairs = two baseline Geoapify credits. Provider's Free plan stops at quota.
   const endpoint=new URL("https://api.geoapify.com/v1/routing");
   endpoint.search=new URLSearchParams({waypoints:[point(x.lat,x.lon),point(x.pickup_lat,x.pickup_lon),point(x.drop_lat,x.drop_lon)].join("|"),mode:"motorcycle",units:"metric",format:"json",intermediate_waypoint_mode:"stopover",apiKey:key}).toString();
   const response=await fetch(endpoint,{method:"GET",redirect:"error",signal:AbortSignal.timeout(7000)});
   if(!response.ok){failed++;if(response.status===429){limited=true;break;}continue;}
   const route=(await response.json())?.results?.[0], legs=route?.legs;
   if(String(route?.distance_units).toLowerCase()!=="meters"||legs?.length!==2||!legs.every((s:{distance:number,time:number})=>Number.isFinite(s.distance)&&s.distance>=0&&Number.isFinite(s.time)&&s.time>=0)){failed++;continue;}
   const {error:e}=await db.rpc("dormeds_dispatch_route_quote",{p_rider:user.id,p_order:x.order_id,p_generation:x.generation,p_seen:x.seen,p_pickup:legs[0].distance/1000,p_drop:legs[1].distance/1000,p_eta:Math.ceil((legs[0].time+legs[1].time)/60)});
   if(e)failed++;else quoted++;
  }catch{failed++;}
 }
 return reply({quoted,failed,limited});
});
