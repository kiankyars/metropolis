"""Bake the Metropolis map. Use uv run scripts/map_terrain.py to refresh."""
# /// script
# requires-python = ">=3.11"
# dependencies = ["requests", "mapbox-vector-tile", "numpy", "Pillow"]
# ///
import gzip
import struct
import random
from pathlib import Path
from math import hypot
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
from mapbox_vector_tile import decode
from map_tiles import tiles, path, elevtiles, download, REGION, CITY, SF, OAK, SFO

OUT = Path(__file__).resolve().parents[1]/'public'/'maps'
OUT.mkdir(exist_ok=True,parents=True)
ROADS = {'service':22,'minor':68,'tertiary':125,'primary':192,'secondary':154,'trunk':209,'motorway':253}
GREEN = {'grass','wood','forest','national_park','cemetery','park','golf_course','garden','pitch'}

def areas(feature):
    g=feature['geometry']
    if g['type']=='Polygon':
        return [g['coordinates']]
    if g['type']=='MultiPolygon':
        return g['coordinates']
    return []

def lines(feature):
    g=feature['geometry']
    if g['type']=='LineString':
        return [g['coordinates']]
    if g['type']=='MultiLineString':
        return g['coordinates']
    return []

def relief(region):
    z,x,y,w,h=elevtiles(region)
    a=np.zeros((h*256,w*256),np.float32)
    for t in tiles((z,x,y,w,h)):
        i=(t[1]-x)*256
        j=(t[2]-y)*256
        im=np.asarray(Image.open(path(t,'png')),dtype=np.float32)
        a[j:j+256,i:i+256]=im[:,:,0]*256+im[:,:,1]+im[:,:,2]/256-32768
    factor=256/(2**(region[0]-z))
    u=region[1]*factor-x*256
    v=region[2]*factor-y*256
    return Image.fromarray(a).crop((u,v,u+region[3]*factor,v+region[4]*factor))

def render(region,level,name):
    z,x,y,w,h=region
    W=w*level
    H=h*level
    scale=level/4096
    city=z==14
    land=Image.new('L',(W,H),128)
    roads=Image.new('L',(W,H),0)
    dots=Image.new('L',(W,H),0)
    floor=Image.new('L',(W,H),0)
    ld,rd,dd,fd=[ImageDraw.Draw(canvas) for canvas in (land,roads,dots,floor)]
    rnd=random.Random(9741)
    buildings=[]
    paths=[]
    for tile in tiles(region):
        tx=(tile[1]-x)*level
        ty=(tile[2]-y)*level
        geom=decode(path(tile,'pbf').read_bytes(),default_options={'y_coord_down':True})
        def fs(k):
            return geom.get(k,{}).get('features',[])
        def points(seq):
            return [(tx+a*scale,ty+b*scale)for a,b in seq]
        for k in ['landuse','landcover','park','water','transportation']:
            for f in fs(k):
                kind=f['properties'].get('class')
                color=0 if k=='water' else 64 if k=='park' or kind in GREEN else 180 if kind=='industrial' else 128 if kind=='pier' else None
                if color is None or kind in ('swimming_pool','neighbourhood'):continue
                for poly in areas(f):
                    ld.polygon(points(poly[0]),fill=color)
                    for hole in poly[1:]:ld.polygon(points(hole),fill=128)
        for f in sorted(fs('transportation'),key=lambda item:ROADS.get(item['properties'].get('class'),0)):
            kind=f['properties'].get('class')
            width=ROADS.get(kind)
            if not width or f['properties'].get('brunnel')=='tunnel':continue
            if width<55 and not city:continue
            for line in lines(f):
                linepts=points(line)
                if len(linepts)<2:continue
                val=int(width*rnd.uniform(.64,1.0))
                rd.line(linepts,fill=val,width=(3 if width>200 else 2 if width>120 else 1) if city else (2 if width>208 else 1))
                length=0
                for (u,v),(a,b) in zip(linepts,linepts[1:]):
                    d=hypot(u-a,v-b)
                    length+=d
                    count=int(d*(width+90)/(2900 if city else 3500)+rnd.random())
                    for _ in range(count):
                        r=rnd.random()
                        dd.point((u+(a-u)*r,v+(b-v)*r),fill=rnd.randrange(40,255))
                if city and length>48 and width>140:
                    paths.append([(round(tx/scale+u),round(ty/scale+v))for u,v in line])
        if not city:continue
        for f in fs('building'):
            props=f['properties']
            height=props.get('render_height',4)
            if height<2 or props.get('hide_3d'):continue
            base=props.get('render_min_height',0)
            for poly in areas(f):
                wall=list(dict.fromkeys(map(tuple,poly[0])))
                if len(wall)<3:continue
                roof=points(wall)
                fd.polygon(roof,fill=rnd.randint(22,130))
                if height<8 and rnd.random()>.085:continue
                if name!="sf" and height<12:continue
                coords=[(round(tx/scale+u),round(ty/scale+v)) for u,v in wall]
                if min(a for a,b in wall)<-63 or min(b for a,b in wall)<-63:continue
                if max(a for a,b in wall)>4159 or max(b for a,b in wall)>4159:
                    if height<28:continue
                if height<12 and rnd.random()>.36:continue
                area=abs(sum(a*v-b*u for (a,b),(u,v) in zip(wall,wall[1:]+wall[:1])))/2
                if area<150 or (height<14 and area<540):continue
                buildings.append((round(height),round(base),coords))

    print(name,len(buildings),'buildings',len(paths),'routes')
    if city:
        def pack(rows,tag):
            data=bytearray()
            for nums,coords in rows:
                if len(coords)>65535:continue
                data.extend(struct.pack('<'+'H'*(len(nums)+1),len(coords),*nums))
                for a,b in coords:data.extend(struct.pack('<HH',a+256,b+256))
            (OUT/f'{name}-{tag}.gz').write_bytes(gzip.compress(data,mtime=0))
        pack([((h,b),coords)for h,b,coords in buildings],'blocks')
        rnd.shuffle(paths)
        pack([((),coords)for coords in paths[:1100]],'traffic')
    dem=relief(region)
    mask=land.resize(dem.size)
    # Height in metres. The 8-bit relief layer suffices for the coastal hills.
    elev=np.where(np.asarray(mask)>40,np.maximum(0,np.asarray(dem)),0)
    Image.fromarray(np.clip(elev,0,255).astype('uint8')).filter(ImageFilter.GaussianBlur(.8)).save(OUT/f'{name}-dem.png')
    hill=np.asarray(dem.resize((W,H),Image.Resampling.BILINEAR))
    dy,dx=np.gradient(hill)
    light=np.clip((dx*.6+dy)*(2.8 if city else .35 if z==12 else .18),-7,13)
    del dx,dy,hill
    rng=np.random.default_rng(101)
    grain=rng.standard_normal((H,W),dtype=np.float32)
    px=np.asarray(land)
    shore=np.asarray(land.filter(ImageFilter.GaussianBlur(7 if city else 3))).astype(np.float32)/128
    def blur(image,radius):
        return np.asarray(image.filter(ImageFilter.GaussianBlur(radius)),dtype=np.float32)/255
    major=np.asarray(roads,dtype=np.float32)/255
    street=blur(roads,1)
    local=blur(roads,5 if city else 2)
    glow=blur(roads,30 if city else 9)
    bulbs=np.asarray(dots,dtype=np.float32)/255
    bulbs+=blur(dots,1.6)*5
    lamps=blur(dots,8 if city else 3)
    structure=np.asarray(floor,dtype=np.float32)/255
    glow+=lamps
    brightness = 1.0 if city else .52 if z==12 else .50
    rgb=np.zeros((H,W,3),dtype=np.uint8)
    for channel,(bg,sea,seaGlow,g,roof,r,s,l,gl,bulb) in enumerate([
            (17,5,14,7,28,56,51,70,79,222),
            (27,15,36,21,34,52,50,48,46,157),
            (40,27,48,25,38,52,48,26,33,95)]):
        landV=bg+light+grain*2+np.where(px==64,g-bg,0)+structure*roof
        water=sea+shore*seaGlow+grain*(1.1+3*shore)
        c=np.where(px==0,water,landV)
        c+=brightness*(major*r+street*s+local*l+glow*gl+bulbs*bulb)
        c+=np.where((px!=0)&(shore<.9),(1-shore)*seaGlow,0)
        rgb[:,:,channel]=np.clip(c,0,255)
    Image.fromarray(rgb).save(OUT/f'{name}.webp',quality=86 if city else 83,method=4)
    print(name,'ready')

if __name__=='__main__':
    download()
    for area,res,name in [(SF,512,'sf'),(CITY,384,'city'),(REGION,300,'region'),(OAK,384,'oak'),(SFO,384,'sfo')]:
        render(area,res,name)
