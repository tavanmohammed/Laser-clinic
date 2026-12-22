import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import worker from "../worker.mjs";
function makeEnv(){
 const db=new DatabaseSync(":memory:");
 for(const name of ["0001_schema.sql","0002_catalog.sql"])db.exec(fs.readFileSync(new URL("../migrations/"+name,import.meta.url),"utf8"));
 const adapter={prepare(sql){const s=db.prepare(sql);const prepared=(args)=>({all:async()=>({results:s.all(...args)}),first:async()=>s.get(...args),run:async()=>{const result=s.run(...args);return {meta:{changes:result.changes}};}});return {...prepared([]),bind:(...args)=>prepared(args)};},batch:async statements=>{db.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
 return {env:{DB:adapter,ADMIN_PASSWORD:"Testing-Only-Password",JWT_SECRET:"test-secret-32-characters-long-do-not-use",EMAIL_MODE:"disabled"},db};
}
function client(env){let jwt;return async(path,method="GET",body,auth=true)=>{
 const response=await worker.fetch(new Request("https://staging.invalid"+path,{method,headers:{"Content-Type":"application/json",...(jwt&&auth?{Authorization:"Bearer "+jwt}:{})},...(body?{body:JSON.stringify(body)}:{})}),env,{waitUntil:p=>p.catch(()=>{})});
 const data=await response.json();if(path==="/api/auth/login"&&response.ok)jwt=data.token;return {status:response.status,data};
};}
test("full booking flow, auth, shared equipment, pricing snapshots and restore",async()=>{
 const {env,db}=makeEnv(),call=client(env);
 assert.equal((await call("/api/admin/bookings")).status,401);
 assert.equal((await call("/api/bookings")).status,401);
 assert.equal((await call("/api/catalog")).data.services.length,41);
 assert.equal((await call("/api/auth/login","POST",{password:"Testing-Only-Password"})).status,200);
 const t=(await call("/api/admin/technicians","POST",{name:"Test Technician",hours:null})).data;
 const date="2027-01-04",url=(serviceId,technicianId)=>"/api/bookings/availability?date="+date+"&serviceId="+serviceId+"&technicianId="+technicianId;
 assert((await call(url("40","alla"))).data.availableSlots.includes("10:00 AM"));
 const input={customerName:"Synthetic",phone:"555-0100",date,time:"10:00 AM",serviceId:"40",technicianId:"alla",price:1};
 const a=await call("/api/bookings","POST",input,false);assert.equal(a.status,201);assert.equal(a.data.booking.price,150);
 assert(!(await call(url("40",t._id))).data.availableSlots.includes("10:30 AM"));
 assert((await call(url("16",t._id))).data.availableSlots.includes("10:30 AM"));
 assert.equal((await call("/api/bookings","POST",{...input,technicianId:t._id,time:"10:30 AM"},false)).status,409);
 const facial=await call("/api/bookings","POST",{...input,technicianId:t._id,serviceId:"16",time:"10:30 AM"},false);assert.equal(facial.status,201);
 assert.equal((await call("/api/admin/services/40","PUT",{price:175})).status,200);
 assert.equal((await call("/api/admin/bookings")).data.find(b=>b._id===a.data.booking._id).price,150);
 assert.equal((await call("/api/admin/services/40","DELETE")).status,200);
 assert(!(await call("/api/catalog")).data.services.some(s=>s._id==="40"));
 assert.equal((await call("/api/admin/services/40","PUT",{active:true})).status,200);
 assert.equal((await call("/api/admin/bookings/"+a.data.booking._id,"PUT",{status:"cancelled"})).status,200);
 assert((await call(url("40","alla"))).data.availableSlots.includes("10:00 AM"));
 assert.equal((await call("/api/admin/bookings")).data.length,2);
 db.close();
});
test("database rejects overlapping inserts without relying on availability preflight",()=>{
 const {db}=makeEnv(),s=db.prepare("INSERT INTO bookings(id,date,start_min,end_min,technician_id,laser,status,payload) VALUES(?,?,?,?,?,?,?,?)");
 s.run("a","2027-01-04",600,660,"alla",1,"confirmed","{}");
 assert.throws(()=>s.run("b","2027-01-04",630,690,"two",1,"confirmed","{}"),/appointment_overlap/);
 s.run("c","2027-01-04",630,690,"two",0,"confirmed","{}");
 assert.throws(()=>s.run("d","2027-01-04",640,680,"two",0,"confirmed","{}"),/appointment_overlap/);
 db.close();
});
test("legacy overlaps remain readable but new appointments are blocked",async()=>{
 const {db,env}=makeEnv(),call=client(env);
 const insert=db.prepare("INSERT INTO bookings(id,date,start_min,end_min,technician_id,laser,status,imported,payload) VALUES(?,?,?,?,?,?,?,1,?)");
 for(const [id,time,start] of [["legacyA","10:00 AM",600],["legacyB","10:15 AM",615]]){
 const booking={_id:id,date:"2027-01-04",time,serviceId:"40",serviceName:"Full Body",customerName:"Synthetic",technicianId:"alla",technicianName:"Alla",durationMinutes:60,requiresLaser:true,status:"confirmed",price:150};
 insert.run(id,booking.date,start,start+60,"alla",1,"confirmed",JSON.stringify(booking));
 }
 await call("/api/auth/login","POST",{password:"Testing-Only-Password"});
 assert.equal((await call("/api/admin/bookings")).data.length,2);
 assert(!(await call("/api/bookings/availability?date=2027-01-04&serviceId=40&technicianId=alla")).data.availableSlots.includes("10:00 AM"));
 assert.equal((await call("/api/admin/bookings/legacyA","PUT",{notes:"synthetic review"})).status,200);
 db.close();
});
test("clinic closure and individual schedule constraints block full duration",async()=>{
 const {db,env}=makeEnv(),call=client(env);
 await call("/api/auth/login","POST",{password:"Testing-Only-Password"});
 const hours=Object.fromEntries(Array.from({length:7},(_,i)=>[i,{open:"",close:""}]));hours[1]={open:"11:00",close:"12:00"};
 const t=await call("/api/admin/technicians","POST",{name:"Short shift",hours,daysOff:["2027-01-11"]});
 assert.equal(t.status,201);
 const base="/api/bookings/availability?serviceId=40&technicianId="+t.data._id+"&date=";
 assert.deepEqual((await call(base+"2027-01-04")).data.availableSlots,["11:00 AM"]);
 assert.deepEqual((await call(base+"2027-01-11")).data.availableSlots,[]);
 assert.equal((await call("/api/admin/rules","POST",{date:"2027-01-04",kind:"closed"})).status,201);
 assert.deepEqual((await call(base+"2027-01-04")).data.availableSlots,[]);
 db.close();
});
