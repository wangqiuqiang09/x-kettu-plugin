import base64
import http.client
import json
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urlsplit

local = threading.local()
output = threading.Lock()


def fetch(job):
    reply = {"id": job["id"]}
    try:
        url = urlsplit(job["url"])
        if url.hostname != "hacker-news.firebaseio.com" or url.scheme != "https":
            raise ValueError("unexpected host")
        if job["offline"]:
            connection = http.client.HTTPSConnection("127.0.0.1", 1, timeout=2)
            connection.set_tunnel(url.hostname)
        else:
            if not hasattr(local, "connection"):
                local.connection = http.client.HTTPSConnection(url.hostname, timeout=12)
            connection = local.connection
        connection.request("GET", url.path)
        response = connection.getresponse()
        reply.update(status=response.status, retry=response.getheader("Retry-After"),
                     parts=[base64.b64encode(response.read()).decode()])
    except Exception as error:
        if hasattr(local, "connection"):
            local.connection.close()
        reply["error"] = str(error)
    with output:
        print(json.dumps(reply), flush=True)


with ThreadPoolExecutor(max_workers=4) as pool:
    for line in sys.stdin:
        pool.submit(fetch, json.loads(line))
