import json
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent
APPS = json.loads((ROOT / "showcase.json").read_text(encoding="utf-8"))
STOP_WORDS = {"a", "an", "app", "for", "i", "me", "my", "please", "the", "to", "want"}


class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        if url.path != "/api/apps":
            return super().do_GET()

        query = parse_qs(url.query).get("q", [""])[0].casefold()
        terms = set(re.findall(r"\w+", query)) - STOP_WORDS
        matches = [
            app for app in APPS
            if all(term in " ".join(app[key] for key in (
                "name", "description", "prompt"
            )).casefold() for term in terms)
        ]
        body = json.dumps({"apps": matches}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    handler = partial(Handler, directory=ROOT / "dist")
    with ThreadingHTTPServer(("127.0.0.1", 8765), handler) as server:
        print("http://127.0.0.1:8765", flush=True)
        server.serve_forever()
