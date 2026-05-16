import time
from collections import deque
from flask import request, jsonify
import os

# Settings
PER_SECOND_LIMIT = 10
BURST_LIMIT = 10
BURST_WINDOW = 10  # seconds
BLOCK_DURATION = os.getenv("BLOCK_DURATION")  # 30 minutes in seconds

# In-memory stores
request_logs = {}   # { ip: deque([t1, t2, ...]) }
blocked_ips = {}    # { ip: block_until_time }

SAFE_METHODS = {"OPTIONS", "HEAD"}
SAFE_PATHS_PREFIX = ("/static/", "/assets/", "/favicon.ico")

def _get_client_ip():
    """Use X-Forwarded-For iff you're behind a trusted proxy (Nginx, Cloudflare)."""
    xff = request.headers.get("X-Forwarded-For")
    if xff:
        # left-most is the original client
        return xff.split(",")[0].strip()
    return request.remote_addr or "unknown"

def _is_cors_preflight():
    # A real CORS preflight is OPTIONS + these headers present
    return (
        request.method == "OPTIONS"
        and "Origin" in request.headers
        and "Access-Control-Request-Method" in request.headers
    )

def rate_limiter_middleware():
    def middleware():
        ip = _get_client_ip()
        now = time.time()

        # Skip preflight/HEAD/static entirely (do not count them)
        if request.method in SAFE_METHODS or _is_cors_preflight() \
           or request.path.startswith(SAFE_PATHS_PREFIX):
            return  # allow through, don't log

        # If you're serving CORS, make sure a separate CORS handler returns the headers
        # (e.g., flask-cors) — this limiter should not block preflights.

        # Check block list
        block_until = blocked_ips.get(ip)
        if block_until and now < block_until:
            return jsonify({
                "message": "Too many requests. Try again after 30 minutes."
            }), 429
        elif block_until and now >= block_until:
            del blocked_ips[ip]

        # Get and prune log window
        logs = request_logs.get(ip)
        if logs is None:
            logs = deque()
            request_logs[ip] = logs

        while logs and (now - logs[0] > BURST_WINDOW):
            logs.popleft()

        # Rule 1: Per-second limit (compare with last real request only)
        if logs and (now - logs[-1] < 1.0):
            blocked_ips[ip] = now + BLOCK_DURATION
            return jsonify({
                "message": "Only 1 request per second allowed. You are blocked for 30 minutes."
            }), 429

        # Rule 2: Burst limit
        if len(logs) >= BURST_LIMIT:
            blocked_ips[ip] = now + BLOCK_DURATION
            return jsonify({
                "message": "Too many requests in 10 seconds. You are blocked for 30 minutes."
            }), 429

        # Log current request
        logs.append(now)

        # Let the request proceed
        return  # important: return None in Flask before_request

    return middleware
