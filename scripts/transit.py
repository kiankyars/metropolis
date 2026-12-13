#!/usr/bin/env python3
"""Reproduce the Nov. 15 replay from the published sources or two archived files.

Usage: python3 scripts/transit.py [google_transit.zip date-hour-soo-dest-2025.csv.gz]
The committed transit.json is sufficient to run and validate the application.
"""
import csv
import gzip
import hashlib
import io
import json
import sys
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

GTFS = 'https://www.bart.gov/dev/schedules/google_transit.zip'
DEMAND = 'https://afcweb.bart.gov/ridership/origin-destination/date-hour-soo-dest-2025.csv.gz'
OUTPUT = Path(__file__).resolve().parents[1] / 'public/data/transit.json'


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Metropolis transit simulator)'})
    with urllib.request.urlopen(request, timeout=60) as resp:
        return resp.read()


def minutes(t):
    h, m, s = map(int, t.split(':'))
    assert s == 0, t
    return h * 60 + m


def digest(data):
    return hashlib.sha256(data).hexdigest()


def extract(feed):
    archive = zipfile.ZipFile(io.BytesIO(feed))

    def read_table(name):
        with archive.open(name + '.txt') as f:
            return list(csv.DictReader(io.TextIOWrapper(f, 'utf-8-sig')))

    stops = {s['stop_id']: s for s in read_table('stops')}
    stations = [dict(id=i, name=s['stop_name'], lat=float(s['stop_lat']), lon=float(s['stop_lon']))
                for i, s in stops.items() if s['location_type'] == '1']
    trips = read_table('trips')
    calls = defaultdict(list)
    for c in read_table('stop_times'):
        calls[c['trip_id']].append(c)
    for run in calls.values():
        run.sort(key=lambda c: int(c['stop_sequence']))

    def stop_ids(run):
        return [stops[c['stop_id']]['parent_station'] or c['stop_id'] for c in run]

    shapes = defaultdict(list)
    for point in read_table('shapes'):
        shapes[point['shape_id']].append(point)
    lines = []
    routes = {r['route_id']: r for r in read_table('routes')}
    for shape in ['001C_shp', '003C_shp', '005A_shp', '007A_shp', '011A_shp', '019_shp']:
        run = max((t for t in trips if t['shape_id'] == shape), key=lambda t: len(calls[t['trip_id']]))
        route = routes[run['route_id']]
        pts = sorted(shapes[shape], key=lambda p: int(p['shape_pt_sequence']))
        path = [[round(float(p['shape_pt_lon']), 6), round(float(p['shape_pt_lat']), 6)] for p in pts]
        name = route['route_short_name'].split('-')[0]
        lines.append(dict(id=name.lower(), name=name, color='#' + route['route_color'],
                          stations=list(dict.fromkeys(stop_ids(calls[run['trip_id']]))), path=path,
                          suspended=name == 'Green'))
    bridge = ['24TH', 'GLEN', 'BALB', 'DALY']
    lines.append(dict(id='bridge', name='Bus bridge', color='#FFA64D', stations=bridge,
                      path=[[float(stops[i]['stop_lon']), float(stops[i]['stop_lat'])] for i in bridge]))

    day = '20261115'
    services = {r['service_id'] for r in read_table('calendar')
                if r['start_date'] <= day <= r['end_date'] and r['sunday'] == '1'}
    for row in read_table('calendar_dates'):
        if row['date'] == day:
            (services.add if row['exception_type'] == '1' else services.discard)(row['service_id'])

    schedule = []
    platforms = set()
    for trip in trips:
        if trip['service_id'] not in services:
            continue
        route = routes[trip['route_id']]
        run = calls[trip['trip_id']]
        platform_ids = [c['stop_id'] for c in run]
        platforms.update(platform_ids)
        bus = route['route_type'] == '3'
        schedule.append(dict(id=trip['trip_id'], routeId=trip['route_id'], mode='bus' if bus else 'train',
                             line='bridge' if bus else route['route_short_name'].split('-')[0].lower(),
                             stops=stop_ids(run), platforms=platform_ids, direction=int(trip['direction_id']),
                             arrivals=[minutes(c['arrival_time']) for c in run],
                             departures=[minutes(c['departure_time']) for c in run]))
    assert sum(t['mode'] == 'bus' for t in schedule) == 407, 'Use the November 15, 2026 archive'
    assert all(t['stops'] for t in schedule)
    return dict(date=day, stations=stations, lines=lines, trips=schedule,
                platforms=[dict(id=i, station=stops[i]['parent_station'], code=stops[i]['platform_code'],
                                lat=float(stops[i]['stop_lat']), lon=float(stops[i]['stop_lon']))
                           for i in sorted(platforms)],
                routes=[dict(id=i, name=r['route_short_name'], description=r['route_long_name'],
                             color='#' + r['route_color'], type=int(r['route_type'])) for i, r in routes.items()
                        if any(t['routeId'] == i for t in schedule)],
                sources=dict(gtfs=GTFS, gtfsSha256=digest(feed), services=sorted(services)))


def add_demand(network, data):
    stations = {s['id']: i for i, s in enumerate(network['stations'])}
    groups = []
    for line in gzip.GzipFile(fileobj=io.BytesIO(data)):
        if not line.startswith((b'2025-11-16,', b'2025-11-17,')):
            continue
        d, h, origin, dest, n = line.decode().strip().split(',')
        hour = int(h) + (24 if d == '2025-11-17' else 0)
        if 8 <= hour <= 26 and origin != dest and int(n) > 0:
            groups.append([stations[origin], stations[dest], hour, int(n)])
    assert groups
    network['demand'] = groups
    network['sources'].update(demand=DEMAND, demandSha256=digest(data), demandDate='20251116',
                              demandCount=sum(row[3] for row in groups))


if __name__ == '__main__':
    gtfs, od = ([Path(p).read_bytes() for p in sys.argv[1:]] if len(sys.argv) > 1
                else [fetch(GTFS), fetch(DEMAND)])
    expected = ('4615d50a164acc8e6e99fee42b74ffd9663e9db40aa9cdb7c556d62a9beefd05',
                'b948a8c133d239c6d549e3e9158c43c95f81c60ee12aaa35e5d8cc2ee76eb226')
    if (digest(gtfs), digest(od)) != expected:
        raise SystemExit('Source archives have changed. Use the matching archived files or the committed replay.')
    network = extract(gtfs)
    add_demand(network, od)
    OUTPUT.parent.mkdir(exist_ok=True, parents=True)
    OUTPUT.write_text(json.dumps(network, separators=(',', ':')) + '\n')
    print(OUTPUT, len(network['stations']), len(network['trips']), network['sources'])
