import {useEffect,useState} from "react";
import {serviceImages} from "../data/servicesData";
const emptyService={name:"",category:"Hair Removal",area:"Other",description:"",durationMinutes:15,duration:"",price:"",requiresLaser:true,active:true,imageKey:"classicFacialImg"};
const defaultHours=()=>Object.fromEntries(Array.from({length:7},(_,i)=>[i,i===0?{open:"",close:""}:{open:"10:00",close:"20:00"}]));
const emptyTech=()=>({name:"",hours:defaultHours(),daysOff:[],serviceIds:[],active:true});
const days=["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];
const cls="border rounded-lg p-2 w-full";
function Field({label,children}){return <label className="block text-sm font-medium">{label}{children}</label>;}
export default function AdminCatalog({authFetch,onChange}){
 const [data,setData]=useState({services:[],technicians:[]});
 const [service,setService]=useState(null),[tech,setTech]=useState(null);
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const [dayOff,setDayOff]=useState("");
 const [filter,setFilter]=useState("");
 const [showInactive,setShowInactive]=useState(false);
 async function load(){try{setData(await authFetch("/api/admin/catalog"));}catch(e){setMessage(e.message);}}
 useEffect(()=>{load();},[]);
 async function save(type,row){
  setBusy(true);setMessage("");
  try{
   await authFetch("/api/admin/"+type+(row._id?"/"+row._id:""),{method:row._id?"PUT":"POST",body:JSON.stringify(row)});
   await load();onChange();if(type==="services")setService(null);else setTech(null);setMessage("Saved");
  }catch(e){setMessage(e.message);}finally{setBusy(false);}
 }
 async function remove(type,row){if(!window.confirm("Disable "+row.name+" for new bookings? Existing bookings stay unchanged."))return;setBusy(true);
 try{await authFetch("/api/admin/"+type+"/"+row._id,{method:"DELETE"});await load();onChange();setMessage("Removed from new bookings");}catch(e){setMessage(e.message);}finally{setBusy(false);}}
 const input=(k,v)=>setService(s=>({...s,[k]:v}));
 return <section className="bg-white rounded-xl shadow p-4 sm:p-5 space-y-8">
 <div className="flex flex-wrap gap-2 items-center"><h2 className="text-lg font-semibold">Technicians & treatments</h2>{message&&<span role="status" className="text-sm">{message}</span>}<label className="ml-auto flex gap-2 items-center text-sm"><input type="checkbox" checked={showInactive} onChange={e=>setShowInactive(e.target.checked)}/> Show removed items</label></div>
 <div className="space-y-3">
 <div className="flex justify-between items-center"><h3 className="font-semibold">Technicians</h3><button className="border rounded-lg px-3 py-2" onClick={()=>setTech(emptyTech())}>Add technician</button></div>
 <div className="grid gap-2 md:grid-cols-2">{data.technicians.filter(t=>showInactive||t.active).map(t=><div key={t._id} className="border rounded-lg p-3 flex flex-wrap gap-2 items-center"><div className="flex-1"><strong>{t.name}</strong><div className="text-xs">{t.active?"Active":"Inactive"} · {t.hours?"Individual hours":"Clinic hours"}</div></div><button className="border rounded px-2 py-1" onClick={()=>setTech({...t,hours:t.hours?structuredClone(t.hours):null})}>Edit</button>{t._id!=="alla"&&t.active&&<button disabled={busy} className="text-red-700" onClick={()=>remove("technicians",t)}>Remove</button>}{!t.active&&<button disabled={busy} className="text-green-700" onClick={()=>save("technicians",{...t,active:true})}>Restore</button>}</div>)}</div>
 {tech&&<form className="rounded-xl border p-4 space-y-3" onSubmit={e=>{e.preventDefault();save("technicians",tech);}}>
 <Field label="Name"><input required className={cls} value={tech.name} onChange={e=>setTech(t=>({...t,name:e.target.value}))}/></Field>
 {tech._id!=="alla"&&<label className="flex gap-2"><input type="checkbox" checked={tech.active} onChange={e=>setTech(t=>({...t,active:e.target.checked}))}/>Active</label>}
 <label className="flex gap-2"><input type="checkbox" checked={tech.hours===null} onChange={e=>setTech(t=>({...t,hours:e.target.checked?null:defaultHours()}))}/>Use clinic hours</label>
 {tech.hours&&days.map((day,i)=><div key={day} className="grid grid-cols-[1fr_1fr_1fr] gap-2 items-center"><span className="text-sm">{day}</span>{["open","close"].map(k=><input key={k} aria-label={day+" "+k} type="time" className={cls} value={tech.hours[i]?.[k]||""} onChange={e=>setTech(t=>({...t,hours:{...t.hours,[i]:{...t.hours[i],[k]:e.target.value}}}))}/>)}</div>)}
 <p className="text-xs text-gray-600">Clear both times for a day off. Clinic closures and blocks apply to everyone.</p>
 <Field label="Specific days off"><div className="flex gap-2"><input type="date" className={cls} value={dayOff} onChange={e=>setDayOff(e.target.value)}/><button type="button" className="border px-3 rounded" onClick={()=>{if(dayOff)setTech(t=>({...t,daysOff:[...new Set([...t.daysOff,dayOff])]}));setDayOff("");}}>Add</button></div></Field>
 <div className="flex flex-wrap gap-2">{tech.daysOff.map(d=><button type="button" className="border px-2 rounded" key={d} onClick={()=>setTech(t=>({...t,daysOff:t.daysOff.filter(x=>x!==d)}))}>{d} ×</button>)}</div>
 <details><summary className="cursor-pointer">Qualified treatments ({tech.serviceIds.length||"all"})</summary><p className="text-xs">No selection means all treatments. Select specific treatments to restrict this technician.</p><div className="max-h-48 overflow-auto">{data.services.filter(s=>s.active).map(s=><label key={s._id} className="block text-sm"><input type="checkbox" checked={tech.serviceIds.includes(s._id)} onChange={e=>setTech(t=>({...t,serviceIds:e.target.checked?[...t.serviceIds,s._id]:t.serviceIds.filter(x=>x!==s._id)}))}/> {s.category} — {s.name}</label>)}</div></details>
 <div className="flex gap-2"><button disabled={busy} className="bg-black text-white rounded px-4 py-2">Save technician</button><button type="button" onClick={()=>setTech(null)}>Cancel</button></div></form>}
 </div>
 <div className="space-y-3"><div className="flex justify-between items-center"><h3 className="font-semibold">Treatments & prices</h3><button className="border rounded-lg px-3 py-2" onClick={()=>setService({...emptyService})}>Add treatment</button></div>
 <input className={cls} placeholder="Search treatments" value={filter} onChange={e=>setFilter(e.target.value)}/>
 <div className="max-h-96 overflow-auto divide-y">{data.services.filter(s=>(showInactive||s.active)&&(s.category+" "+s.name).toLowerCase().includes(filter.toLowerCase())).map(s=><div key={s._id} className="py-3 flex gap-3 items-center"><div className="flex-1"><strong>{s.name}</strong><div className="text-xs text-gray-600">{s.category} · {s.durationMinutes} min · {s.price===null?"Custom":"$"+s.price} · {s.requiresLaser?"Shared laser":"No laser"} · {s.active?"Active":"Inactive"}</div></div><button className="border rounded px-2 py-1" onClick={()=>setService({...s})}>Edit</button>{s.active&&<button disabled={busy} className="text-red-700" onClick={()=>remove("services",s)}>Remove</button>}{!s.active&&<button disabled={busy} className="text-green-700" onClick={()=>save("services",{...s,active:true})}>Restore</button>}</div>)}</div>
 {service&&<form className="border rounded-xl p-4 grid md:grid-cols-2 gap-3" onSubmit={e=>{e.preventDefault();save("services",{...service,duration:service.duration||service.durationMinutes+" MIN"});}}>
 {["name","category","area","description"].map(k=><Field key={k} label={k[0].toUpperCase()+k.slice(1)}><input required={k==="name"||k==="category"} className={cls} value={service[k]||""} onChange={e=>input(k,e.target.value)}/></Field>)}
 <Field label="Duration (minutes)"><input required type="number" min="5" max="480" className={cls} value={service.durationMinutes} onChange={e=>setService(s=>({...s,durationMinutes:e.target.value,duration:e.target.value+" MIN"}))}/></Field>
 <Field label="Price CAD (blank = custom)"><input type="number" min="0" step="0.01" className={cls} value={service.price??""} onChange={e=>input("price",e.target.value)}/></Field>
 <Field label="Treatment image"><select className={cls} value={service.imageKey} onChange={e=>input("imageKey",e.target.value)}>{Object.keys(serviceImages).map(key=><option key={key}>{key}</option>)}</select></Field>
 <div className="space-y-2"><label className="flex gap-2"><input type="checkbox" checked={service.category==="Hair Removal"||service.requiresLaser} disabled={service.category==="Hair Removal"} onChange={e=>input("requiresLaser",e.target.checked)}/>Requires shared laser machine</label><label className="flex gap-2"><input type="checkbox" checked={service.active} onChange={e=>input("active",e.target.checked)}/>Active</label></div>
 <div className="flex gap-2"><button disabled={busy} className="bg-black text-white rounded px-4 py-2">Save treatment</button><button type="button" onClick={()=>setService(null)}>Cancel</button></div>
 </form>}
 </div></section>;
}
