import {useEffect,useState} from "react";
import {serviceImages} from "../data/servicesData";
export const API=(import.meta.env.VITE_API_URL||"https://laser-clinic-5.onrender.com").replace(/\/$/,"");
export function useCatalog(revision=0){
 const [data,setData]=useState({services:[],technicians:[]});
 const [error,setError]=useState("");
 const [loading,setLoading]=useState(true);
 useEffect(()=>{const controller=new AbortController();
 fetch(API+"/api/catalog",{signal:controller.signal,cache:"no-store"}).then(r=>{if(!r.ok)throw Error("Could not load treatments");return r.json();}).then(d=>setData({...d,services:d.services.map(s=>({...s,image:serviceImages[s.imageKey]||serviceImages.classicFacialImg}))})).catch(e=>{if(e.name!=="AbortError")setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
 return ()=>controller.abort();},[revision]);
 return {...data,error,loading};
}
