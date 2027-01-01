"""CloudWatch Logs 흉내. 받은 줄을 /tmp/cw/<스트림 이름> 에 쌓는다.  python3 fake_cloudwatch.py <포트>"""
import gzip, json, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
OUT = Path("/tmp/cw"); OUT.mkdir(exist_ok=True)
class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass
    def do_POST(self):
        b = self.rfile.read(int(self.headers["Content-Length"]))
        if self.headers.get("Content-Encoding") == "gzip": b = gzip.decompress(b)
        j = json.loads(b or b"{}")
        if "logEvents" in j:
            with open(OUT / j["logStreamName"], "a") as f: f.writelines(e["message"].rstrip("\n") + "\n" for e in j["logEvents"])
        r = b'{"nextSequenceToken":"1"}'
        self.send_response(200); self.send_header("Content-Type", "application/x-amz-json-1.1"); self.send_header("Content-Length", str(len(r))); self.end_headers(); self.wfile.write(r)
ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
