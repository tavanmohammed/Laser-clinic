const test=require("node:test");
const assert=require("node:assert/strict");
const {available,keys,minutes,time,dateValid,interval,DEFAULT_HOURS}=require("../lib/scheduling");
const date="2027-01-04", bounds=[600,1200], alla={_id:"alla",active:true}, second={_id:"second",active:true};
const laser={_id:"40",durationMinutes:60,requiresLaser:true}, facial={_id:"16",durationMinutes:60,requiresLaser:false};
const booking={technicianId:"alla",time:"10:00 AM",durationMinutes:60,requiresLaser:true};
const slots=(provider,service,bookings=[],extra={})=>available({date,provider,service,bookings,bounds,...extra});
test("shared machine prevents overlap across technicians, allows adjacent booking",()=>{
 const result=slots(second,laser,[booking]);assert(!result.includes("10:45 AM"));assert(result.includes("11:00 AM"));
});
test("non-laser work can run in parallel on another technician",()=>{
 assert(slots(second,facial,[booking]).includes("10:00 AM"));
 assert(!slots(alla,facial,[booking]).includes("10:00 AM"));
});
test("new bookings reserve all occupied minutes and both resources",()=>{
 const a=keys(date,"alla",true,600,60),b=keys(date,"second",true,645,30);
 assert(a.includes(b.find(x=>x.includes(":laser:"))));assert(!keys(date,"second",false,645,30).some(x=>a.includes(x)));
});
test("historical bookings mapped to Alla with original treatment duration",()=>{
 const old={serviceId:"40",time:"10:00 AM"};
 assert(!slots(second,laser,[old],{serviceById:{"40":laser}}).includes("10:45 AM"));
 assert(!slots(alla,facial,[old],{serviceById:{"40":laser}}).includes("10:15 AM"));
});
test("cancelled appointments release resources",()=>assert(slots(second,laser,[{...booking,status:"cancelled"}]).includes("10:00 AM")));
test("hours, specific days off, full duration and blocked periods",()=>{
 const p={...second,hours:{...DEFAULT_HOURS,1:{open:"11:30",close:"13:00"}}};
 assert.deepEqual(slots(p,laser,[],{blocks:[{start:"11:45",end:"12:00"}]}),["12:00 PM"]);
 assert.deepEqual(slots({...p,daysOff:[date]},laser),[]);
});
test("qualifications and date/time parsing",()=>{
 assert.deepEqual(slots({...second,serviceIds:["16"]},laser),[]);
 assert.equal(minutes("12:00 AM"),0);assert.equal(time(780),"1:00 PM");
 assert(!dateValid("2027-02-30"));assert(!interval({open:"11:00",close:"10:00"}));
});
