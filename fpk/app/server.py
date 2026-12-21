#!/usr/bin/env python3
# 年度计划日历 服务端：静态文件托管 + /api/data 共享数据接口。
# 日历数据统一落盘在应用数据目录 var/data.json，浏览器/手机各端读写同一份，
# 解决 localStorage 按"设备+浏览器"隔离导致的数据不同步问题。
#
# 同步协议（免疫设备时钟偏差）：
#   每个分区（notes/period/birthday）由服务器分配单调递增 seq；
#   客户端按 seq 判断新旧，POST 返回各分区新 seq。
# 带 CORS 响应头与 OPTIONS 预检：APK 端（file:// 来源）配置服务器地址后可跨源访问。
import json
import os
import sys
import threading
import time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

APPDEST = os.environ.get('TRIM_APPDEST', '/var/apps/web-calendar/target')
PKGVAR = os.environ.get('TRIM_PKGVAR', '/var/apps/web-calendar/var')
# 网页目录：优先 TRIM_WWW（Docker 部署用），默认 fpk 安装后的 target/www
WWWDIR = os.environ.get('TRIM_WWW') or os.path.join(APPDEST, 'www')
DATA_FILE = os.path.join(PKGVAR, 'data.json')
PORT = int(os.environ.get('TRIM_SERVICE_PORT') or (sys.argv[1] if len(sys.argv) > 1 else 8080))
MAX_BODY = 64 * 1024 * 1024  # 请求体上限 64MB（记事含照片 dataURL，整包同步体积较大）

LOCK = threading.Lock()


def normalize(state):
    # 兼容旧数据文件：{data} 或 {sections:{ts,data}} → 统一为 {sections:{name:{seq,ts,ver,data}}}
    if not isinstance(state, dict):
        return None
    secs = {}
    if isinstance(state.get('sections'), dict):
        for name, s in state['sections'].items():
            if isinstance(s, dict) and 'data' in s:
                secs[name] = {
                    'seq': int(s.get('seq') or 1),
                    'ts': int(s.get('ts') or 0),
                    'ver': str(s.get('ver') or ''),
                    'data': s.get('data')
                }
    elif isinstance(state.get('data'), dict):
        secs['notes'] = {
            'seq': 1,
            'ts': int(state.get('ts') or 0),
            'ver': str(state.get('ver') or ''),
            'data': state['data']
        }
    if not secs:
        return None
    return {'app': 'web-calendar', 'sections': secs}


def load_state():
    try:
        with open(DATA_FILE, 'r', encoding='utf-8') as f:
            state = normalize(json.load(f))
        if state:
            return state
    except Exception:
        pass
    return {'app': 'web-calendar', 'sections': {}}


def save_state(state):
    os.makedirs(PKGVAR, exist_ok=True)
    tmp = DATA_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(state, f, ensure_ascii=False)
    os.replace(tmp, DATA_FILE)  # 原子替换，避免写一半被读到


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WWWDIR, **kwargs)

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        # CORS：允许 APK（file:// 来源 origin=null）与局域网内跨源页面访问
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))

    def send_json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        # 预检请求：跨源 POST application/json 前浏览器/WebView 会先发 OPTIONS
        self.send_response(204)
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '86400')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        if self.path.split('?')[0] == '/api/data':
            with LOCK:
                state = load_state()
            return self.send_json(200, state)
        return super().do_GET()

    def do_POST(self):
        if self.path.split('?')[0] != '/api/data':
            self.send_error(404)
            return
        length = int(self.headers.get('Content-Length') or 0)
        if length <= 0 or length > MAX_BODY:
            return self.send_json(400, {'ok': False, 'err': 'bad body size'})
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode('utf-8'))
            sections = payload.get('sections')
            if not isinstance(sections, dict):
                # 兼容旧客户端：{data} 视为 notes 分区
                if isinstance(payload.get('data'), dict):
                    sections = {'notes': {'ver': payload.get('ver'), 'data': payload['data']}}
                else:
                    raise ValueError('sections must be an object')
            clean = {}
            for name, s in sections.items():
                if isinstance(s, dict) and 'data' in s:
                    clean[str(name)] = {'ver': s.get('ver'), 'data': s.get('data')}
            if not clean:
                raise ValueError('no valid section')
        except Exception as e:
            return self.send_json(400, {'ok': False, 'err': str(e)})
        now = int(time.time() * 1000)
        with LOCK:
            state = load_state()
            seqs = {}
            for name, s in clean.items():
                prev = state['sections'].get(name, {})
                seq = int(prev.get('seq') or 0) + 1  # 服务器分配单调递增序号
                state['sections'][name] = {
                    'seq': seq,
                    'ts': now,
                    'ver': str(s.get('ver') or prev.get('ver') or ''),
                    'data': s.get('data')
                }
                seqs[name] = seq
            save_state(state)
        return self.send_json(200, {'ok': True, 'seqs': seqs})


if __name__ == '__main__':
    os.makedirs(PKGVAR, exist_ok=True)
    httpd = ThreadingHTTPServer(('0.0.0.0', PORT), Handler)
    print('serving %s on port %d, data file: %s' % (WWWDIR, PORT, DATA_FILE), flush=True)
    httpd.serve_forever()
