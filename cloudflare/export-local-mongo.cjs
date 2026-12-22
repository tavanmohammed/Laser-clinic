// Run only on a LOCAL restored MongoDB database. Produces private SQL containing customer data.
// Usage: node cloudflare/export-local-mongo.cjs mongodb://127.0.0.1:27018/laser_restore_test C:\Users\you\laser-data.sql
const fs=require("node:fs");
const path=require("node:path");
const mongoose=require("../backend/node_modules/mongoose");
const original=Object.fromEntries(require("./initial-services.json").map(s=>[s._id,s]));
const {minutes,dateValid}=require("../backend/lib/scheduling");
const q=v=>"'"+String(v).replace(/'/g,"''")+"'";
const json=v=>q(JSON.stringify(v));
const id=v=>String(v);
const [uri,out]=process.argv.slice(2);
if(!uri||!/^mongodb:\/\/127\.0\.0\.1:\d+\/[a-zA-Z0-9_-]+$/.test(uri)||!out)throw Error("Only loopback MongoDB URI and explicit output path allowed");
const output=path.resolve(out),root=path.resolve(__dirname,"..");
if(output.toLowerCase().startsWith(root.toLowerCase()+path.sep))throw Error("Output must be OUTSIDE the Git repository");
if(fs.existsSync(output))throw Error("Output already exists; choose a new file");
const statements=[],counts={};
async function main(){
 await mongoose.connect(uri,{serverSelectionTimeoutMS:5000});
 const db=mongoose.connection.db;
 for(const [collection,table] of [["clinictreatments","services"],["clinictechnicians","technicians"]]){
 const rows=await db.collection(collection).find().toArray();counts[table]=rows.length;
 for(const row of rows){
 const payload={...row,_id:id(row._id),active:row.active!==false};
 statements.push("INSERT INTO "+table+"(id,active,payload) VALUES("+q(payload._id)+","+(+payload.active)+","+json(payload)+") ON CONFLICT(id) DO UPDATE SET active=excluded.active,payload=excluded.payload;");
 }
 }
 const hours=await db.collection("hoursconfigs").findOne();counts.hours=hours?1:0;
 if(hours)statements.push("INSERT INTO settings(id,payload) VALUES('hours',"+json(hours)+") ON CONFLICT(id) DO UPDATE SET payload=excluded.payload;");
 const rules=await db.collection("dayrules").find().toArray();counts.rules=rules.length;
 for(const rule of rules){if(!dateValid(rule.date)||!["closed","hours","blocks"].includes(rule.kind))throw Error("Invalid historical day rule; review before import");statements.push("INSERT INTO day_rules(id,date,kind,payload) VALUES("+[q(id(rule._id)),q(rule.date),q(rule.kind),json({...rule,_id:id(rule._id)})].join(",")+");");}
 const bookings=await db.collection("bookings").find().toArray();counts.bookings=bookings.length;
 let unknown=0;
 for(const booking of bookings){
 if(!dateValid(booking.date))throw Error("Invalid historical appointment date; review before import");
 const s=original[booking.serviceId],start=minutes(booking.time);
 const known=Number.isInteger(booking.durationMinutes)&&booking.durationMinutes>0?booking.durationMinutes:s?.durationMinutes||120;
 if(!s)unknown++;
 const startMin=Number.isFinite(start)?start:0,endMin=Number.isFinite(start)?Math.min(1440,start+known):1440;
 const payload={...booking,_id:id(booking._id),technicianId:booking.technicianId||"alla",technicianName:booking.technicianName||"Alla",durationMinutes:known,requiresLaser:booking.requiresLaser??s?.requiresLaser??true,status:booking.status||"confirmed"};
 delete payload.resourceKeys;
 if(!["pending","confirmed","completed","cancelled"].includes(payload.status))throw Error("Unknown historical status; review before import");
 statements.push("INSERT INTO bookings(id,date,start_min,end_min,technician_id,laser,status,imported,payload) VALUES("+[q(payload._id),q(payload.date),startMin,endMin,q(payload.technicianId),+payload.requiresLaser,q(payload.status),1,json(payload)].join(",")+");");
 }
 fs.writeFileSync(output,statements.join("\n")+"\n",{mode:0o600,flag:"wx"});
 console.log("Exported counts (no customer details):",counts,"Unknown historical service IDs:",unknown);
}
main().catch(e=>{console.error("Export failed:",e.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
