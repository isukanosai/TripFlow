import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type {Place} from './catalog'
type Point=[number,number]
const point=(p:Place):Point=>[p.lat,p.lon]
const colors={hotel:'#4765da',transport:'#097e6b',fun:'#bd5b12'}
export function useStreetMap(center:Point,open:(id:string)=>void){
  const el=document.getElementById('mapCanvas')!
  const m=L.map(el,{zoomControl:false,zoomAnimation:false,fadeAnimation:false,attributionControl:true,maxZoom:19,minZoom:2}).setView(center,12)
  L.control.zoom({position:'topright'}).addTo(m)
  const credit=document.getElementById('mapCredit')!
  credit.textContent='OpenStreetMap'
  const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
    maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  }).addTo(m)
  tiles.on('tileerror',()=>{credit.textContent='Улицы временно недоступны'})
  tiles.on('tileload',()=>{credit.textContent='OpenStreetMap'})
  const watch=new ResizeObserver(()=>m.invalidateSize())
  watch.observe(el)
  const markers=L.layerGroup().addTo(m)
  let path:Point[]|undefined
  let current:Place[]=[],chosen:Place[]=[]
  function paint(){
    markers.clearLayers()
    const seq=chosen.map(p=>p.id)
    if(seq.length>1)L.polyline(path||chosen.map(point),{color:'#354fe4',weight:4,dashArray:path?undefined:'8 7'}).addTo(markers)
    const groups=new Map<string,Place[]>()
    for(const p of current){
      const xy=m.project(point(p))
      const code=seq.includes(p.id)||m.getZoom()>=18?p.id:Math.floor(xy.x/45)+':'+Math.floor(xy.y/45)
      if(!groups.has(code))groups.set(code,[])
      groups.get(code)!.push(p)
    }
    const repeats=new Map<string,number>()
    for(const items of groups.values()){
      const p=items[0],index=seq.indexOf(p.id),cluster=items.length>1
      const color=cluster?'#273552':colors[p.type]
      const key=point(p).join(',')
      const n=repeats.get(key)||0
      repeats.set(key,n+1)
      const title=cluster?'Мест рядом: '+items.length:p.name
      const icon=L.divIcon({className:'tf-pin',iconSize:[30,30],iconAnchor:[15-n*30,15],
        html:'<span style="background:'+color+'">'+(cluster?items.length:index>=0?index+1:'●')+'</span>'})
      const pin=L.marker(point(p),{icon,title,alt:title,zIndexOffset:index>=0?1000:0}).addTo(markers)
      const label=document.createElement('span');label.textContent=title
      pin.bindTooltip(label)
      pin.on('click',()=>cluster?m.setView(point(p),Math.min(19,m.getZoom()+2)):open(p.id))
    }
  }
  m.on('zoomend',paint)
  return {
    provider:'street',destroy:()=>{watch.disconnect();m.remove()},
    setCenter:(p:Point,zoom:number)=>{m.setView(p,zoom,{animate:false})},
    fit:(ps:Place[])=>{if(ps.length)m.fitBounds(path||ps.map(point),{padding:[40,40],maxZoom:15,animate:false})},
    update:(all:Place[],route:Place[],line?:Point[])=>{path=line;current=all;chosen=route;paint()}
  }
}
