const test=require("node:test");
const assert=require("node:assert/strict");
const express=require("express");
const routes=require("../routes/bookingRoutes");
const admin=require("../routes/adminRoutes");
test("public booking list, mutations, and catalog management are protected",async()=>{
 const app=express();app.use(express.json());app.use("/api/bookings",routes);app.use("/api/admin",admin);
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));
 const base="http://127.0.0.1:"+server.address().port;
 try{
  for(const [method,path] of [["GET","/api/bookings"],["PUT","/api/bookings/123"],["DELETE","/api/bookings/123"],["GET","/api/admin/catalog"],["POST","/api/admin/services"],["POST","/api/admin/technicians"]]){
   const resp=await fetch(base+path,{method});assert.equal(resp.status,401,method+" "+path);
  }
  const publicResp=await fetch(base+"/api/bookings/availability?date=bad");assert.equal(publicResp.status,400);
 }finally{await new Promise(r=>server.close(r));}
});
