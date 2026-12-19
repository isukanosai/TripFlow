// The Yandex JS API and route URLs take latitude first. The map center and pins in the widget take longitude first.
type Location={lat:number,lon:number}
export const coords=(p:Location):[number,number]=>[p.lat,p.lon]
export const lonlat=(p:Location):string=>[p.lon,p.lat].join(',')
