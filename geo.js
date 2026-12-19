// Public geodata only. Never pass a session identifier, the contents of a form or contact details to a map provider.
const cache=new Map()
async function load(url,opts={},ms=6500){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms)
 try{
  const res=await fetch(url,{...opts,signal:controller.signal,credentials:'omit',referrerPolicy:'strict-origin'})
  if(!res.ok)throw Error('Источник временно недоступен')
  return await res.json()
 }finally{clearTimeout(timer)}
}
function remember(key,v){
 if(cache.size>=30)cache.delete(cache.keys().next().value)
 cache.set(key,v)
 return v
}
let last=0
export async function roadsFor(key){
 if(cache.has(key))return cache.get(key)
 try{
  return remember(key,await load('/api/route',{method:'POST',headers:{'Content-Type':'application/json'},body:key},7400))
 }catch{}
 const {points,mode}=JSON.parse(key)
 if(Date.now()-last<1100)throw Error('Повторите через секунду')
 last=Date.now()
 const profile=mode==='car'?'car':'foot'
 const coords=points.map(pair=>pair.map(n=>n.toFixed(6)).join(',')).join(';')
 const d=await load('https://routing.openstreetmap.de/routed-'+profile+'/route/v1/driving/'+coords+'?overview=full&geometries=geojson')
 const a=d.routes[0]
 if(a.geometry.type!=='LineString'||a.geometry.coordinates.length<2||a.legs.length!==points.length-1)throw Error()
 return remember(key,{geometry:a.geometry,km:a.distance/1000,minutes:Math.ceil(a.duration/60),seconds:a.legs.map(l=>l.duration)})
}
export async function additionalPlaces(city,known){
 const key='city:'+city
 if(cache.has(key))return cache.get(key)
 try{
  const items=await load('/api/places?city='+encodeURIComponent(city),{},6500)
  if(items.count)return remember(key,items)
 }catch{}
 if(!known){
  const search=await load('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=1&language=ru&format=json')
  const location=search.results?.[0]
  if(!location)throw Error('Уточните название города')
  known=[location.latitude,location.longitude]
 }
 const [lat,lon]=known
 const query=new URLSearchParams({action:'query',list:'geosearch',gscoord:lat+'|'+lon,gsradius:'5000',gslimit:'50',format:'json',origin:'*'})
 const results=await load('https://ru.wikipedia.org/w/api.php?'+query)
 const items=results.query.geosearch.filter(p=>Number.isSafeInteger(p.pageid)&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&typeof p.title==='string'&&p.title.length<=250&&!/[<>]/.test(p.title)).map(p=>({
  id:'wiki-'+p.pageid,name:p.title,city,lat:p.lat,lon:p.lon,price:null,rating:null,type:'fun',subtitle:'Место на карте',tag:'Досуг',emoji:'📍',
  access:'Не указано',features:'',source:'Википедия',website:'https://ru.wikipedia.org/?curid='+p.pageid
 }))
 return remember(key,{city,center:{lat,lon},count:items.length,items,source:'Википедия'})
}