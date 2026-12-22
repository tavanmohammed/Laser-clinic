const Booking=require("../models/Booking");
const HoursConfig=require("../models/HoursConfig");
const DayRule=require("../models/DayRule");
const {Service,Technician}=require("./catalog");
const {DEFAULT_ID,DEFAULT_HOURS,dateValid,interval,minutes,time,available,keys}=require("./scheduling");
const initial=require("./initialServices");
const initialById=Object.fromEntries(initial.map(s=>[s._id,s]));
const error=(status,message)=>Object.assign(new Error(message),{status});
let queue=Promise.resolve();
function serialized(fn){const job=queue.then(fn,fn);queue=job.catch(()=>{});return job;}
async function options({date,serviceId,technicianId=DEFAULT_ID,excludeId,serviceOverride}){
 if(!dateValid(date))throw error(400,"Valid date required");
 if((serviceId!==undefined&&typeof serviceId!=="string")||typeof technicianId!=="string"||!technicianId)throw error(400,"Invalid treatment or technician");
 const [service,providers,config,rules,bookings]=await Promise.all([
  serviceOverride|| (serviceId?Service.findOne({_id:serviceId,active:true}).lean():Promise.resolve({_id:"",durationMinutes:15,requiresLaser:true})),
  Technician.find({active:true,...(technicianId==="any"?{}:{_id:technicianId})}).sort({_id:1}).lean(),
  HoursConfig.findOne().lean(),DayRule.find({date}).lean(),
  Booking.find({date,status:{$ne:"cancelled"},...(excludeId?{_id:{$ne:excludeId}}:{})}).lean()
 ]);
 if(!service)throw error(400,"Treatment unavailable");
 const day=new Date(date+"T00:00:00Z").getUTCDay();
 const key=day===0?"sunday":day===6?"saturday":"weekday";
 const override=rules.find(x=>x.kind==="hours");
 const bounds=rules.some(x=>x.kind==="closed")?null:interval(override||config?.regular?.[key]||DEFAULT_HOURS[day]);
 const blocks=rules.filter(x=>x.kind==="blocks").flatMap(x=>x.blocks||[]);
 // Historical bookings use original (not edited) treatment durations.
 const availability=providers.map(provider=>({provider,slots:available({date,service,provider,bounds,blocks,bookings,serviceById:initialById})}));
 return {service,availability,availableSlots:[...new Set(availability.flatMap(x=>x.slots))].sort((a,b)=>minutes(a)-minutes(b))};
}
function select(result,t){const canonical=Number.isFinite(minutes(t))?time(minutes(t)):"";const match=result.availability.find(x=>x.slots.includes(canonical));if(!match)throw error(409,"Selected appointment is no longer available");return {provider:match.provider,time:canonical};}
function fields(result,picked,date){
 const {service}=result,{provider,time:t}=picked;
 return {serviceId:service._id,serviceName:service.name,category:service.category,price:service.price,technicianId:provider._id,technicianName:provider.name,durationMinutes:service.durationMinutes,requiresLaser:service.requiresLaser,date,time:t,endTime:time(minutes(t)+service.durationMinutes),resourceKeys:keys(date,provider._id,service.requiresLaser,minutes(t),service.durationMinutes)};
}
async function create(body,source){
 return serialized(async()=>{
  const {date,serviceId,technicianId,time:t}=body;
  const customerName=body.customerName||body.name;
  if(typeof customerName!=="string"||!customerName.trim()||typeof body.phone!=="string"||!body.phone.trim()||typeof serviceId!=="string")throw error(400,"Name, phone and treatment required");
  const result=await options({date,serviceId,technicianId});
  const picked=select(result,t);
  try{return await Booking.create({...fields(result,picked,date),customerName,phone:body.phone,email:typeof body.email==="string"?body.email:"",notes:typeof body.notes==="string"?body.notes:"",source,status:"confirmed"});}
  catch(e){if(e.code===11000)throw error(409,"Appointment just booked; select another time");throw e;}
 });
}
async function update(id,body){
 return serialized(async()=>{
  const old=await Booking.findById(id);if(!old)throw error(404,"Booking not found");
  if(body.status!==undefined&&!["pending","confirmed","completed","cancelled"].includes(body.status))throw error(400,"Invalid status");
  const patch={};for(const k of ["customerName","phone","email","notes","status"])if(typeof body[k]==="string")patch[k]=body[k];
  const reschedule=["date","time","technicianId","serviceId"].some(k=>body[k]!==undefined&&body[k]!==old[k]) || old.status==="cancelled"&&patch.status&&patch.status!=="cancelled";
  const status=patch.status||old.status;
  if(status==="cancelled"){old.set(patch);old.resourceKeys=undefined;return old.save();}
  if(reschedule){
   const date=body.date||old.date,serviceId=body.serviceId||old.serviceId;
   const serviceOverride=serviceId===old.serviceId?{_id:old.serviceId,name:old.serviceName,category:old.category,price:old.price,durationMinutes:old.durationMinutes||initialById[old.serviceId]?.durationMinutes||120,requiresLaser:old.requiresLaser??initialById[old.serviceId]?.requiresLaser??true}:undefined;
   const result=await options({date,serviceId,technicianId:body.technicianId||old.technicianId||DEFAULT_ID,excludeId:id,serviceOverride});
   Object.assign(patch,fields(result,select(result,body.time||old.time),date));
  }
  old.set(patch);
  try{return await old.save();}catch(e){if(e.code===11000)throw error(409,"Appointment conflicts with another booking");throw e;}
 });
}
module.exports={options,create,update,serialized,error};
