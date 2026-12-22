import seed from "./initial-services.json" with {type:"json"};
import {DEFAULT_ID,DEFAULT_HOURS,minutes,time,dateValid,interval,available} from "./scheduling.mjs";
const original=Object.fromEntries(seed.map(s=>[s._id,s]));
const defaultHours={regular:{weekday:DEFAULT_HOURS[1],saturday:DEFAULT_HOURS[6],sunday:DEFAULT_HOURS[0]},nails:{weekday:DEFAULT_HOURS[1],saturday:DEFAULT_HOURS[6],sunday:DEFAULT_HOURS[0]}};
const fail=(status,message)=>Object.assign(new Error(message),{status});
const json=(body,status=200,headers={})=>Response.json(body,{status,headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...headers}});
const clean=(v,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
const encode=new TextEncoder();
const decode=new TextDecoder();
function b64(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
function unb64(s){const x=s.replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(x.padEnd(Math.ceil(x.length/4)*4,"=")),c=>c.charCodeAt(0));}
async function hmac(secret){if(typeof secret!=="string"||secret.length<32)throw fail(503,"Authentication not configured");return crypto.subtle.importKey("raw",encode.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);}
async function token(env){
 const key=await hmac(env.JWT_SECRET),now=Math.floor(Date.now()/1000),head=b64(encode.encode(JSON.stringify({alg:"HS256",typ:"JWT"}))),payload=b64(encode.encode(JSON.stringify({role:"admin",iat:now,exp:now+7*86400})));
 const content=head+"."+payload;return content+"."+b64(await crypto.subtle.sign("HMAC",key,encode.encode(content)));
}
async function admin(request,env){
 try{
 const auth=request.headers.get("Authorization")||"";if(!auth.startsWith("Bearer "))return false;
 const parts=auth.slice(7).split(".");if(parts.length!==3||parts.some(x=>x.length>2000))return false;
 const [h,p,sig]=parts,key=await hmac(env.JWT_SECRET);
 if(JSON.parse(decode.decode(unb64(h))).alg!=="HS256")return false;
 if(!await crypto.subtle.verify("HMAC",key,unb64(sig),encode.encode(h+"."+p)))return false;
 const payload=JSON.parse(decode.decode(unb64(p)));return payload.role==="admin"&&Number.isFinite(payload.exp)&&payload.exp>Date.now()/1000;
 }catch{return false;}
}
const statement=(db,sql,...args)=>db.prepare(sql).bind(...args);
async function rows(db,sql,...args){return (await statement(db,sql,...args).all()).results||[];}
async function payloads(db,sql,...args){return (await rows(db,sql,...args)).map(x=>JSON.parse(x.payload));}
async function one(db,sql,...args){const x=await statement(db,sql,...args).first();return x?JSON.parse(x.payload):null;}
async function write(db,sql,...args){return statement(db,sql,...args).run();}
async function body(request){
 if((request.headers.get("Content-Length")||0)>16384)throw fail(413,"Request too large");
 const text=await request.text();if(text.length>16384)throw fail(413,"Request too large");
 try{const b=JSON.parse(text);if(!b||typeof b!=="object"||Array.isArray(b))throw Error();return b;}catch{throw fail(400,"Invalid JSON");}
}
async function login(request,env){
 if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<12)throw fail(503,"Admin password not configured");
 // Key by pseudonymous IP + fixed time window; never persist raw IP addresses.
 const ip=request.headers.get("CF-Connecting-IP")||"local",window=Math.floor(Date.now()/900000),key=await hmac(env.JWT_SECRET);
 const bucket=b64(await crypto.subtle.sign("HMAC",key,encode.encode(ip+":"+window)));
 const attempt=await statement(env.DB,"INSERT INTO auth_attempts(bucket,count,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count",bucket,window+2).first();
 if(attempt.count>8)throw fail(429,"Too many login attempts. Try again in 15 minutes.");
 if(attempt.count===1)await write(env.DB,"DELETE FROM auth_attempts WHERE expires<?",window);
 const {password}=await body(request);
 const a=await crypto.subtle.digest("SHA-256",encode.encode(typeof password==="string"?password:"")),b=await crypto.subtle.digest("SHA-256",encode.encode(env.ADMIN_PASSWORD));
 let mismatch=0;const aa=new Uint8Array(a),bb=new Uint8Array(b);for(let i=0;i<aa.length;i++)mismatch|=aa[i]^bb[i];
 if(mismatch)throw fail(401,"Invalid password");
 await write(env.DB,"DELETE FROM auth_attempts WHERE bucket=?",bucket);
 return json({token:await token(env)});
}
function treatment(b){
 const name=clean(b.name),category=clean(b.category),durationMinutes=Number(b.durationMinutes),price=b.price===null||b.price===""?null:Number(b.price);
 if(!name||!category||!Number.isInteger(durationMinutes)||durationMinutes<5||durationMinutes>480||!(price===null||Number.isFinite(price)&&price>=0&&price<=100000))throw fail(400,"Invalid treatment name, category, price or duration");
 return {name,category,area:clean(b.area)||"Other",description:clean(b.description,1000),duration:clean(b.duration)||durationMinutes+" MIN",durationMinutes,price,imageKey:clean(b.imageKey)||"classicFacialImg",requiresLaser:category==="Hair Removal"||b.requiresLaser===true,active:b.active!==false};
}
function technician(b){
 const name=clean(b.name);if(!name)throw fail(400,"Name required");
 let hours=null;if(b.hours!==null&&b.hours!==undefined){hours={};for(let i=0;i<7;i++){const h=b.hours[i];if(!h||!(h.open===""&&h.close==="")&&!interval(h))throw fail(400,"Invalid weekly hours");hours[i]={open:h.open,close:h.close};}}
 const daysOff=b.daysOff||[],serviceIds=b.serviceIds||[];
 if(!Array.isArray(daysOff)||daysOff.length>366||!daysOff.every(dateValid)||!Array.isArray(serviceIds)||serviceIds.length>500||!serviceIds.every(s=>typeof s==="string"))throw fail(400,"Invalid days off or qualifications");
 return {name,hours,daysOff:[...new Set(daysOff)],serviceIds:[...new Set(serviceIds)],active:b.active!==false};
}
async function catalog(db,activeOnly){
 const filter=activeOnly?" WHERE active=1":"";
 const [services,technicians]=await Promise.all([payloads(db,"SELECT payload FROM services"+filter+" ORDER BY rowid"),payloads(db,"SELECT payload FROM technicians"+filter+" ORDER BY rowid")]);
 return {services,technicians:activeOnly?technicians.map(({_id,name,serviceIds})=>({_id,name,serviceIds})):technicians};
}
async function crud(db,table,id,method,b){
 const old=id?await one(db,"SELECT payload FROM "+table+" WHERE id=?",id):null;
 if(id&&!old)throw fail(404,"Not found");
 if(table==="technicians"&&id==="alla"&&(method==="DELETE"||b?.active===false))throw fail(400,"Alla is the default technician");
 const next=method==="DELETE"?{...old,active:false}:{_id:id||crypto.randomUUID(),...(table==="services"?treatment({...old,...b}):technician({...old,...b}))};
 if(old)await write(db,"UPDATE "+table+" SET active=?,payload=? WHERE id=?",+next.active,JSON.stringify(next),next._id);
 else await write(db,"INSERT INTO "+table+"(id,active,payload) VALUES(?,?,?)",next._id,+next.active,JSON.stringify(next));
 return json(next,old?200:201);
}
async function options(db,{date,serviceId,technicianId=DEFAULT_ID,excludeId,serviceOverride}){
 if(!dateValid(date)||typeof technicianId!=="string"||!technicianId||serviceId!==undefined&&typeof serviceId!=="string")throw fail(400,"Invalid date, treatment or technician");
 const [service,providers,config,rules,bookings]=await Promise.all([
 serviceOverride||(serviceId?one(db,"SELECT payload FROM services WHERE id=? AND active=1",serviceId):Promise.resolve({_id:"",durationMinutes:15,requiresLaser:true})),
 technicianId==="any"?payloads(db,"SELECT payload FROM technicians WHERE active=1 ORDER BY id"):payloads(db,"SELECT payload FROM technicians WHERE active=1 AND id=?",technicianId),
 one(db,"SELECT payload FROM settings WHERE id='hours'"),payloads(db,"SELECT payload FROM day_rules WHERE date=?",date),
 payloads(db,"SELECT payload FROM bookings WHERE date=? AND status<>'cancelled' AND id<>?",date,excludeId||"")
 ]);
 if(!service)throw fail(400,"Treatment unavailable");
 const day=new Date(date+"T00:00:00Z").getUTCDay(),key=day===0?"sunday":day===6?"saturday":"weekday";
 const bounds=rules.some(x=>x.kind==="closed")?null:interval(rules.find(x=>x.kind==="hours")||config?.regular?.[key]||DEFAULT_HOURS[day]);
 const blocks=rules.filter(x=>x.kind==="blocks").flatMap(x=>x.blocks||[]);
 const availability=providers.map(provider=>({provider,slots:available({date,service,provider,bounds,blocks,bookings,serviceById:original})}));
 return {service,availability,availableSlots:[...new Set(availability.flatMap(x=>x.slots))].sort((a,b)=>minutes(a)-minutes(b))};
}
function appointmentFields(result,t,date){
 const canonical=Number.isFinite(minutes(t))?time(minutes(t)):"",choice=result.availability.find(x=>x.slots.includes(canonical));
 if(!choice)throw fail(409,"Selected appointment is no longer available");
 const s=result.service,p=choice.provider;
 return {serviceId:s._id,serviceName:s.name,category:s.category,price:s.price,technicianId:p._id,technicianName:p.name,durationMinutes:s.durationMinutes,requiresLaser:s.requiresLaser,date,time:canonical,endTime:time(minutes(canonical)+s.durationMinutes)};
}
const statuses=["pending","confirmed","completed","cancelled"];
function values(b){
 const start=minutes(b.time);
 if(!Number.isFinite(start)||!dateValid(b.date)||!Number.isInteger(b.durationMinutes)||start+b.durationMinutes>1440||!statuses.includes(b.status))throw fail(400,"Invalid booking schedule");
 return [b.date,start,start+b.durationMinutes,b.technicianId,+b.requiresLaser,b.status,JSON.stringify(b)];
}
async function createBooking(db,b,source){
 const customerName=clean(b.customerName||b.name),phone=clean(b.phone,60);
 if(!customerName||!phone||typeof b.serviceId!=="string"||!b.serviceId)throw fail(400,"Name, phone and treatment required");
 const snapshot=appointmentFields(await options(db,{date:b.date,serviceId:b.serviceId,technicianId:b.technicianId}),b.time,b.date);
 const result={_id:crypto.randomUUID(),...snapshot,customerName,phone,email:clean(b.email,254),notes:clean(b.notes,2000),source,status:"confirmed",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
 await write(db,"INSERT INTO bookings(id,date,start_min,end_min,technician_id,laser,status,payload) VALUES(?,?,?,?,?,?,?,?)",result._id,...values(result));
 return result;
}
async function updateBooking(db,id,b){
 const old=await one(db,"SELECT payload FROM bookings WHERE id=?",id);if(!old)throw fail(404,"Booking not found");
 if(b.status!==undefined&&!statuses.includes(b.status))throw fail(400,"Invalid status");
 const next={...old};for(const k of ["customerName","phone","email","notes"])if(typeof b[k]==="string")next[k]=clean(b[k],k==="notes"?2000:254);
 if(b.status!==undefined)next.status=b.status;
 const reschedule=["date","time","serviceId","technicianId"].some(k=>b[k]!==undefined&&b[k]!==old[k]) || old.status==="cancelled"&&next.status!=="cancelled";
 if(next.status!=="cancelled"&&reschedule){
 const serviceId=b.serviceId||old.serviceId,date=b.date||old.date,serviceOverride=serviceId===old.serviceId?{_id:serviceId,name:old.serviceName,category:old.category,price:old.price,durationMinutes:old.durationMinutes||original[serviceId]?.durationMinutes||120,requiresLaser:old.requiresLaser??original[serviceId]?.requiresLaser??true}:undefined;
 Object.assign(next,appointmentFields(await options(db,{date,serviceId,technicianId:b.technicianId||old.technicianId||DEFAULT_ID,excludeId:id,serviceOverride}),b.time||old.time,date));
 next.updatedAt=new Date().toISOString();await write(db,"UPDATE bookings SET date=?,start_min=?,end_min=?,technician_id=?,laser=?,status=?,payload=?,imported=0 WHERE id=?",...values(next),id);
 }else{next.updatedAt=new Date().toISOString();await write(db,"UPDATE bookings SET status=?,payload=? WHERE id=?",next.status||"confirmed",JSON.stringify(next),id);}
 return next;
}
function normalized(b){return {...b,name:b.customerName||b.name||b.fullName||"",serviceCategory:b.serviceCategory||b.category||"",bookingType:b.bookingType||"regular",technicianId:b.technicianId||"alla",technicianName:b.technicianName||"Alla",status:b.status||"confirmed",price:b.price??null};}
function ruleInput(b){if(!dateValid(b.date)||!["closed","hours","blocks"].includes(b.kind))throw fail(400,"Invalid day rule");if(b.kind==="hours"&&!interval(b))throw fail(400,"Invalid opening hours");if(b.kind==="blocks"&&(!Array.isArray(b.blocks)||!b.blocks.every(x=>interval({open:x.start,close:x.end}))))throw fail(400,"Invalid time block");return {_id:crypto.randomUUID(),date:b.date,kind:b.kind,open:b.open||null,close:b.close||null,blocks:b.kind==="blocks"?b.blocks:[]};}
function validHours(b){if(!b.regular)throw fail(400,"Clinic hours required");for(const k of ["weekday","saturday","sunday"]){const h=b.regular[k];if(!h||!(h.open===""&&h.close==="")&&!interval(h))throw fail(400,"Invalid clinic hours");}return {regular:b.regular,nails:b.nails||defaultHours.nails};}
async function notify(env,booking,kind){
 if(env.EMAIL_MODE!=="resend")return;
 if(!env.RESEND_API_KEY||!env.EMAIL_FROM)throw Error("Email configuration missing");
 const detail="Treatment: "+booking.serviceName+"\nTechnician: "+(booking.technicianName||"Alla")+"\nDate: "+booking.date+" at "+booking.time;
 const recipients=[booking.email,kind==="confirmed"?env.EMAIL_ADMIN_TO:null].filter(x=>typeof x==="string"&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
 for(const to of [...new Set(recipients)]){
 const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":booking._id+"-"+kind+"-"+(to===booking.email?"customer":"admin")+"-"+booking.updatedAt},body:JSON.stringify({from:env.EMAIL_FROM,to:[to],subject:"AllaBeauty appointment "+kind,text:(to===env.EMAIL_ADMIN_TO&&to!==booking.email?"New appointment for "+booking.customerName+"\nPhone: "+booking.phone+"\n": "Your appointment is "+kind+".\n")+detail})});
 if(!response.ok)throw Error("Email delivery API rejected request");
 }
}
async function route(request,env,ctx){
 const url=new URL(request.url),path=url.pathname.replace(/\/$/,""),method=request.method,db=env.DB;
 if(!path.startsWith("/api/"))return env.ASSETS.fetch(request);
 const protectedPath=path.startsWith("/api/admin/")||path==="/api/bookings"&&method!=="POST"||path.startsWith("/api/bookings/")&&path!=="/api/bookings/availability";
 if(protectedPath&&!await admin(request,env))throw fail(401,"Unauthorized");
 if(path==="/api/health"&&method==="GET"){await db.prepare("SELECT 1").first();return json({ok:true});}
 if(path==="/api/auth/login"&&method==="POST")return login(request,env);
 if(path==="/api/admin/me"&&method==="GET")return json({ok:true,role:"admin"});
 if(path==="/api/catalog"&&method==="GET")return json(await catalog(db,true));
 if(path==="/api/admin/catalog"&&method==="GET")return json(await catalog(db,false));
 if((path==="/api/bookings/availability"||path==="/api/admin/availability")&&method==="GET"){
 const result=await options(db,{date:url.searchParams.get("date"),serviceId:url.searchParams.get("serviceId")||undefined,technicianId:url.searchParams.get("technicianId")||DEFAULT_ID});
 return json({availableSlots:result.availableSlots,slots:result.availableSlots,closed:!result.availableSlots.length});
 }
 if((path==="/api/bookings"||path==="/api/admin/bookings")&&method==="GET"){
 const from=url.searchParams.get("from");if(from&&!dateValid(from))throw fail(400,"Invalid from date");
 const result=await payloads(db,"SELECT payload FROM bookings WHERE date>=? ORDER BY date,start_min",from||"");
 return json(result.map(normalized));
 }
 if((path==="/api/bookings"||path==="/api/admin/bookings")&&method==="POST"){
 const booking=await createBooking(db,await body(request),path.startsWith("/api/admin")?"phone":"website");
 if(path==="/api/bookings")ctx.waitUntil(notify(env,booking,"confirmed").catch(()=>console.error("Booking email delivery failed")));
 return json(path==="/api/bookings"?{message:"Booking created",booking}:booking,201);
 }
 const bookingMatch=path.match(/^\/api\/(?:admin\/)?bookings\/([^/]+)$/);
 if(bookingMatch&&method==="PUT"){const booking=await updateBooking(db,bookingMatch[1],await body(request));if(!path.startsWith("/api/admin"))ctx.waitUntil(notify(env,booking,booking.status==="cancelled"?"cancelled":"updated").catch(()=>console.error("Booking email delivery failed")));return json(path.startsWith("/api/admin")?booking:{message:"Booking updated",booking});}
 if(bookingMatch&&method==="DELETE"){const r=await write(db,"DELETE FROM bookings WHERE id=?",bookingMatch[1]);if(!r.meta?.changes)throw fail(404,"Booking not found");return json({message:"Deleted successfully"});}
 const catalogMatch=path.match(/^\/api\/admin\/(services|technicians)(?:\/([^/]+))?$/);
 if(catalogMatch&&(method==="POST"&&!catalogMatch[2]||catalogMatch[2]&&["PUT","DELETE"].includes(method)))return crud(db,catalogMatch[1],catalogMatch[2],method,method==="DELETE"?{}:await body(request));
 if(path==="/api/admin/hours"){
 if(method==="GET")return json(await one(db,"SELECT payload FROM settings WHERE id='hours'")||defaultHours);
 if(method==="PUT"){const b=validHours(await body(request));await write(db,"INSERT INTO settings(id,payload) VALUES('hours',?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",JSON.stringify(b));return json(b);}
 }
 if(path==="/api/admin/rules"){
 if(method==="GET"){const from=url.searchParams.get("from")||"";if(from&&!dateValid(from))throw fail(400,"Invalid date");return json(await payloads(db,"SELECT payload FROM day_rules WHERE date>=? ORDER BY date",from));}
 if(method==="POST"){const b=ruleInput(await body(request));await db.batch([statement(db,"DELETE FROM day_rules WHERE date=? AND kind=?",b.date,b.kind),statement(db,"INSERT INTO day_rules(id,date,kind,payload) VALUES(?,?,?,?)",b._id,b.date,b.kind,JSON.stringify(b))]);return json(b,201);}
 }
 const ruleMatch=path.match(/^\/api\/admin\/rules\/([^/]+)$/);
 if(ruleMatch&&method==="DELETE"){await write(db,"DELETE FROM day_rules WHERE id=?",ruleMatch[1]);return json({message:"Deleted"});}
 throw fail(404,"Not found");
}
export default {async fetch(request,env,ctx){try{return await route(request,env,ctx);}catch(e){if(String(e.message).includes("appointment_overlap"))return json({message:"This appointment overlaps another technician or laser booking"},409);if(!e.status)console.error("Request failed");const message=e.status?e.message:"Request failed";return json({message,error:message},e.status||500);}}};
