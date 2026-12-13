import './map.css'
import {point,clamp,mix,along,makeNetwork} from './map-geo'
import {createScene} from './map-scene'

const names={
  EMBR:'Embarcadero', MONT:'Montgomery', POWL:'Powell St', CIVC:'Civic Center',
  '16TH':'16th St / Mission','24TH':'24th St / Mission','19TH':'19th St Oakland','12TH':'12th St Oakland',
  SFIA:'SFO Airport', OAKL:'Oakland Airport', BERY:'Berryessa', SSAN:'South San Francisco',
}
const priority=['24TH','DALY','EMBR','16TH','GLEN','BALB','WOAK','MCAR','12TH','MLBR','SFIA','DBRK','RICH','BERY','DUBL','ANTC','BAYF']
const leftSide=['CIVC','MONT','16TH','GLEN','COLM','SSAN','SBRN','19TH','DBRK','NBRK','BAYF','MLBR','SANL','HAYW']
const district=[
  ['SAN FRANCISCO',-122.458,37.768,5,20],
  ['SAN FRANCISCO BAY',-122.344,37.75,6,27],
  ['GOLDEN GATE PARK',-122.48,37.769,2,7],
  ['THE PRESIDIO',-122.461,37.797,3,12],
  ['SUNSET',-122.489,37.75,3,9],
  ['NOE VALLEY',-122.437,37.747,2,7],
  ['POTRERO HILL',-122.399,37.761,2,8],
  ['DOGPATCH',-122.388,37.76,.5,4],
  ['MISSION BAY',-122.389,37.772,.8,5],
  ['FINANCIAL DISTRICT',-122.401,37.795,.8,5],
  ['NORTH BEACH',-122.412,37.802,.8,5],
  ['TWIN PEAKS',-122.45,37.751,2,8],
  ['SAUSALITO',-122.48,37.86,7,35],
  ['OAKLAND',-122.23,37.811,7,36],
  ['ALAMEDA',-122.25,37.764,7,25],
  ['SAN BRUNO MTN',-122.431,37.686,2,16],
  ['PACIFIC OCEAN',-122.59,37.71,10,80],
  ['SAN FRANCISCO',-122.51,37.77,20,100],
  ['SAN FRANCISCO BAY',-122.263,37.64,27,110],
  ['MOUNT DIABLO',-121.915,37.883,16,96],
  ['SAN JOSE',-121.903,37.323,19,110],
].map(([name,lon,lat,lo,hi])=>({name,p:point(lon,lat),lo,hi}))

const aqua='#59f4cf', ice='#a3fff4', amber='#ffb865', red='#ff7052', blue='#70d8ff'
const pinned=new Set(['2096728','2098132','2096771'])
const circle=(ctx,x,y,r,c,stroke=0)=>{
  ctx.beginPath()
  ctx.arc(x,y,r,0,Math.PI*2)
  if(stroke){ctx.strokeStyle=c;ctx.lineWidth=stroke;ctx.stroke()}
  else{ctx.fillStyle=c;ctx.fill()}
}
function light(color) {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=64
  const ctx=canvas.getContext('2d')
  const g=ctx.createRadialGradient(32,32,0,32,32,32)
  g.addColorStop(0,'white')
  g.addColorStop(.12,color)
  g.addColorStop(.34,color+'55')
  g.addColorStop(1,color+'00')
  ctx.fillStyle=g
  ctx.fillRect(0,0,64,64)
  return canvas
}
function dotsAt(p,project){
  const result=new Path2D()
  let prev
  for(const v of p.points){
    const [x,y]=project(v)
    if(!prev || Math.abs(prev[0]-x)>5000 || Math.abs(prev[1]-y)>5000)result.moveTo(x,y)
    else result.lineTo(x,y)
    prev=[x,y]
  }
  return result
}

function route(ctx,line,color,size=3,dashed=false) {
  ctx.save()
  ctx.lineJoin=ctx.lineCap='round'
  if(dashed)ctx.setLineDash([7,7])
  for(const [width,stroke] of [[size+5,'#02101fa8'],[size+13,color+'18'],[size+5,color+'39'],[size,color],[.85,'#f5fffbbe']]){
    ctx.lineWidth=width
    ctx.strokeStyle=stroke
    ctx.stroke(line)
  }
  ctx.restore()
}

function initial(screen) {
  const {w,h,available}=screen
  const mobile=w<760
  return {x:mobile?-.67:-.87,z:mobile?1.15:.72,angle:mobile?-.22:.132,pitch:mobile?.88:.94,
    span:mobile?Math.max(17,8.1*h/available):Math.max(10.25,10.7*h/available)}
}
function projection(w,h) {
  const side=w<760?0:w<1050?292:350
  const available=w-side
  return {w,h,dpr:Math.min(2,window.devicePixelRatio||1),available,cx:available/2+(w<760?-7:20),cy:w<760?(104+Math.max(h*.54,h-360))/2-9:h*.48}
}
function hits(a,b){
  return a[0]<b[2]+6 && a[2]>b[0]-6 && a[1]<b[3]+4 && a[3]>b[1]-4
}
function vehicle(ctx,xy,q,bus,active,color){
  const [x,y]=xy
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(Math.atan2(q[1]-y,q[0]-x))
  const r=active?4:2.7
  const length=r*(bus?3.9:6)
  ctx.beginPath()
  ctx.roundRect(-length/2,-r,length,2*r,r*.79)
  ctx.shadowBlur=10;ctx.shadowColor=color
  ctx.lineWidth=2;ctx.strokeStyle='#03111f';ctx.stroke()
  ctx.fillStyle='#fbfffe';ctx.fill()
  ctx.shadowBlur=0
  ctx.fillStyle=bus?'#985320':'#167b80'
  const n=bus?2:3
  for(let i=0;i<n;i++)ctx.fillRect(-length/2+2+i*(length-3)/n,-r*.55,(length-3)/n-1,r*1.1)
  ctx.restore()
}

export async function createMap(container,network,{onStation,onRider}={}) {
  const geometry=makeNetwork(network)
  const {stops}=geometry
  const root=document.createElement('div')
  root.className='metro-map'
  root.setAttribute('aria-label','Interactive BART network. Drag to move, shift-drag to rotate, and scroll to zoom.')
  root.innerHTML='<canvas class="metro-base"></canvas><canvas class="metro-glow"></canvas><div class="metro-shade"></div><canvas class="metro-rail"></canvas><canvas class="metro-motion"></canvas><a class="metro-attribution" href="/maps/credits.html" target="_blank" rel="noopener">© OpenStreetMap · Map credits</a>'
  container.append(root)
  const [ground,bloom,rail,fx]=root.querySelectorAll('canvas')
  const ctx=rail.getContext('2d'), live=fx.getContext('2d'), bctx=bloom.getContext('2d')
  const city=await createScene(ground)
  const {project,height}=city
  const bulbs=[light('#ffbf74'),light('#a9dbff'),light('#ff715a'),light(aqua),light('#fffbd4')]
  const elements=network.stations.map(s=>{
    const button=document.createElement('button')
    button.type='button'
    button.className='metro-stop'
    button.dataset.station=s.id
    button.setAttribute('aria-label',s.name)
    const label=document.createElement('span')
    label.innerHTML='<b></b><em></em>'
    const name=names[s.id]||s.name.split(' / ')[0]
    label.firstChild.textContent=name
    button.append(label)
    button.addEventListener('click',()=>onStation?.(s.id))
    root.append(button)
    return {id:s.id,button,label,name,p:stops[s.id],priority:priority.includes(s.id)?priority.indexOf(s.id):50}
  })
  const person=document.createElement('button')
  person.hidden=true
  person.type='button'
  person.className='metro-person'
  person.addEventListener('click',()=>{if(rider)onRider?.(rider.id)})
  root.append(person)

  let plan=null,scenario={},phase='normal',time=1516,trips=network.trips
  let rider=null,riderId=null,stationId=null,follow=false,home=true
  let screen,view,target,frame=0,prev=0,lastMotion=0,dirty=true,pins=[],vehicleHits=[]
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches
  const isAlert=()=>phase==='before'
  const hub=()=>['closure','elevator'].includes(scenario.type)?scenario.station:'24TH'

  function resize(){
    const w=Math.max(root.clientWidth,1),h=Math.max(root.clientHeight,1)
    screen=projection(w,h)
    for(const [el,c] of [[rail,ctx],[fx,live]]){
      el.width=w*screen.dpr;el.height=h*screen.dpr
      c.setTransform(screen.dpr,0,0,screen.dpr,0,0)
    }
    bloom.width=w*.35;bloom.height=h*.35
    if(home){view=initial(screen);target={...view}}
    dirty=true
  }
  resize()
  const observer=new ResizeObserver(resize)
  observer.observe(root)

  function track(){
    if(!rider)return null
    let point=stops[rider.from]
    const legs=rider[phase]||rider.before
    for(const leg of legs){
      if(time<leg.depart) break
      if(time>leg.arrive){point=stops[leg.to];continue}
      const t=trips.find(t=>t.id===leg.tripId)
      point=t&&geometry.onTrip(t,time)?.p || point
      break
    }
    return point
  }

  function redraw(){
    const {w,h,available}=screen
    city.render(view,screen)
    bctx.drawImage(ground,0,0,bloom.width,bloom.height)
    ctx.clearRect(0,0,w,h)
    const scale=clamp(11/view.span,.52,1.26)
    const marker=hub()
    const corridors=new Set()
    const itinerary=rider?.[phase]||rider?.before||[]
    for(const leg of itinerary)if(leg.mode==='train')for(let i=1;i<leg.stops.length;i++)corridors.add(geometry.key(leg.stops[i-1],leg.stops[i]))
    const main=new Path2D(),dim=new Path2D()
    for(const edge of geometry.edges){
      if(edge.gap)continue
      const line=dotsAt(edge.path,project)
      if(!rider || corridors.has(edge.key)) main.addPath(line)
      else dim.addPath(line)
    }
    if(rider){
      ctx.globalAlpha=.42
      route(ctx,dim,blue,1.6)
      ctx.globalAlpha=1
    }
    route(ctx,main,aqua,(rider?4:3)*scale)
    const busPath=geometry.path('24TH','DALY','bus')
    const isRepaired=phase==='after'
    const busColor=isRepaired&&(scenario.type==='delay'||scenario.type==='fleet')?aqua:amber
    route(ctx,dotsAt(busPath,project),busColor,3.5*scale,true)
    if(isRepaired && plan?.links){
      for(const link of plan.links){
        const [a,b]=[project(stops[marker]),project(stops[link.id])]
        const line=new Path2D()
        line.moveTo(...a)
        line.quadraticCurveTo(mix(a[0],b[0],.5)+(b[1]-a[1])*.23,mix(a[1],b[1],.5)-(b[0]-a[0])*.23,...b)
        route(ctx,line,amber,3,true)
      }
    }

    pins=elements.map(s=>{
      const [x,y]=project(s.p)
      const selected=stationId===s.id
      const hold=phase==='after'&&plan?.holds?.find(o=>o.at===s.id && o.minutes>0)
      const affected=s.id===marker&&phase!=='normal'
      const endpoint=rider && [rider.to,rider.from].includes(s.id)
      const active=selected||hold||affected||endpoint
      const color=affected&&isAlert()?red:active?aqua:geometry.bridge.includes(s.id)?busColor:ice
      const outside=x<1 || x>w-1 || y<1 || y>h-1
      s.button.hidden=outside
      return {...s,x,y,active,color,hold,affected,selected,outside,rank:(selected?-110:affected?-105:active?-98:0)+s.priority}
    }).filter(s=>!s.outside).sort((a,b)=>a.rank-b.rank)
    const placed=[], pinBoxes=[]
    for(const s of pins){
      const {x,y,button,label,active,color,id}=s
      const r=active?7:clamp(4.7*scale,2.2,5.4)
      const pinBox=[x-7,y-7,x+7,y+7]
      if(!active && pinBoxes.some(p=>hits(p,pinBox))){
        circle(ctx,x,y,2.2,color)
        button.hidden=true
        continue
      }
      pinBoxes.push(pinBox)
      circle(ctx,x,y,r+2.2,'#061427')
      circle(ctx,x,y,r,color,active?2.7:1.85)
      circle(ctx,x,y,active?r*.53:r*.41,active?color:'#f7fffe')
      button.style.transform='translate('+x+'px,'+y+'px)'
      button.style.zIndex=active?'2':''
      const status=s.hold?'Hold +'+s.hold.minutes+' min':s.affected?
        scenario.type==='delay'?(scenario.delay?'+'+scenario.delay+' min':'On time'):
        scenario.type==='fleet'?'Bus bridge':scenario.type==='closure'?'Station closed':'Elevator out':''
      label.lastChild.textContent=status
      label.style.setProperty('--pin',color)
      const size=screen.w<760?10:12
      ctx.font=(active?650:550)+' '+(size+(active?2:0))+'px "Inter Variable",system-ui'
      const width=Math.max(ctx.measureText(s.name).width,status.length*6.3)+(active?22:4)
      const hh=active?(status?48:30):20
      let side=null
      for(const dir of (leftSide.includes(id)?['left','right','above','below']:['right','left','above','below'])){
        const l=x+(dir==='right'?16:dir==='left'?-16-width:-width/2)
        const t=y+(dir==='above'?-16-hh:dir==='below'?16:-hh/2)
        const rect=[l,t,l+width,t+hh]
        if(rect[0]<6 || rect[2]>Math.min(w-6,available+18) || t<61 || rect[3]>h-84 || placed.some(p=>hits(rect,p)))continue
        if(pins.some(p=>p.id!==id && hits(rect,[p.x-4,p.y-4,p.x+4,p.y+4])))continue
        side=dir;placed.push(rect);break
      }
      label.className='metro-label '+(side||'right')+(active?' active':'')
      label.hidden=!side
    }
    ctx.save()
    ctx.textAlign='center';ctx.textBaseline='middle'
    for(const d of district){
      if(view.span<d.lo||view.span>d.hi)continue
      const [x,y]=project(d.p)
      const big=d.name==='SAN FRANCISCO'
      ctx.font=(big?'550 12px':'500 10px')+' "Inter Variable",system-ui'
      ctx.letterSpacing=big?'4px':'2.2px'
      const width=ctx.measureText(d.name).width
      const rect=[x-width/2,y-12,x+width/2,y+12]
      if(placed.some(r=>hits(r,rect)) || rect[0]<12 || rect[2]>available+14 || y<100 || y>h-98)continue
      if(x<250 && y<243)continue
      placed.push(rect)
      ctx.shadowColor='#020a14';ctx.shadowBlur=6
      ctx.fillStyle=big?'#d6e8f2be':'#bbcedd97'
      ctx.fillText(d.name,x,y)
    }
    ctx.restore()
  }

  function animate(now){
    const {w,h}=screen
    live.clearRect(0,0,w,h)
    live.globalCompositeOperation='lighter'
    const shine=(x,y,r,kind)=>live.drawImage(bulbs[kind],x-r,y-r,2*r,2*r)
    const mag=clamp(h/view.span/90,.42,2)
    for(let i=0;i<city.traffic.length;i++){
      const road=city.traffic[i]
      const t=(i*.618034+now*(.031+.008*(i%5))/road.length)%1
      const p=along(road,t)
      const [x,y]=project(p,road.height??height(...p)+.013)
      if(x<0||y<0||x>w||y>h)continue
      const intensity=Math.min(1,(.5+.5*Math.sin(t*Math.PI))*mag)
      live.globalAlpha=intensity*(road.height?.86:.72)
      shine(x,y,(road.height?4.4:3.7)*Math.sqrt(mag),i%3===0?1:i%5===0?2:0)
    }
    for(const [x,z,alt]of city.beacons){
      const [px,py]=project([x,z],alt)
      live.globalAlpha=.45+.25*Math.sin(now*3.1+x)
      shine(px,py,4.5*mag,alt>.7?2:0)
    }
    live.globalCompositeOperation='source-over'
    for(const pin of pins){
      if(!pin.active)continue
      const t=(now*.56)%1
      const {x,y,color}=pin
      live.globalAlpha=.20
      circle(live,x,y,14,color)
      live.globalAlpha=.65*(1-t)
      circle(live,x,y,11+18*t,color,1.6)
    }
    live.globalAlpha=1
    vehicleHits=[]
    for(const trip of trips){
      const position=geometry.onTrip(trip,time)
      if(!position)continue
      const xy=project(position.p)
      const [x,y]=xy
      if(x<0 || y<0 || x>w || y>h)continue
      const bus=trip.mode==='bus',active=pinned.has(trip.id)||trip.shuttle
      const target=trip.id==='2096728'&&isAlert()&&scenario.type==='delay'
      const color=target?red:bus?amber:aqua
      live.globalAlpha=active?1:.86
      if(active)shine(x,y,18,bus?0:target?2:3)
      vehicle(live,xy,project(position.q),bus,active,color)
      vehicleHits.push({trip,x,y})
    }
    live.globalAlpha=1
    const p=track()
    person.hidden=!p
    if(p){
      const [x,y]=project(p)
      if(x<0 || y<0 || x>w || y>h){person.hidden=true;return}
      circle(live,x,y,9,'#081524')
      circle(live,x,y,6,'#f8fbff')
      circle(live,x,y,3.8,'#207f98')
      person.textContent=rider.name
      person.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-100%)'
    }
  }
  function loop(ms){
    frame=requestAnimationFrame(loop)
    if(document.hidden)return
    const elapsed=Math.min((ms-prev)/1000,.075)
    if(follow && rider){
      const p=track()
      target.x=p[0];target.z=p[1]
    }
    let moving=false
    const rate=reduce?1:1-Math.exp(-elapsed*7.7)
    for(const key of Object.keys(target)){
      const d=target[key]-view[key]
      if(Math.abs(d)>.00018){
        moving=true
        view[key]+=d*rate
      }else view[key]=target[key]
    }
    if(dirty||moving)redraw()
    if(dirty||moving||ms-lastMotion>1000/33){
      animate(reduce?1:ms*.001)
      lastMotion=ms
    }
    dirty=false
    prev=ms
  }

  const pointers=new Map()
  const custom=()=>{home=false;follow=false}
  function pan(dx,dy){
    const c=Math.cos(view.angle),s=Math.sin(view.angle)
    const q=target.span/screen.h
    const v=dy/Math.cos(view.pitch)
    target.x=clamp(target.x-(c*dx+s*v)*q,-29,62)
    target.z=clamp(target.z-(-s*dx+c*v)*q,-32,53)
  }
  function zoom(factor,origin){
    custom()
    const span=target.span
    target.span=clamp(span/factor,.9,205)
    if(origin){
      const diff=span/target.span-1
      pan(-(origin[0]-screen.cx)*diff,-(origin[1]-screen.cy)*diff)
    }
  }
  function rotate(angle,delta){
    custom()
    target.angle+=angle
    target.pitch=clamp(target.pitch+delta,.03,1.19)
  }
  const pinch=()=>Math.hypot(...[0,1].map(i=>[...pointers.values()][0][i]-[...pointers.values()][1][i]))
  let dragDistance=0
  root.addEventListener('pointerdown',ev=>{
    dragDistance=0
    if(ev.target.closest('button,a'))return
    root.setPointerCapture(ev.pointerId)
    pointers.set(ev.pointerId,[ev.clientX,ev.clientY])
    root.classList.add('is-dragging')
  })
  root.addEventListener('pointermove',ev=>{
    const a=pointers.get(ev.pointerId)
    if(!a)return
    const dist=pointers.size===2?pinch():0
    const dx=ev.clientX-a[0],dy=ev.clientY-a[1]
    pointers.set(ev.pointerId,[ev.clientX,ev.clientY])
    if(!dx&&!dy)return
    dragDistance+=Math.hypot(dx,dy)
    custom()
    if(dist>1)zoom(pinch()/dist)
    else if(ev.shiftKey || ev.buttons===2)rotate(-dx*.006,dy*.004)
    else pan(dx,dy)
  })
  function release(ev){
    pointers.delete(ev.pointerId)
    if(!pointers.size)root.classList.remove('is-dragging')
  }
  root.addEventListener('pointerup',release)
  root.addEventListener('pointercancel',release)
  root.addEventListener('contextmenu',ev=>ev.preventDefault())
  root.addEventListener('wheel',ev=>{
    ev.preventDefault()
    const rect=root.getBoundingClientRect()
    zoom(Math.exp(-clamp(ev.deltaY,-180,180)*(ev.ctrlKey?.013:.0021)),[ev.clientX-rect.left,ev.clientY-rect.top])
  },{passive:false})
  root.addEventListener('click',ev=>{
    if(ev.target!==root || dragDistance>5)return
    const rect=root.getBoundingClientRect()
    const found=vehicleHits.find(p=>Math.hypot(p.x-ev.clientX+rect.left,p.y-ev.clientY+rect.top)<16)
    if(found){
      const passenger=plan?.riders.find(r=>r[phase]?.some(leg=>leg.tripId===found.trip.id))
      if(passenger)onRider?.(passenger.id)
    }
  })
  root.addEventListener('dblclick',ev=>{
    if(ev.target===root)zoom(1.7,[ev.offsetX,ev.offsetY])
  })

  function reset(){
    home=true
    stationId=rider=riderId=null
    follow=false
    target=initial(screen)
    dirty=true
  }
  frame=requestAnimationFrame(loop)
  return {
    setPlan(next,config,stage='normal'){
      plan=next;scenario=config||plan?.scenario||{}
      phase=stage
      trips=plan?.[phase]?.trips||network.trips
      rider=plan?.riders?.find(r=>r.id===riderId)
      if(!rider)follow=false
      dirty=true
    },
    setTime(minutes){time=minutes;lastMotion=-Infinity},
    focusStation(id){
      stationId=id
      rider=riderId=null
      custom()
      if(stops[id]){
        const [x,z]=stops[id]
        Object.assign(target,{x,z,span:4.2,pitch:.91})
      }
      dirty=true
    },
    focusRider(id){
      stationId=null
      riderId=id
      rider=plan?.riders?.find(r=>r.id===id)
      follow=Boolean(rider)
      if(follow){
        home=false
        Object.assign(target,{span:4.65,pitch:.91})
      }
      dirty=true
    },
    zoom,reset,
    fit(){
      reset()
      home=false
      target={x:22,z:7,span:Math.min(205,Math.max(screen.w<760?175:102,85*screen.h/screen.available)),pitch:.21,angle:.015}
    },
    orbit:radians=>rotate(radians,0),
    tilt:degrees=>rotate(0,degrees*Math.PI/180),
    destroy(){
      cancelAnimationFrame(frame)
      observer.disconnect()
      city.dispose()
      root.remove()
    }
  }
}
