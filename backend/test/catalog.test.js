const test=require("node:test");
const assert=require("node:assert/strict");
const seed=require("../lib/initialServices");
const {serviceInput,techInput}=require("../lib/catalog");
test("all 41 existing treatment IDs are unique and have duration and prices",()=>{
 assert.equal(seed.length,41);assert.equal(new Set(seed.map(x=>x._id)).size,41);
 assert(seed.every(x=>x.durationMinutes>=5&&x.price!==undefined));
 assert.equal(seed.find(x=>x._id==="41").durationMinutes,60);
 assert.equal(seed.find(x=>x._id==="14"),undefined);
 assert.equal(seed.find(x=>x._id==="21").price,null);
});
test("laser hair removal always reserves laser; price validation",()=>{
 const s=serviceInput({name:"Test",category:"Hair Removal",price:"20",durationMinutes:"20",requiresLaser:false});
 assert.equal(s.price,20);assert.equal(s.requiresLaser,true);
 assert.throws(()=>serviceInput({...s,price:-2}));
 assert.throws(()=>serviceInput({...s,durationMinutes:0}));
});
test("technician validations, including individual hours and days off",()=>{
 assert.throws(()=>techInput({name:"X",daysOff:["2027-02-30"]}));
 assert.throws(()=>techInput({name:"X",hours:{}}));
 assert.deepEqual(techInput({name:" X ",daysOff:["2027-01-04","2027-01-04"]}).daysOff,["2027-01-04"]);
});
