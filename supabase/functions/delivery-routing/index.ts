// External routing retired. No credentials read or network requests made.
Deno.serve((req) => {
 const headers={"Access-Control-Allow-Origin":"https://vishal01124.github.io","Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Content-Type":"application/json","Cache-Control":"no-store"};
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 return new Response(JSON.stringify({error:"Refresh the rider portal. GPS offers are calculated inside DORMEDS."}),{status:409,headers});
});
