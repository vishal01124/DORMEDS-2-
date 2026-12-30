// Deploy separately, only after approved migration. ORS_API_KEY is server-only.
import { createClient } from "npm:@supabase/supabase-js@2.89.0";
const origins = new Set(["https://vishal01124.github.io"]);
Deno.serve(async (req) => {
 const origin=req.headers.get("origin")||"";
 const headers={"Access-Control-Allow-Origin":origins.has(origin)?origin:"https://vishal01124.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Vary":"Origin","Cache-Control":"no-store"};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"), anon=Deno.env.get("SUPABASE_ANON_KEY"), key=Deno.env.get("ORS_API_KEY"), endpoint=Deno.env.get("ORS_DIRECTIONS_URL");
 if(!url||!service||!anon||!key||!endpoint||Deno.env.get("ORS_APPROVED_FOR_CUSTOMER_COORDINATES")!=="true")return reply({error:"Routing not configured"},503);
 const token=req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
 if(!token)return reply({error:"Sign in required"},401);
 const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await auth.auth.getUser(token);
 if(authError||!user)return reply({error:"Sign in required"},401);
 const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await db.rpc("dormeds_dispatch_route_inputs",{p_rider:user.id});
 if(error)return reply({error:"Rider unavailable"},403);
 let quoted=0,failed=0;
 for(const x of data||[]){
  try{
   // Only coordinates, never names, phone numbers, medicines or order IDs, go to the provider.
   const response=await fetch(endpoint,{method:"POST",headers:{Authorization:key,"Content-Type":"application/json"},body:JSON.stringify({coordinates:[[x.lon,x.lat],[x.pickup_lon,x.pickup_lat],[x.drop_lon,x.drop_lat]],instructions:false,geometry:false}),signal:AbortSignal.timeout(7000)});
   if(!response.ok){failed++;if(response.status===429)break;continue;}
   const segments=(await response.json())?.routes?.[0]?.segments;
   if(segments?.length!==2||!segments.every((s:{distance:number,duration:number})=>Number.isFinite(s.distance)&&s.distance>=0&&Number.isFinite(s.duration)&&s.duration>=0)){failed++;continue;}
   const {error:e}=await db.rpc("dormeds_dispatch_route_quote",{p_rider:user.id,p_order:x.order_id,p_generation:x.generation,p_seen:x.seen,p_pickup:segments[0].distance/1000,p_drop:segments[1].distance/1000,p_eta:Math.ceil((segments[0].duration+segments[1].duration)/60)});
   if(e)failed++;else quoted++;
  }catch{failed++;}
 }
 return reply({quoted,failed});
});
