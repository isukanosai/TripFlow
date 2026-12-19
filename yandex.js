import {coords,lonlat} from './maps'
const colors={hotel:'#4668f5',transport:'#097e6b',fun:'#d56923'}
const clean=t=>String(t).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')

export function loadYandex(key){
  return new Promise((resolve,reject)=>{
    if(!key){reject(new Error('key'));return}
    const timer=setTimeout(()=>reject(new Error('timeout')),13000)
    function failed(){clearTimeout(timer);reject(new Error('maps'))}
    const script=document.createElement('script')
    script.src='https://api-maps.yandex.ru/2.1/?lang=ru_RU&apikey='+encodeURIComponent(key)
    script.async=true
    script.onerror=failed
    script.onload=()=>{
      if(!window.ymaps?.ready)return failed()
      window.ymaps.ready(()=>{clearTimeout(timer);resolve(window.ymaps)},failed)
    }
    document.head.append(script)
  })
}

export function yandexMap(ym,center,open){
  const el=document.getElementById('mapCanvas')
  const m=new ym.Map(el,{center,zoom:12,controls:[]},{suppressMapOpenBlock:false})
  const zoom=new ym.control.ZoomControl({options:{size:'small',position:{right:12,top:58}}})
  m.controls.add(zoom)
  const watch=new ResizeObserver(()=>{if(el.clientWidth&&el.clientHeight)m.container.fitToViewport()})
  watch.observe(el)
  let line,stops=[]
  // Draw labels at screen offsets. The actual geographic anchors never move.
  const layout=ym.templateLayoutFactory.createClass(
    '<div class="tf-anchor"><span class="tf-stem" style="width:{{properties.length}}px;transform:rotate({{properties.angle}}deg)"></span><b style="left:{{properties.x}}px;top:{{properties.y}}px">{{properties.iconContent}}</b></div>')
  function spread(){
    const projection=m.options.get('projection')
    const occupied=[]
    const positions=stops.map(p=>projection.toGlobalPixels(p.geometry.getCoordinates(),m.getZoom()))
    for(const [index,pin] of stops.entries()){
      const xy=positions[index]
      const near=positions.findIndex(([a,b],i)=>i!==index&&Math.hypot(a-xy[0],b-xy[1])<35)
      let x=near<0?0:near<index?24:-24,y=-19
      for(let i=0;i<80;i++){
        if(!occupied.some(([a,b])=>Math.hypot(xy[0]+x-a,xy[1]+y-b)<33)&&!positions.some(([a,b])=>Math.hypot(xy[0]+x-a,xy[1]+y-b)<17))break
        const ring=1+Math.floor(i/8),angle=[0,180,90,270,45,135,315,225][i%8]*Math.PI/180
        x=Math.round(Math.cos(angle)*ring*38)
        y=Math.round(Math.sin(angle)*ring*38)-12
      }
      occupied.push([xy[0]+x,xy[1]+y])
      pin.properties.set({x,y,length:Math.round(Math.hypot(x,y)),angle:Math.atan2(y,x)*180/Math.PI})
      pin.options.set('iconShape',{type:'Circle',coordinates:[x,y],radius:16})
    }
  }
  m.events.add('boundschange',e=>{if(e.get('newZoom')!==e.get('oldZoom'))spread()})
  const setCenter=(c,z)=>m.setCenter(c,z,{duration:0})
  function fit(points){
    if(!points.length)return
    if(points.length===1)return setCenter(coords(points[0]),15)
    const bounds=ym.util.bounds.fromPoints(line||points.map(coords))
    const margin=el.clientHeight<280?[42,38,38,38]:[60,46,54,46]
    m.setBounds(bounds,{zoomMargin:margin,preciseZoom:false,duration:0}).then(()=>{
      if(m.getZoom()>16)m.setZoom(16)
    })
  }
  function update(items,route,shape){
    line=shape
    m.geoObjects.removeAll()
    const seq=new Map(route.map((p,i)=>[p.id,i+1]))
    const groups=new ym.Clusterer({preset:'islands#invertedBlueClusterIcons',
      gridSize:56,groupByCoordinates:false,clusterDisableClickZoom:false,clusterOpenBalloonOnClick:true})
    const plain=[];stops=[]
    for(const p of items){
      const step=seq.get(p.id)
      const marker=new ym.Placemark(coords(p),{
        iconContent:step?String(step):'',
        hintContent:clean(p.name),clusterCaption:clean(p.name),
        balloonContentBody:clean(p.name)
      },{
        ...(step?{iconLayout:layout,iconOffset:[0,0]}:{preset:'islands#blueCircleDotIcon'}),
        iconColor:step?'#253dc5':colors[p.type],
        zIndex:step?900+step:100,
        openBalloonOnClick:false
      })
      marker.events.add('click',()=>open(p.id))
      if(step)stops.push(marker)
      else plain.push(marker)
    }
    if(route.length>1){
      m.geoObjects.add(new ym.Polyline(shape||route.map(coords),{},{
        strokeColor:'#3858ed',strokeWidth:5,strokeOpacity:.94,strokeStyle:shape?'solid':'shortdash',zIndex:5
      }))
    }
    groups.add(plain)
    m.geoObjects.add(groups)
    spread()
    for(const marker of stops)m.geoObjects.add(marker)
  }
  return {provider:'yandex',setCenter,fit,update,destroy(){watch.disconnect();m.destroy()}}
}

// The embedded Yandex map keeps working when the JavaScript API is unavailable.
export function widget(center,failed){
  const el=document.getElementById('mapCanvas')
  const frame=document.createElement('iframe')
  frame.title='Яндекс Карты'
  frame.className='ya-frame'
  frame.allowFullscreen=true
  let city=center,zoom=12,selected=[],road=false,mode='walk',timer
  const clear=()=>clearTimeout(timer)
  frame.onload=clear
  frame.onerror=()=>{clear();failed()}
  function paint(){
    const args=new URLSearchParams({ll:[city[1],city[0]].join(','),z:String(zoom),lang:'ru_RU'})
    if(selected.length){
      const ps=selected.slice(0,25)
      if(road && ps.length>1){
        args.set('rtext',ps.map(p=>coords(p).join(',')).join('~'))
        args.set('rtt',mode==='car'?'auto':'pd')
      }else args.set('pt',ps.map((p,i)=>lonlat(p)+',pm2blm'+(i+1)).join('~'))
    }
    const url='https://yandex.ru/map-widget/v1/?'+args
    if(frame.src!==url){
      clear()
      timer=setTimeout(()=>failed(),20000)
      frame.src=url
    }
    if(!frame.isConnected)el.replaceChildren(frame)
  }
  function fit(items){
    if(!items.length)return
    const lats=items.map(p=>p.lat),lons=items.map(p=>p.lon)
    const dy=Math.max(...lats)-Math.min(...lats),dx=Math.max(...lons)-Math.min(...lons)
    city=[Math.min(...lats)+dy/2,Math.min(...lons)+dx/2]
    const fraction=Math.max(dx/(el.clientWidth||480),dy/(el.clientHeight||260)/Math.max(.15,Math.cos(city[0]*Math.PI/180)))
    zoom=Math.max(2,Math.min(15,Math.floor(Math.log2(1/Math.max(.00001,fraction)))))
    paint()
  }
  return {provider:'widget',
    setCenter(c,z){city=c;zoom=z;paint()},
    update(items,points,line,travelMode,requested){selected=points;road=requested||Boolean(line?.length);mode=travelMode;paint()},
    fit,destroy(){clear();frame.onload=null;frame.onerror=null;frame.remove()}}
}
