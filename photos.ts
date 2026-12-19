import type {Place} from './catalog'
import manifest from './photos.json'
type Photo=(typeof manifest)['h1']
const photos:Record<string,Photo>=manifest

// IDs are mapped to packaged images. External POI data cannot inject a URL.
export function photo(p:Place):Photo{
  if(Object.prototype.hasOwnProperty.call(photos,p.id))return photos[p.id]
  if(p.type==='hotel')return photos.hotel
  if(p.type==='transport'){
    if(/авиа|аэро|airport|terminal/i.test(p.name+' '+p.subtitle))return photos.flight
    if(/автобус|bus/i.test(p.name+' '+p.subtitle))return photos.bus
    return photos.drive
  }
  return /парк|природ|заповед|тропа|park/i.test(p.name+' '+p.subtitle)?photos.generic:photos.city
}
export const imageUrl=(p:Place)=>'/photos/'+photo(p).file+'.jpg'

