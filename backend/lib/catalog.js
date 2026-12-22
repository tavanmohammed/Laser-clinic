const mongoose=require("mongoose");
const initial=require("./initialServices");
const {DEFAULT_ID,DEFAULT_HOURS,dateValid,interval}=require("./scheduling");
const Service=mongoose.model("ClinicTreatment",new mongoose.Schema({
 _id:String,name:String,category:String,area:String,description:String,imageKey:String,
 price:{type:Number,default:null},duration:String,durationMinutes:Number,requiresLaser:Boolean,active:Boolean
}));
const Technician=mongoose.model("ClinicTechnician",new mongoose.Schema({
 _id:String,name:String,active:Boolean,hours:mongoose.Schema.Types.Mixed,daysOff:[String],serviceIds:[String]
}));
async function initCatalog(){
 await Promise.all([Service.init(),Technician.init()]);
 await Service.bulkWrite(initial.map(s=>({updateOne:{filter:{_id:s._id},update:{$setOnInsert:s},upsert:true}})));
 await Technician.updateOne({_id:DEFAULT_ID},{$setOnInsert:{name:"Alla",active:true,hours:null,daysOff:[],serviceIds:[]}},{upsert:true});
}
const fail=(msg)=>Object.assign(new Error(msg),{status:400});
const clean=(v,max=200)=>typeof v==="string"?v.trim().slice(0,max):"";
function serviceInput(body){
 const name=clean(body.name),category=clean(body.category),area=clean(body.area)||"Other",
 durationMinutes=Number(body.durationMinutes),price=body.price===null||body.price===""?null:Number(body.price);
 if(!name||!category||!Number.isInteger(durationMinutes)||durationMinutes<5||durationMinutes>480||!(price===null||Number.isFinite(price)&&price>=0&&price<=100000))throw fail("Invalid name, category, duration or price");
 return {name,category,area,description:clean(body.description,1000),imageKey:clean(body.imageKey)||"classicFacialImg",price,duration:clean(body.duration)||durationMinutes+" MIN",durationMinutes,requiresLaser:category==="Hair Removal"||body.requiresLaser===true,active:body.active!==false};
}
function techInput(body){
 const name=clean(body.name);if(!name)throw fail("Name is required");
 let hours=null;
 if(body.hours!==null&&body.hours!==undefined){
  hours={};for(let i=0;i<7;i++){const h=body.hours[i]; if(!h||!(h.open===""&&h.close==="")&&!interval(h))throw fail("Invalid hours for day "+i);hours[i]={open:h.open,close:h.close};}
 }
 const daysOff=body.daysOff||[],serviceIds=body.serviceIds||[];
 if(!Array.isArray(daysOff)||!daysOff.every(dateValid)||!Array.isArray(serviceIds)||!serviceIds.every(x=>typeof x==="string"))throw fail("Invalid days off or services");
 return {name,active:body.active!==false,hours,daysOff:[...new Set(daysOff)],serviceIds:[...new Set(serviceIds)]};
}
async function publicCatalog(){const [services,technicians]=await Promise.all([Service.find({active:true}).lean(),Technician.find({active:true}).lean()]);return {services,technicians:technicians.map(({_id,name,serviceIds})=>({_id,name,serviceIds}))};}
module.exports={Service,Technician,initCatalog,serviceInput,techInput,publicCatalog,DEFAULT_HOURS};
