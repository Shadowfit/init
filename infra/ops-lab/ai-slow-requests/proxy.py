"""ai-nginx 와 AI 사이. 요청을 AI 에 그대로 넘기고 답만 /ctl/delay 초만큼 늦춘다. AI 의 이름(shadowfit-ai)을 대신 쓴다."""
import http.client
import os
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        delay = float(open("/ctl/delay").read() or 0)
        time.sleep(delay)
        try:
            c = http.client.HTTPConnection(os.environ["AI"], 8000, timeout=10)
            c.request("POST", self.path, body, {"Content-Type": "application/json"})
            r = c.getresponse()
            code, out = r.status, r.read()
        except OSError:
            code, out = 502, b""
        self.send_response(code)
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, *_):
        pass


ThreadingHTTPServer(("", 8000), H).serve_forever()
