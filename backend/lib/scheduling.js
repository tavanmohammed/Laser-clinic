const DEFAULT_ID = "alla";
const DEFAULT_HOURS = Object.fromEntries(Array.from({length:7},(_,i)=>[i,i===0?{open:"",close:""}:{open:"10:00",close:"20:00"}]));
function minutes(value) {
  if(typeof value!=="string") return NaN;
  const m=value.match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if(!m) return NaN;
  let h=+m[1], n=+m[2];
  if(n>59 || (m[3] ? h<1||h>12 : h>23))return NaN;
  if(m[3]) h=h%12+(m[3].toUpperCase()==="PM"?12:0);
  return h*60+n;
}
function time(m) {return (Math.floor(m/60)%12||12)+":"+String(m%60).padStart(2,"0")+" "+(m>=720?"PM":"AM");}
function dateValid(s){if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;const d=new Date(s+"T00:00:00Z");return !isNaN(d)&&d.toISOString().slice(0,10)===s;}
function interval(h){if(!h?.open||!h?.close)return null;const a=minutes(h.open),b=minutes(h.close);return Number.isFinite(a)&&Number.isFinite(b)&&a<b?[a,b]:null;}
function overlaps(a,b,c,d){return a<d&&c<b;}
function eligible(p,s){return p.active&&(!p.serviceIds?.length||p.serviceIds.includes(s._id));}
function available({date, service, provider, bounds, blocks=[], bookings=[], serviceById={}}){
  if(!bounds||!eligible(provider,service)||provider.daysOff?.includes(date))return [];
  const day=new Date(date+"T00:00:00Z").getUTCDay();
  const personal=provider.hours?interval(provider.hours[day]):bounds;
  if(!personal)return [];
  const start=Math.max(bounds[0],personal[0]),end=Math.min(bounds[1],personal[1]);
  const result=[];
  for(let m=Math.ceil(start/15)*15;m+service.durationMinutes<=end;m+=15){
    const stop=m+service.durationMinutes;
    if(blocks.some(b=>overlaps(m,stop,minutes(b.start),minutes(b.end))))continue;
    if(bookings.some(b=>{
      if(b.status==="cancelled")return false;
      const old=serviceById[b.serviceId];
      const from=minutes(b.time);
      const duration=b.durationMinutes||old?.durationMinutes||120;
      const laser=b.requiresLaser??old?.requiresLaser??true;
      return ((b.technicianId||DEFAULT_ID)===provider._id || (laser&&service.requiresLaser)) && (!Number.isFinite(from)||overlaps(m,stop,from,from+duration));
    }))continue;
    result.push(time(m));
  }
  return result;
}
function keys(date, providerId, laser, start, duration){
  const out=[];for(let m=start;m<start+duration;m++){out.push(date+":tech:"+providerId+":"+m);if(laser)out.push(date+":laser:"+m);}return out;
}
module.exports={DEFAULT_ID,DEFAULT_HOURS,minutes,time,dateValid,interval,eligible,available,keys};
