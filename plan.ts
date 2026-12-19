import type {Place} from './catalog'
export function distance(a: Place,b: Place){
 const rad=Math.PI/180
 const h=Math.sin((a.lat-b.lat)*rad/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin((a.lon-b.lon)*rad/2)**2
 return 12742*Math.asin(Math.min(1,Math.sqrt(h)))
}
export function estimate(items:Place[],mode:string){
 const km=items.slice(1).reduce((s,p,i)=>s+distance(items[i],p),0)
 const minutes=Math.ceil(km*60/(mode==='walk'?4.5:25))
 return {km,minutes}
}
export function conflict(arrival:string,checkin:string,minutes:number){
 const asMinutes=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5))
 return asMinutes(arrival)+minutes>asMinutes(checkin)
}
export function insertPoint(items:Place[],p:Place){
 const idx=items.findIndex(i=>i.type==='hotel'&&i.city===p.city)
 if(p.type==='transport'&&idx>=0)items.splice(idx,0,p)
 else items.push(p)
 return items
}
