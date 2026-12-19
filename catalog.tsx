import {imageUrl} from './photos'
import React, {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {createPortal} from 'react-dom'
import {DndContext, DragOverlay, useDraggable, useDroppable, MouseSensor, TouchSensor, useSensor, useSensors, pointerWithin} from '@dnd-kit/core'

export interface Place {
  id:string; type:'hotel'|'transport'|'fun'; name:string; lat:number; lon:number;
  city:string; price:number|null; emoji:string; subtitle:string; rating:number|null; tag:string
}
type Props = {warning:(p:Place)=>string,items: Place[], add:(id:string)=>void, open:(id:string)=>void, fmt:(price:number|null)=>string}
function Card({p,add,open,fmt}:{p:Place}&Omit<Props,'items'>) {
  const {setNodeRef,attributes,listeners,isDragging}=useDraggable({id:p.id})
  return <article ref={setNodeRef} {...attributes} {...listeners} role="group" aria-label={p.name}
    className="place-card" style={{opacity:isDragging?.45:1}}
    onClick={()=>open(p.id)}
    onKeyDown={e=>{if(e.target===e.currentTarget && (e.key==='Enter'||e.key===' ')){e.preventDefault();open(p.id)}}}>
    <div className={'place-visual '+p.type}>
      <img className="place-photo" loading="lazy" decoding="async" draggable={false} src={imageUrl(p)} alt="" />

    </div>
    <div className="place-info">
      <span className="place-type">{p.tag} · {p.city}</span>
      <strong className="place-name">{p.name}</strong>
      <div className="place-meta"><span className="rating">{p.rating==null?'':'★ '+p.rating}</span><span>{p.subtitle}</span></div>
      <div className="place-bottom"><span className="price">{fmt(p.price)}{p.price!==null&&p.price>0?(p.type==='hotel'?' / ночь':' / чел.'):''}</span>
        <button className="add-btn" aria-label={'Добавить '+p.name+' в маршрут'} onClick={e=>{e.stopPropagation();add(p.id)}}>+</button>
      </div>
    </div>
  </article>
}
function Target({id}:{id:string}){
  const {setNodeRef,isOver}=useDroppable({id})
  return createPortal(<div ref={setNodeRef} className={'drop-zone '+(isOver?'active':'')}/>,document.getElementById(id)!)
}
function Catalog({items,...props}:Props){
  const [picked,setPicked]=useState<Place>()
  const sensors=useSensors(useSensor(MouseSensor,{activationConstraint:{distance:6}}),
    useSensor(TouchSensor,{activationConstraint:{delay:250,tolerance:7}}))
  return <DndContext sensors={sensors} collisionDetection={pointerWithin}
    onDragStart={e=>{document.body.classList.add('tf-drag');setPicked(items.find(p=>p.id===e.active.id))}}
    onDragCancel={()=>{document.body.classList.remove('tf-drag');setPicked(undefined)}}
    onDragEnd={e=>{document.body.classList.remove('tf-drag');setPicked(undefined);if(e.over)props.add(String(e.active.id))}}>
    {items.map(p=><Card key={p.id} p={p} {...props}/>)}
    {!items.length&&<p>Нет подходящих мест. Попробуйте изменить фильтры.</p>}
    <Target id="map"/><Target id="tray"/>
    {createPortal(<DragOverlay dropAnimation={null} zIndex={4500}>{picked&&<div className={'dragging '+(props.warning(picked)?'late':'')}><img className="mini-photo" draggable={false} src={imageUrl(picked)} alt=""/> {picked.name}{props.warning(picked)&&<div>{props.warning(picked)}</div>}</div>}</DragOverlay>,document.body)}
  </DndContext>
}
const root=createRoot(document.getElementById('results')!)
export function catalog(props:Props){root.render(<Catalog {...props}/> )}
