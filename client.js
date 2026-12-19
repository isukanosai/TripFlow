import {additionalPlaces} from './geo'
import {photo,imageUrl} from './photos'
import {loadYandex,yandexMap,widget} from './yandex'
import {checkout} from './checkout'
import {journey} from './journey'
import {catalog} from './catalog'
import {estimate,insertPoint,conflict} from './plan'
const cities = {
 'Москва':[55.751244,37.618423], 'Санкт-Петербург':[59.9386,30.3141], 'Казань':[55.7961,49.1064], 'Сочи':[43.5855,39.7231], 'Нижний Новгород':[56.2965,43.9361], 'Екатеринбург':[56.8389,60.6057], 'Калининград':[54.7104,20.4522], 'Новосибирск':[55.0084,82.9357], 'Владивосток':[43.1155,131.8855], 'Ярославль':[57.6261,39.8845], 'Самара':[53.1959,50.1002], 'Петрозаводск':[61.7891,34.3596], 'Иркутск':[52.2869,104.3050], 'Великий Новгород':[58.5215,31.2755]
};
import demo from './offers.json'
const places=[...demo]
async function partners(name){
 try{
   const response=await fetch('/api/offers?city='+encodeURIComponent(name))
   if(!response.ok)return
   const data=await response.json()
   for(const p of data.items)if(!places.some(x=>x.id===p.id))places.push(p)
   if(city===name&&data.connected){renderResults();renderMapMarkers()}
   if(city===name&&data.failed)toast('Не все предложения загрузились. Попробуйте позже')
 }catch{/* Встроенный каталог уже доступен. */}
}
let city=localStorage.getItem('tripflow-city')||'Москва', filter='all', route=JSON.parse(localStorage.getItem('tripflow-route')||'[]'), saved=JSON.parse(localStorage.getItem('tripflow-saved')||'[]'), map=null, mapObjects=[], swipeIndex=0, swipeMode=false;
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const fmt=n=>n==null?'Цена не указана':n===0?'Бесплатно':new Intl.NumberFormat('ru-RU').format(n)+' ₽';
const incidents=[]
function recordIssue(area){
 incidents.push({time:new Date().toISOString(),area})
 if(incidents.length>30)incidents.shift()
}
window.addEventListener('error',()=>recordIssue('Интерфейс'))
window.addEventListener('unhandledrejection',()=>recordIssue('Асинхронная операция'))
function diagnostics(){
 const log={version:'4.2',online:navigator.onLine,map:!map?'loading':map.provider,issues:incidents}
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([JSON.stringify(log,null,2)],{type:'application/json'}))
 a.download='tripflow-diagnostics.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function toast(msg){if(/недоступ|не удалось|ошиб/i.test(msg))recordIssue(/план|сервер/i.test(msg)?'Состояние сессии':'Внешние сервисы');const t=$('#toast');t.textContent=msg;t.classList.add('show');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('show'),2300)}
// Серверный план восстанавливается по cookie. При сбое сохраняем локальную копию.
let writing = Promise.resolve(), lastBody = '', online = false;
function stateBody() {
  const resolve = ids => ids.map(id=>places.find(p=>p.id===id)).filter(Boolean);
  return JSON.stringify({city, route:resolve(route), saved:resolve(saved)});
}
async function restore() {
  let state;
  try {
    const res = await fetch('/api/state',{cache:'no-store'});
    if (!res.ok) throw Error();
    state = await res.json();
    online = true;
  } catch {
    toast('Нет связи. Изменения останутся на этом устройстве');
  }
  const pending = localStorage.getItem('tripflow-pending');
  if (pending) state = JSON.parse(pending);
  if (!state) return;
  for (const p of [...state.route,...state.saved]) {
    const idx=places.findIndex(x=>x.id===p.id);
    if(idx<0) places.push(p);
    else places[idx]={...p,subtitle:places[idx].subtitle};
  }
  city=state.city;
  route=state.route.map(p=>p.id);
  saved=state.saved.map(p=>p.id);
  if(!cities[city]){const anchor=[...state.route,...state.saved].find(p=>p.city===city);if(anchor)cities[city]=[anchor.lat,anchor.lon]}
  if(!pending) lastBody=stateBody();
}
function saveStatus(label){
  $('#saveStatus').textContent=route.length?label:''
}
function persist(){
  localStorage.setItem('tripflow-city',city);
  localStorage.setItem('tripflow-route',JSON.stringify(route));
  localStorage.setItem('tripflow-saved',JSON.stringify(saved));
  $('#savedCount').textContent=saved.length;
  $('#mobileRouteCount').textContent=route.length;
  const body=stateBody();
  if(body===lastBody){
    if(!localStorage.getItem('tripflow-pending'))saveStatus('✓ Маршрут сохранён')
    return
  }
  saveStatus('Сохраняем…')
  lastBody=body;
  localStorage.setItem('tripflow-pending',body);
  if(!online){lastBody='';saveStatus('Сохранено на устройстве');return}
  writing=writing.then(async()=>{
    const res=await fetch('/api/state',{method:'PUT',headers:{'Content-Type':'application/json'},body,keepalive:body.length<12000});
    if(!res.ok) throw Error();
    if(localStorage.getItem('tripflow-pending')===body){
      localStorage.removeItem('tripflow-pending')
      saveStatus('✓ Маршрут сохранён')
    }
  }).catch(()=>{lastBody='';saveStatus('Сохранено на устройстве');toast('Нет связи. Маршрут сохранён на этом устройстве')});
}
function esc(value){
  return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;");
}
function cost(items) {
  if(!items.length)return "0 ₽";
  const sum=items.reduce((s,p)=>s+(p.price??0),0);
  return items.some(p=>p.price==null) ? (sum ? 'от '+fmt(sum) : 'Цена не указана') : fmt(sum);
}

function cityList(){const s=$('#citySelect');s.innerHTML=[...new Set([...Object.keys(cities),city])].map(c=>`<option ${c===city?'selected':''}>${esc(c)}</option>`).join('');$('#mapCityTitle').textContent=city}
async function loadCityPlaces(name){const label=$('#resultsLabel');$('#discover').disabled=true;label.textContent='Ищем места поблизости…';try{const data=await additionalPlaces(name,cities[name]);if(city!==name||name in Object.prototype)return;cities[name]=[data.center.lat,data.center.lon];const existing=places.filter(p=>p.city===name);const names=new Set(existing.map(p=>p.name.toLocaleLowerCase('ru')));const fresh=data.items.filter(p=>!names.has(p.name.toLocaleLowerCase('ru')));fresh.forEach(p=>{if(!places.some(x=>x.id===p.id))places.push(p)});cityList();renderResults();renderRoute();if(map){map.setCenter(cities[name],12);renderMapMarkers()}toast(fresh.length?`Добавлено мест: ${fresh.length}`:"Вы уже видите все найденные места")}catch(e){if(city===name){renderResults();toast(e.message.includes('город')?e.message:'Поиск недоступен. Выберите город из списка')}}finally{$('#discover').disabled=false}}
function visiblePlaces(){let q=$('#searchInput').value.toLowerCase(),a=places.filter(p=>p.city===city&&(filter==='all'||p.type===filter)&&(!q||(p.name+' '+p.subtitle+' '+p.tag).toLowerCase().includes(q)));if($('#accessibleOnly').checked)a=a.filter(p=>!/^(no|limited|unknown|не указано)$|уточн|часть|зависит|недоступ/i.test(p.access));if($('#budgetOnly').checked)a=a.filter(p=>p.price!=null&&p.price<=5000);if($('#sortSelect').value==='price')a.sort((x,y)=>(x.price??Infinity)-(y.price??Infinity));if($('#sortSelect').value==='rating')a.sort((x,y)=>y.rating-x.rating);return a}
function renderResults(){
 const items=visiblePlaces()
 $('#resultsLabel').textContent='Найдено мест: '+items.length
 catalog({items,warning,add:addRoute,open:showDetails,fmt})
}
function addRoute(id){if(!places.some(p=>p.id===id))return;if(route.includes(id)){toast('Уже добавлено в маршрут');return}route=insertPoint(allPoints(),places.find(p=>p.id===id)).map(p=>p.id);persist();renderRoute();renderMapMarkers();if(map&&places.find(p=>p.id===id)?.city===city)map.fit(localPoints());toast(warning()||'Добавлено в маршрут')}
function removeRoute(id){route=route.filter(x=>x!==id);persist();renderRoute();renderMapMarkers()}
const allPoints=()=>route.map(id=>places.find(p=>p.id===id)).filter(Boolean)
const localPoints=()=>allPoints().filter(p=>p.city===city)
const {travel,path,widgetRoute,transfer,warning,updateTime,build}=journey({$,localPoints,renderMapMarkers,toast,getMap:()=>map})




function schedule(){
 const t=transfer()
 if(!t)return toast('Добавьте транспорт перед отелем в одном городе')
 const {from,to,minutes,a,b}=t

 modal('<div class="modal-head"><h3>Успеваю в отель?</h3><button data-close class="close-modal">×</button></div><p>'+esc(from.name)+' → '+esc(to.name)+'</p><p>Оценка '+(t.roads?'по дорогам':'по прямой')+', без учёта пересадок и пробок. В пути около '+minutes+' мин. Оба события в один день.</p><div class="times"><label>Прибытие<input type="time" id="arrival" value="'+esc(a)+'" ></label><label>Заселение до<input type="time" id="deadline" value="'+esc(b)+'" ></label></div><p id="conflict" role="status"></p>')
 function check(){
  const a=$('#arrival').value,b=$('#deadline').value
  const late=a&&b&&conflict(a,b,minutes)
  if(a&&b){localStorage.setItem('tf-arrive',a);localStorage.setItem('tf-due',b);updateTime()}
  $('#conflict').classList.toggle('warning',!!late)
  $('#conflict').textContent=!a||!b?'Укажите оба значения времени':late?'Не хватает времени на дорогу до отеля':'По оценке вы успеваете к заселению'
 }
 $('#arrival').oninput=$('#deadline').oninput=check;check()
}
function renderRoute(){updateTime();const list=route.map(id=>places.find(p=>p.id===id)).filter(Boolean);$('#routeItemsCount').textContent=list.length?`(${list.length})`:'';
$('#tray').classList.toggle('empty-plan',!list.length)
$('#clearRouteBtn').disabled=!list.length
$('#bookBtn').disabled=!list.length
$('#routeItemsCount').closest('h2').title='Маршрут поездки'
$('#totalPrice').textContent=cost(list);$('#routeItems').innerHTML=list.length?list.map((p,i)=>`<div class="route-chip"><img class="mini-photo" draggable="false" src="${imageUrl(p)}" alt=""><div><strong>${i+1}. ${esc(p.name)}</strong><small>${fmt(p.price)}</small></div><div class="move-order"><button data-move="${i}" aria-label="Раньше · ${esc(p.name)}" ${i?'':'disabled'}>‹</button><button data-later="${i}" aria-label="Позже · ${esc(p.name)}" ${i<list.length-1?'':'disabled'}>›</button></div><button class="remove-chip"  data-remove="${p.id}" aria-label="Убрать ${esc(p.name)}">×</button></div>`).join(''):'<div class="empty-route"><span>＋</span><div><strong>Маршрут пока пуст</strong><small>Нажмите «+» на карточке отеля, билета или события</small></div></div>';$$('[data-remove]').forEach(b=>b.onclick=()=>removeRoute(b.dataset.remove));$$('[data-move]').forEach(b=>b.onclick=()=>shiftPoint(+b.dataset.move,-1));$$('[data-later]').forEach(b=>b.onclick=()=>shiftPoint(+b.dataset.later,1));persist()}
function shiftPoint(i,d){const j=i+d;if(j<0||j>=route.length)return;[route[i],route[j]]=[route[j],route[i]];renderRoute();renderMapMarkers();$('#routeItems').children[j].scrollIntoView({block:'nearest',inline:'nearest'})}
function previewPhoto(p){
 const meta=photo(p)
 const credit='<a target="_blank" rel="noopener noreferrer" href="'+esc(meta.source)+'">'+esc(meta.author)+'</a>'
 const license=meta.url?'<a target="_blank" rel="noopener noreferrer" href="'+esc(meta.url)+'">'+esc(meta.license)+'</a>':esc(meta.license)
 const label=meta.example?(p.type==='hotel'?'Возможный вариант оформления':'Фото для примера'):'Фото'
 return '<figure class="tf-photo"><img src="'+imageUrl(p)+'" alt="'+esc(meta.title)+'" draggable="false"><figcaption>'+label+' · '+credit+(meta.license==='Unsplash'?'':' · '+license)+'</figcaption></figure>'
}
function showDetails(id,back){const p=places.find(x=>x.id===id);if(!p)return;modal(`<div class="modal-head"><div><p class="eyebrow">${esc(p.tag)} · ${esc(p.city)}</p><h3>${esc(p.name)}</h3></div><button class="close-modal" data-close aria-label="Закрыть">×</button></div>${previewPhoto(p)}<p>${esc(p.subtitle)}</p>${p.source==='Википедия'&&/^wiki-[0-9]+$/.test(p.id)?'<a href="https://ru.wikipedia.org/?curid='+p.id.slice(5)+'" target="_blank" rel="noopener">Открыть статью в Википедии ↗</a>':''}<div class="detail-grid"><div class="detail-box"><small>Стоимость</small><strong>${fmt(p.price)}</strong></div><div class="detail-box"><small>Рейтинг</small><strong>${p.rating==null?'Нет данных':'★ '+p.rating+' / 5'}</strong></div><div class="detail-box"><small>${p.type==="hotel"?"Удобства":"Что важно знать"}</small><strong>${esc(p.features||"Уточните перед поездкой")}</strong></div><div class="detail-box"><small>Доступность</small><strong>${esc(p.access)}</strong></div></div><div class="modal-actions"><button class="btn-quiet" data-save="${p.id}">${saved.includes(p.id)?"♥ В избранном":"♡ В избранное"}</button><button class="btn-primary" data-add-modal="${p.id}">Добавить в маршрут →</button></div>`);if(typeof back==='function'){const btn=document.createElement('button');btn.textContent='← Вернуться к подбору';btn.className='text-btn';btn.onclick=back;$('.modal').append(btn)}}
function modal(html){const root=$('#modalRoot');root.innerHTML=`<div class="modal-backdrop"><section class="modal" role="dialog" aria-modal="true">${html}</section></div>`;root.querySelectorAll('[data-close]').forEach(b=>b.onclick=closeModal);root.querySelector('.modal-backdrop').addEventListener('click',e=>{if(e.target.classList.contains('modal-backdrop'))closeModal()});root.querySelector('[data-add-modal]')?.addEventListener('click',e=>{addRoute(e.target.dataset.addModal);closeModal()});root.querySelector('[data-save]')?.addEventListener('click',e=>{toggleSaved(e.target.dataset.save);closeModal()})}
function closeModal(){$('#modalRoot').innerHTML=''}
function toggleSaved(id){saved=saved.includes(id)?saved.filter(x=>x!==id):[...saved,id];persist();toast(saved.includes(id)?'Добавлено в избранное':'Удалено из избранного')}
let sdk, loading=0
async function initMap(){
 const token=++loading
 const target=$('#mapCanvas')
 const center=()=>cities[city]||cities['Москва']
 function unavailable(){
   if(token!==loading)return
   if(map){map.destroy();map=null}
   target.replaceChildren()
   const message=document.createElement('div')
   message.className='tf-map-retry'
   const label=document.createElement('p')
   label.textContent='Не удалось загрузить Яндекс Карты. Проверьте подключение к интернету.'
   const button=document.createElement('button')
   button.className='btn-primary'
   button.textContent='Повторить загрузку'
   button.onclick=initMap
   message.append(label,button);target.append(message)
   $('#mapLoading')?.remove()
   $('#mapCredit').textContent='Яндекс Карты'
   $('.map-hint').textContent='Можно продолжать подбор мест в каталоге'
 }
 function install(provider){
   if(token!==loading)return
   if(map){map.destroy();map=null}
   target.replaceChildren()
   map=provider==='yandex'?yandexMap(sdk,center(),showDetails):widget(center(),unavailable)
   $('#mapLoading')?.remove()
   $('#map').dataset.provider=provider
   $('#mapCredit').textContent='Яндекс Карты'
   renderMapMarkers()
   if(localPoints().length>1)map.fit(localPoints())
 }
 if(!navigator.onLine)return unavailable()
 $('#mapCredit').textContent='Загружаем Яндекс Карты…'
 try{
   if(!sdk){
     const res=await fetch('/api/config',{cache:'no-store'})
     if(!res.ok)throw Error()
     const cfg=await res.json()
     if(!cfg.yandex_maps_api_key)return install('widget')
     sdk=await loadYandex(cfg.yandex_maps_api_key)
   }
   install('yandex')
 }catch{
   if(token!==loading)return
   recordIssue('Подключение Яндекс Карт')
   if(!navigator.onLine)return unavailable()
   try{install('widget')}catch{unavailable()}
 }
}
window.addEventListener('online',()=>{if(!map)initMap()})
function renderMapMarkers(){
 if(!map)return
 const selected=localPoints()
 map.update(places.filter(p=>p.city===city),selected,path(),$('#mode').value,widgetRoute())
 $('.map-hint').textContent=map.provider==='widget'?
   (selected.length<2?'Добавьте места в маршрут, чтобы увидеть их на карте':widgetRoute()?'Маршрут построен в Яндекс Картах':'Нажмите «По дорогам», чтобы построить путь между точками'):
   'Перетащите карточку на карту или выберите место по метке'
}
function changeCity(next){next=next.trim();if(next.length<2||next.length>100||next in Object.prototype)return;city=Object.keys(cities).find(x=>x.toLowerCase()===next.toLowerCase())||next;$('#searchInput').value='';filter='all';$$('.cat').forEach(x=>x.classList.toggle('active',x.dataset.filter==='all'));cityList();updateTime();persist();renderMapMarkers();localStorage.setItem('tripflow-city',city);$('#mapCityTitle').textContent=city;renderResults();if(map&&cities[city]){map.setCenter(cities[city],11);if(localPoints().length>1)map.fit(localPoints())}partners(city);if(!cities[city])loadCityPlaces(city)}
function exportRoute(){const data={createdAt:new Date().toISOString(),city,estimate:{mode:$("#mode").value,km:travel().km,minutes:travel().minutes,method:path()?"OSRM":"straight-line"},geojson:{type:"FeatureCollection",features:allPoints().map(p=>({type:"Feature",geometry:{type:"Point",coordinates:[p.lon,p.lat]},properties:{name:p.name,id:p.id}}))},items:route.map(id=>places.find(p=>p.id===id)).filter(Boolean),incompletePrice:route.some(id=>places.find(p=>p.id===id)?.price==null),total:route.reduce((s,id)=>s+(places.find(p=>p.id===id)?.price||0),0),notice:'Демонстрационные ориентировочные цены. Не являются подтверждением бронирования.'};if(travel().geometry)data.geojson.features.push({type:'Feature',properties:{city,source:'OSRM'},geometry:travel().geometry});const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='tripflow-route.json';a.click();URL.revokeObjectURL(url);toast('Маршрут экспортирован')}
function showPackage(){
 const items=allPoints()
 if(!items.length)return toast('Сначала выберите места для поездки')
 if(!items.some(x=>x.price!==null))return toast('Для бронирования выберите предложение с ценой')
 checkout(items,async()=>{persist();await writing;return online&&!localStorage.getItem('tripflow-pending')},warning())
}
function startSwipe(){const arr=visiblePlaces();if(!arr.length){toast('В этом городе пока нет вариантов');return}swipeMode=true;swipeIndex=0;showSwipe(arr)}
function showSwipe(arr){if(swipeIndex>=arr.length){modal(`<div class="modal-head"><div><p class="eyebrow">ПОДБОР ЗАВЕРШЁН</p><h3>Вы просмотрели варианты</h3></div><button class="close-modal" data-close>×</button></div><p>Добавленные варианты уже находятся в вашем маршруте.</p><div class="modal-actions"><button class="btn-primary" data-close>Готово</button></div>`);swipeMode=false;return}const p=arr[swipeIndex];modal(`<div class="modal-head"><div><p class="eyebrow">РЕЖИМ ПОДБОРА · ${swipeIndex+1} ИЗ ${arr.length}</p><h3>Найдём ваше место</h3></div><button class="close-modal" data-close>×</button></div><article id="swipeCard" class="swipe-card" style="border:1px solid #e9edf3;border-radius:14px;padding:18px;text-align:center">${previewPhoto(p)}<h3 style="margin:13px 0 5px">${esc(p.name)}</h3><p style="margin:0">${esc(p.subtitle)}</p><strong style="font-size:18px">${fmt(p.price)}</strong><p>${p.rating==null?'Нет оценки':'★ '+p.rating} · ${esc(p.access)}</p></article><div class="swipe-hint">← Отклонить · Добавить → · Нажмите карточку для подробностей</div><div class="modal-actions" style="justify-content:space-between"><button class="btn-quiet" id="swipeNo">← Нет</button><button class="btn-quiet" id="swipeInfo">↑ Подробнее</button><button class="btn-primary" id="swipeYes">Да, добавить →</button></div>`);const card=$('#swipeCard');let sx=0,sy=0;card.addEventListener('touchstart',e=>{sx=e.touches[0].clientX;sy=e.touches[0].clientY},{passive:true});card.addEventListener('touchmove',e=>{const x=e.touches[0].clientX-sx,y=e.touches[0].clientY-sy;card.style.transform='translate('+x+'px,'+Math.min(0,y)+'px) rotate('+x/23+'deg)'},{passive:true});card.addEventListener('touchend',e=>{card.style.transform='';const dx=e.changedTouches[0].clientX-sx,dy=e.changedTouches[0].clientY-sy;if(Math.abs(dx)>55&&Math.abs(dx)>Math.abs(dy)){if(dx>0)swipeAct('yes',arr);else swipeAct('no',arr)}else if(dy<-55)showDetails(p.id,()=>showSwipe(arr))},{passive:true});card.addEventListener('click',()=>showDetails(p.id,()=>showSwipe(arr)));$('#swipeNo').onclick=()=>swipeAct('no',arr);$('#swipeYes').onclick=()=>swipeAct('yes',arr);$('#swipeInfo').onclick=()=>showDetails(p.id,()=>showSwipe(arr))}
function swipeAct(action,arr){navigator.vibrate?.(18);if(action==='yes')addRoute(arr[swipeIndex].id);swipeIndex++;showSwipe(arr)}
function mobileTab(tab){$$('.mobile-tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));$('.app-shell').dataset.view=tab;if(tab==='map'&&map&&localPoints().length>1)requestAnimationFrame(()=>map.fit(localPoints()))}
function accessibility(){modal(`<div class="modal-head"><div><h3>Настройки доступности</h3></div><button class="close-modal" data-close>×</button></div><div class="filter-panel" style="display:grid"><label><input type="checkbox" id="largeTextToggle" ${document.body.classList.contains('large-text')?'checked':''}> Увеличенный текст</label><label><input type="checkbox" id="contrastToggle" ${document.body.classList.contains('high-contrast')?'checked':''}> Контрастный режим</label><label><input type="checkbox" id="accessFilterToggle" ${$('#accessibleOnly').checked?'checked':''}> Только места с доступной средой</label></div><p>Информация о доступности объектов носит справочный характер. Перед поездкой уточните условия у организации.</p>`);$('#largeTextToggle').onchange=e=>document.body.classList.toggle('large-text',e.target.checked);$('#contrastToggle').onchange=e=>document.body.classList.toggle('high-contrast',e.target.checked);$('#accessFilterToggle').onchange=e=>{$('#accessibleOnly').checked=e.target.checked;renderResults()}}
async function init(){
await restore();
$('#mode').value=localStorage.getItem('tf-mode')==='car'?'car':'walk'
$('#mode').onchange=()=>{localStorage.setItem('tf-mode',$('#mode').value);updateTime();renderMapMarkers()}
$('#roads').onclick=$('#routeBtn').onclick=async()=>{
 if(localPoints().length>1&&matchMedia('(max-width:680px)').matches)mobileTab('map')
 await build()
}
$('#orders').onclick=()=>checkout()
// Для предусмотренной ТЗ выгрузки и технической диагностики см. docs/ADMIN_API.md.
window.TripFlowTools = Object.freeze({downloadRoute:exportRoute,downloadDiagnostics:diagnostics})
$('#collapse').onclick=()=>$('.map').classList.remove('expanded')
$('#discover').onclick=()=>loadCityPlaces(city)
$('#newCity').onclick=()=>{modal('<div class="modal-head"><h3>Другой город</h3><button data-close class="close-modal">×</button></div><form id="lookup"><input aria-label="Название города" required minlength="2" maxlength="100" placeholder="Например, Тула"><button class="btn-primary">Найти</button></form>');$('#lookup').onsubmit=e=>{e.preventDefault();changeCity($('#lookup input').value);closeModal()}}
$('#schedule').onclick=schedule

const tray=$('#routeItems');
tray.addEventListener('dragover',e=>{e.preventDefault();tray.style.outline='2px dashed #4668f5'});
tray.addEventListener('dragleave',()=>tray.style.outline='');
tray.addEventListener('drop',e=>{e.preventDefault();tray.style.outline='';addRoute(e.dataTransfer.getData('text/plain'))});
cityList();renderResults();renderRoute();$('#citySelect').onchange=e=>changeCity(e.target.value);$('#citySearch').onkeydown=e=>{if(e.key==='Enter'){changeCity(e.target.value);e.target.value=''}};$('#searchInput').oninput=renderResults;$$('.cat').forEach(b=>b.onclick=()=>{$$('.cat').forEach(x=>x.classList.toggle('active',x===b));filter=b.dataset.filter;renderResults()});$('#filterBtn').onclick=()=>$('#filterPanel').classList.toggle('hidden');['accessibleOnly','budgetOnly','sortSelect'].forEach(id=>$('#'+id).onchange=renderResults);$('#clearRouteBtn').onclick=()=>{route=[];persist();renderRoute();renderMapMarkers()};$('#bookBtn').onclick=showPackage;$('#swipeModeBtn').onclick=startSwipe;$('#accessBtn').onclick=accessibility;$('#savedBtn').onclick=()=>{const items=saved.map(id=>places.find(p=>p.id===id)).filter(Boolean);modal(`<div class="modal-head"><div><p class="eyebrow">ВАША КОЛЛЕКЦИЯ</p><h3>Избранное (${items.length})</h3></div><button class="close-modal" data-close>×</button></div>${items.length?items.map(p=>`<div class="route-chip" style="margin:7px 0;max-width:none"><img class="mini-photo" draggable="false" src="${imageUrl(p)}" alt=""><div><strong>${esc(p.name)}</strong><small>${esc(p.city)} · ${fmt(p.price)}</small></div><button class="remove-chip" data-unfav="${p.id}">×</button></div>`).join(''):'<p>Пока ничего не сохранено. Нажмите ♡ в карточке объекта.</p>'}`);$$('[data-unfav]').forEach(b=>b.onclick=()=>{toggleSaved(b.dataset.unfav);closeModal()})};$('#helpBtn').onclick=()=>modal(`<div class="modal-head"><h3>Как пользоваться TripFlow</h3><button class="close-modal" data-close>×</button></div><p><b>Выберите город.</b> Найдите отель, билет или развлечение. Нажмите «+» или перетащите карточку на карту.</p><p><b>Сравните варианты.</b> В режиме подбора смахните карточку вправо, чтобы добавить место, влево, чтобы пропустить, или вверх, чтобы узнать подробности.</p><p><b>Проверьте маршрут.</b> Стрелками меняйте порядок остановок. Выберите способ передвижения и нажмите «По дорогам». Если в плане есть транспорт и отель, можно проверить, успеете ли вы к заселению.</p><p><b>Оформите поездку.</b> Нажмите «К бронированию», выберите даты и количество гостей. Посмотреть или отменить бронь можно в разделе «Мои брони».</p>`);$('#locateBtn').onclick=()=>{if(map&&cities[city])map.setCenter(cities[city],12);else toast('Центр города: '+city)};$('#mapExpandBtn').onclick=()=>$('.map').classList.toggle('expanded');$('.map').addEventListener('dragover',e=>{e.preventDefault();e.dataTransfer.dropEffect='copy'});$('.map').addEventListener('drop',e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(id)addRoute(id)});$$('.mobile-tab').forEach(b=>b.onclick=()=>mobileTab(b.dataset.tab));document.addEventListener('keydown',e=>{if(document.querySelector('dialog[open]'))return;if(e.key==='Escape')$('.map').classList.remove('expanded');if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){$('#searchInput').focus();e.preventDefault()}if(e.key==='Escape')closeModal()});persist();if(!cities[city]){const p=places.find(x=>x.city===city);if(p)cities[city]=[p.lat,p.lon];else loadCityPlaces(city)}initMap();partners(city);if(innerWidth<=680)mobileTab('catalog')}
document.addEventListener('DOMContentLoaded',init);
