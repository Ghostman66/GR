"""Servidor local con revisión diaria de tarifas mientras permanezca encendido."""
import datetime as dt, json, os, threading
from urllib.request import Request, urlopen
from urllib.parse import parse_qs, urlsplit
from urllib.error import HTTPError
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from update_capufe import ROOT, update, atomic_json

def refresh():
    try: update()
    except Exception as e:
        print('CAPUFE: se conserva el último catálogo. '+str(e))
        atomic_json(ROOT/'data/capufe-status.json',{'ok':False,'lastAttempt':dt.datetime.now(dt.timezone.utc).isoformat(),'error':str(e)})
    try:
        from update_viapass import update as update_vp
        update_vp()
    except Exception as e:print('VíaPass: se conserva el catálogo. '+str(e))
    timer=threading.Timer(86400,refresh); timer.daemon=True; timer.start()

OVERPASS_ENDPOINTS = ('https://overpass.private.coffee/api/interpreter', 'https://overpass-api.de/api/interpreter')

class Handler(SimpleHTTPRequestHandler):
    def send_json(self, status, value):
        body=json.dumps(value,ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type','application/json; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if urlsplit(self.path).path != '/api/overpass':
            self.send_error(404); return
        # Only the local app can request fixed public read-only endpoints.
        host=self.headers.get('Host','').split(':')[0]
        origin=self.headers.get('Origin')
        if host not in ('localhost','127.0.0.1') or (origin and urlsplit(origin).netloc != self.headers.get('Host')):
            self.send_json(403,{'error':'Origen no permitido'}); return
        try:
            length=int(self.headers.get('Content-Length','0'))
            if length <= 0 or length > 200000: raise ValueError('Consulta demasiado grande o vacía')
            body=self.rfile.read(length)
            query=parse_qs(body.decode('utf-8')).get('data',[''])[0]
            if '[out:json]' not in query or len(query)>150000: raise ValueError('Consulta JSON inválida')
        except (ValueError,UnicodeError) as e:
            self.send_json(400,{'error':str(e)}); return
        error='Servicio no disponible'
        for endpoint in OVERPASS_ENDPOINTS:
            try:
                req=Request(endpoint,data=body,headers={'Content-Type':'application/x-www-form-urlencoded','User-Agent':'GeoRisk-SC/61 local-route-analysis'})
                with urlopen(req,timeout=21) as response:
                    data=response.read(16000001)
                    if len(data)>16000000: raise ValueError('Respuesta excede límite')
                    value=json.loads(data)
                    if value.get('remark') or not isinstance(value.get('elements'),list): raise ValueError('Consulta cartográfica incompleta')
                self.send_json(200,value); return
            except Exception as e:
                error=str(e)
        self.send_json(502,{'error':'No respondió la consulta complementaria; se conserva el respaldo local.','detail':error})

    def end_headers(self):
        if self.path.split('?')[0].startswith(('/data/','/js/','/css/','/index.html','/service-worker.js')): self.send_header('Cache-Control','no-store')
        super().end_headers()

if __name__=='__main__':
    os.chdir(ROOT)
    threading.Thread(target=refresh,daemon=True).start()
    print('GeoRisk SC V66: http://localhost:8000 · pulsa Iniciar · revisión CAPUFE al iniciar y cada 24 h')
    ThreadingHTTPServer(('127.0.0.1',8000),Handler).serve_forever()
