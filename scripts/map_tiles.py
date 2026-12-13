from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import requests,time

TILES = 'https://tiles.openfreemap.org/planet/20261122_124456_pt/{z}/{x}/{y}.pbf'
TERRAIN = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
CACHE = Path('/tmp/metrotiles')
CACHE.mkdir(exist_ok=True,parents=True)
# z, top-left tile, width and height
REGION = 11, 324, 788, 10, 10
CITY = 12, 653, 1580, 6, 8
SF = 14, 2616, 6330, 8, 8
OAK = 14, 2625, 6327, 5, 6
SFO = 14, 2617, 6337, 7, 8

def tiles(area):
    z,x,y,w,h=area
    for i in range(w):
        for j in range(h):
            yield z,x+i,y+j

def elevtiles(area):
    z,x,y,w,h=area
    off=2 if z==14 else 1
    return (z-off,x>>off,y>>off,((x+w-1)>>off)-(x>>off)+1,((y+h-1)>>off)-(y>>off)+1)

def path(tile,ext):
    return CACHE/('_'.join(map(str,tile))+'.'+ext)

def fetch(p):
    tile,kind=p
    file=path(tile,kind)
    if file.exists():return 0
    z,x,y=tile
    url=(TILES if kind=='pbf' else TERRAIN).format(x=x,y=y,z=z)
    for attempt in range(3):
        try:
            r=requests.get(url,headers={'User-Agent':'MetropolisSF-BART/1.0 (Vercel transit hackathon)'},timeout=12)
            r.raise_for_status()
            file.write_bytes(r.content)
            return int(r.headers.get('content-length',len(r.content)))
        except Exception as error:
            print('Retry',url,error)
            time.sleep(2+attempt)
    return None

def download():
    with ThreadPoolExecutor(4) as pool:
        for region in [SF,OAK,SFO,CITY,REGION]:
            for typ in ['pbf','png']:
                results=list(pool.map(fetch,[(t,typ)for t in tiles(region if typ=='pbf'else elevtiles(region))]))
                print(region,typ,sum(x or 0 for x in results),'bytes fetched.',results.count(None),'missing.')

if __name__=='__main__':download()
