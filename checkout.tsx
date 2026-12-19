import React, {useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import type {Place} from './catalog'
import './checkout.css'

type Ticket = {
  code:string; start:string; end:string; guests:number; rooms:number; total:number; cancelled:boolean;
  lines:{city:string;name:string;quantity:number;price:number;amount:number}[]
}
const money=(n:number)=>n.toLocaleString('ru-RU')+' ₽'
const date=(offset:number)=>{
  const d=new Date()
  d.setDate(d.getDate()+offset)
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
const pretty=(s:string)=>s.split('-').reverse().join('.')
const nonce=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
async function api(url='',body?:object){
  const res=await fetch('/api/bookings'+url,body?{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
  }:{cache:'no-store'})
  const result=await res.json()
  if(!res.ok)throw Error(typeof result.detail==='string'?result.detail:'Проверьте параметры поездки')
  return result
}
function download(t:Ticket){
  const safe=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  const rows=t.lines.map(l=>`<tr><td>${safe(l.name)}<small>${safe(l.city)}</small></td>
    <td>${money(l.price)} × ${l.quantity}</td><td>${money(l.amount)}</td></tr>`).join('')
  const html=`<!doctype html><html lang="ru"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
  <title>TripFlow · ${safe(t.code)}</title>
  <style>
  body{font:16px/1.5 "Segoe UI",sans-serif;background:#f3f6fb;color:#14243e;margin:0;padding:4vw}
  main{max-width:680px;background:#fff;margin:auto;padding:5%;border-radius:16px}header{color:#344ed2;font-weight:700;font-size:20px}
  h1{font-size:clamp(22px,4vw,32px);margin:18px 0 4px}small{display:block;color:#54647a}
  table{width:100%;border-collapse:collapse;font-size:clamp(12px,2.4vw,16px)}td,th{border-bottom:1px solid #dfe5f0;padding:12px 3px;text-align:right}
  td:first-child,th:first-child{text-align:left;overflow-wrap:anywhere;max-width:42vw}
  tfoot td{font-weight:bold;font-size:1.15em;border:none}footer{margin-top:24px;padding-top:12px;border-top:2px solid #344ed2;color:#43546e;font-size:14px}
  @media print{body,main{background:white;padding:0}tr,footer{break-inside:avoid}}
  </style></head><body><main><header>TripFlow</header><h1>${t.cancelled?'Бронь отменена':'Пробное бронирование'}</h1>
  <small>Номер брони · ${safe(t.code)}</small>
  <p>${safe(pretty(t.start))} — ${safe(pretty(t.end))} · Гостей ${t.guests}${t.rooms?' · Номеров '+t.rooms:''}</p>
  <table><thead><tr><th>В поездке</th><th>Расчёт</th><th>Сумма</th></tr></thead><tbody>${rows}</tbody>
  <tfoot><tr><td colspan="2">Итого</td><td>${money(t.total)}</td></tr></tfoot></table>
  <footer>Деньги не списаны. Номера и билеты не зарезервированы. Этот документ не действует для поездки.</footer></main></body></html>`
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}))
  a.download='TripFlow-'+t.code+'.html'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),1000)
}
function Voucher({ticket,onChange}:{ticket:Ticket,onChange:(t:Ticket)=>void}){
  const [confirm,setConfirm]=useState(false)
  const [error,setError]=useState('')
  async function cancel(){
    try{
      await api('/'+ticket.code+'/cancel',{})
      onChange({...ticket,cancelled:true})
    }catch{setError('Отмена не удалась. Проверьте подключение и повторите.')}
  }
  return <section className="voucher">
    <div className="tf-line"><b>{ticket.code}</b><strong>{ticket.cancelled?'Отменена':'Подтверждена'}</strong></div>
    <p>{pretty(ticket.start)} — {pretty(ticket.end)} · Гостей {ticket.guests}{ticket.rooms>0?' · Номеров '+ticket.rooms:''}</p>
    {ticket.lines.map((l,i)=><div className="tf-line" key={i}><span>{l.city} · {l.name}<small>{money(l.price)} × {l.quantity}</small></span><b>{money(l.amount)}</b></div>)}
    <div className="tf-line tf-total"><span>Сумма поездки</span><b>{money(ticket.total)}</b></div>
    <div className="tf-line">
      <button className="text-btn" onClick={()=>download(ticket)}>Скачать подтверждение ↓</button>
      {!ticket.cancelled&&!confirm&&<button className="tf-cancel" onClick={()=>setConfirm(true)}>Отменить бронь</button>}
    </div>
    {confirm&&!ticket.cancelled&&<div className="tf-line"><b>Отменить эту бронь?</b><button className="tf-cancel" onClick={cancel}>Да, отменить</button><button className="text-btn" onClick={()=>setConfirm(false)}>Оставить</button></div>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
function Checkout({items,close,ready,warning}:{items?:Place[];close:()=>void;ready:()=>Promise<boolean>;warning:string}){
  const all=items||[]
  const priced=all.filter(p=>p.price!=null)
  const hotel=priced.some(p=>p.type==='hotel')
  const [step,go]=useState(items?'plan':'history')
  const [start,from]=useState(date(1)),[end,to]=useState(date(2))
  const [guests,people]=useState(1),[rooms,units]=useState(hotel?1:0)
  const [person,name]=useState(''),[email,contact]=useState('')
  const [tickets,show]=useState<Ticket[]>([])
  const [error,fail]=useState(''),[busy,wait]=useState(!items)
  const [card,fill]=useState(['','','',''])
  const attempt=useRef(nonce())
  const heading=useRef<HTMLHeadingElement>(null)
  const nights=Math.round((Date.parse(end)-Date.parse(start))/86400000)||0
  const lines=priced.map(p=>({p,qty:p.type==='hotel'?Math.max(0,nights)*rooms:guests}))
  const total=lines.reduce((n,l)=>n+l.qty*l.p.price!,0)
  const invalid=!start||!end||start<date(0)||nights<1||nights>30
  const samples=['0000 0000 0000 0000','12/39','000','DEMO USER']
  const labels=['Номер карты','Срок действия','CVC','Держатель']
  const pay=step==='pay'
  useEffect(()=>{
    heading.current?.focus()
    heading.current?.closest('dialog')?.scrollTo(0,0)
    if(step==='history')api().then(show).catch(()=>fail('Не удалось загрузить брони. Обновите страницу.')).finally(()=>wait(false))
  },[step])
  async function submit(e:React.FormEvent){
    e.preventDefault()
    if(busy||invalid||!priced.length)return
    fail('')
    if(!person.trim()||!email.trim()){fail('Укажите имя и почту');return}
    if(!pay&&total>0){go('pay');return}
    if(pay&&samples.some((s,i)=>s!==card[i])){fail('Для пробной оплаты нажмите «Подставить реквизиты».');return}
    wait(true)
    try{
      if(!await ready())throw Error('План не сохранён. Проверьте соединение и попробуйте снова.')
      // Only itinerary parameters ever leave the browser.
      const ticket=await api('',{attempt:attempt.current,start,end,guests,rooms,total,ids:all.map(p=>p.id)})
      fill(['','','','']);name('');contact('');show([ticket]);go('done')
    }catch(err){
      fail(err instanceof Error && !(err instanceof TypeError)?err.message:'Не удалось подтвердить бронь. Проверьте раздел «Мои брони».')
    }finally{wait(false)}
  }
  const done=step==='done',history=step==='history'
  return <>
    <div className="tf-line tf-head">
      <div><p className="eyebrow">{history?'ИСТОРИЯ ПОЕЗДОК':done?'ГОТОВО':pay?'02 / 02   ·   ПОДТВЕРЖДЕНИЕ':'01 / 02   ·   ПАРАМЕТРЫ'}</p>
        <h2 tabIndex={-1} ref={heading} id="checkout-title">{history?'Мои брони':done?'Бронь оформлена':pay?'Оплата поездки':'Бронирование'}</h2></div>
      <button type="button" className="close-modal" onClick={close} aria-label="Закрыть" disabled={busy&&!history}>×</button>
    </div>
    <p className="tf-note">{done||history?'Пробное бронирование. Деньги не списаны, места не зарезервированы.':pay?'Пробная оплата без списания денег. Не вводите данные своей карты.':'Пробное бронирование без оплаты и резервирования мест. Используйте вымышленные контакты.'}</p>
    {history||done?<>{busy?<p>Загружаем…</p>:tickets.length===0&&!error?<p>Пока нет бронирований. Выберите места и нажмите «К бронированию».</p>:tickets.map(t=><Voucher key={t.code} ticket={t} onChange={v=>show(prev=>prev.map(x=>x.code===v.code?v:x))}/>)}
      <button className="btn-primary tf-wide" onClick={close}>К маршруту</button></>:
    <form onSubmit={submit} autoComplete="off">
      {pay?<><div className="tf-line"><b>{pretty(start)} — {pretty(end)}</b><span>Гостей {guests}{hotel?' · Номеров '+rooms:''}</span></div>
        <div className="tf-card">
          {labels.map((label,i)=><label key={label} className={i===0||i===3?'tf-full':''}>{label}
            <input autoComplete="off" type={i===2?'password':'text'} inputMode={i===0||i===2?'numeric':'text'} required placeholder={samples[i]} value={card[i]} onChange={e=>{
              let value=e.target.value.toUpperCase()
              if(i===0)value=value.replace(/\s/g,'').replace(/(.{4})(?=.)/g,'$1 ')
              if(i===1)value=value.replace('/','').replace(/^(..)(?=.)/,'$1/')
              if(samples[i].startsWith(value))fill(card.map((c,j)=>i===j?value:c))
            }}/>
          </label>)}
        </div>
        <button type="button" className="text-btn" onClick={()=>{fill(samples);fail('')}}>Подставить реквизиты</button>
        <p>Выберите «Подставить реквизиты» или введите значения из подсказок.</p></>:
      <>
        <div className="tf-grid">
          <label>{hotel?'Заезд':'Начало поездки'}<input type="date" required min={date(0)} value={start} onChange={e=>from(e.target.value)}/></label>
          <label>{hotel?'Выезд':'Конец поездки'}<input type="date" required min={start} value={end} onChange={e=>to(e.target.value)}/></label>
          <label>Гости<select value={guests} onChange={e=>{people(+e.target.value);units(Math.min(rooms,+e.target.value))}}>{Array.from({length:10},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
          {hotel&&<label>Количество номеров<select value={rooms} onChange={e=>units(+e.target.value)}>{Array.from({length:guests},(_,i)=><option key={i}>{i+1}</option>)}</select></label>}
        </div>
        {invalid&&<p role="alert">Выберите даты с сегодняшнего дня на срок от 1 до 30 ночей.</p>}
        {warning&&<p role="alert">{warning}</p>}
        <div className="tf-line"><b>Контактные данные</b><button type="button" className="text-btn" onClick={()=>{name('Анна Смирнова');contact('anna@example.test');fail('')}}>Заполнить за меня</button></div>
        <div className="tf-grid">
          <label>Имя и фамилия<input required minLength={2} maxLength={80} autoComplete="off" value={person} onChange={e=>name(e.target.value)} placeholder="Анна Смирнова"/></label>
          <label>Электронная почта<input type="email" required maxLength={120} autoComplete="off" value={email} onChange={e=>contact(e.target.value)} placeholder="anna@example.test"/></label>
        </div>
      </>}
      <div className="tf-bill">
        {lines.map(({p,qty})=><div key={p.id} className="tf-line"><span>{p.name}<small>{p.city} · {money(p.price!)} × {p.type==='hotel'?rooms+' ном. × '+Math.max(nights,0)+' ноч.':guests+' чел.'}</small></span><b>{invalid?'—':money(p.price!*qty)}</b></div>)}
        {all.some(p=>p.price==null)&&<p>Места без цены останутся только в маршруте. {all.filter(p=>p.price==null).map(p=>p.name).join(', ')}.</p>}
        <div className="tf-line tf-total" aria-live="polite"><b>Итого</b><b>{invalid?'—':money(total)}</b></div>
      </div>
      <div className="tf-line">
        <button type="button" className="btn-quiet" disabled={busy} onClick={()=>{if(!pay)return close();fill(['','','','']);go('plan');fail('');attempt.current=nonce()}}>Назад</button>
        <button className="btn-primary" type="submit" disabled={invalid||busy||!priced.length}>{busy?'Оформляем…':pay?'Оплатить '+money(total):total?'К оплате →':'Подтвердить бронь'}</button>
      </div>
    </form>}
    {error&&<p role="alert">{error}</p>}
  </>
}
export function checkout(items?:Place[],ready=async()=>true,warning=''){
  const dialog=document.createElement('dialog')
  dialog.className='tf-checkout'
  dialog.setAttribute('aria-labelledby','checkout-title')
  document.body.append(dialog)
  const root=createRoot(dialog)
  dialog.onclose=()=>{root.unmount();dialog.remove()}
  root.render(<Checkout items={items} ready={ready} warning={warning} close={()=>dialog.close()}/>)
  dialog.showModal()
}

