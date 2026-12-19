import {roadsFor} from './geo'
import {estimate,conflict,insertPoint} from './plan'

export function journey({$,localPoints,renderMapMarkers,toast,getMap}){
  let road, loading='', yandexKey=''
  const mode=()=>$('#mode').value
  const body=()=>JSON.stringify({mode:mode(),points:localPoints().map(p=>[p.lon,p.lat])})
  const current=()=>road?.key===body()?road.data:null
  const widgetRoute=()=>getMap()?.provider==='widget'&&yandexKey===body()
  const travel=()=>current()||estimate(localPoints(),mode())
  const path=()=>current()?.geometry.coordinates.map(([lon,lat])=>[lat,lon])
  const getTimes=()=>[localStorage.getItem('tf-arrive')||'13:00',localStorage.getItem('tf-due')||'14:00']
  function transfer(items=localPoints(),useRoad=true){
    const from=items.findIndex(p=>p.type==='transport')
    const to=items.findIndex((p,i)=>i>from&&p.type==='hotel')
    if(from<0||to<0)return null
    const data=useRoad?current():null
    const minutes=data?Math.ceil(data.seconds.slice(from,to).reduce((s,n)=>s+n,0)/60):estimate(items.slice(from,to+1),mode()).minutes
    const [a,b]=getTimes()
    return {from:items[from],to:items[to],minutes,late:conflict(a,b,minutes),a,b,roads:!!data}
  }
  function warning(added){
    if(added&&localPoints().some(p=>p.id===added.id))return 'Уже в маршруте'
    const t=added?transfer(insertPoint(localPoints(),added),false):transfer()
    return t?.late?'Можно опоздать к '+t.b+' · дорога до отеля ≈ '+t.minutes+' мин':''
  }
  function updateTime(){
    const {km,minutes}=travel()
    const n=localPoints().length
    const active=widgetRoute()||current()
    $('#duration').textContent=n<2?'Выберите два места в одном городе':widgetRoute()?'Время и расстояние на карте':km.toFixed(1).replace('.',',')+' км '+(active?'по дорогам':'по прямой')+' · ≈ '+minutes+' мин'
    $('#roads').textContent=loading===body()?'Строим…':active?'Показать путь':'По дорогам'
    $('#roads').disabled=n<2||loading===body()
    $('#schedule').hidden=!transfer()
    $('#schedule').classList.toggle('late',!!warning())
    $('#schedule').textContent=warning()?'Риск опоздания':'Проверить время'
    $('#schedule').title=warning()||'Проверить время заселения'
  }
  function fit(){
    const map=getMap(),ps=localPoints()
    if(!map||!ps.length)return toast('Добавьте точки одного города в маршрут')
    map.fit(ps)
  }
  async function build(){
    const key=body()
    if(loading===key)return
    if(widgetRoute()||current()||localPoints().length<2)return fit()
    if(localPoints().length>25)return toast('Выберите до 25 точек в городе')
    if(getMap()?.provider==='widget'){
      yandexKey=key
      renderMapMarkers();fit();updateTime()
      // The Yandex widget displays its own driving or walking directions.
      // A separate estimate for a check-in conflict must never gate the map.
      if(transfer()){
        try{
          const data=await roadsFor(key)
          if(key===body()){road={key,data};updateTime()}
        }catch{/* The transfer panel can still use the straight-line estimate. */}
      }
      return
    }
    loading=key;updateTime()
    try{
      const data=await roadsFor(key)
      if(key!==body())return
      road={key,data}
      renderMapMarkers();fit()
      toast('Маршрут построен без учёта пробок')
    }catch{if(key===body())toast('Не удалось проложить путь. Показываем расстояние по прямой')}
    finally{if(loading===key)loading='';updateTime()}
  }
  return {travel,path,widgetRoute,transfer,warning,updateTime,build}
}
