# exception_logger.py
import os
import traceback
from datetime import datetime
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv()

# Simple, module-level connection (reads env)
mongo_client = MongoClient(os.getenv("MONGO_URI"))
admin_db = mongo_client[os.getenv("DATABASE_NAME")]
ExceptionLogs = admin_db["exception_logs"]


def _extract_request_payload(req_or_body):
    """
    Build a request payload suitable for logging.

    - If given a Flask `request`:
        * capture query params
        * if multipart/form-data: capture form fields and file metadata (no binary)
        * else: capture JSON body if available
        * No route params are captured.
        * If no JSON/FormData body, body := {}
    - If given a dict: return as-is.
    - Otherwise: return empty dict.
    """
    if isinstance(req_or_body, dict):
        return req_or_body

    payload = {}
    try:
        # Querystring (?a=1&b=2)
        if hasattr(req_or_body, "args"):
            payload["query"] = req_or_body.args.to_dict(flat=True)

        content_type = getattr(req_or_body, "content_type", "") or ""
        body_data = None

        if "multipart/form-data" in content_type:
            # Form fields (preserve multi-values as lists)
            form_data = {}
            if hasattr(req_or_body, "form"):
                for k in req_or_body.form.keys():
                    vals = req_or_body.form.getlist(k)
                    form_data[k] = vals if len(vals) > 1 else (vals[0] if vals else "")
            body_data = form_data

            # File metadata only (no binary reads)
            if hasattr(req_or_body, "files"):
                files_meta = []
                for field, fs in req_or_body.files.items():
                    files_meta.append({
                        "field": field,
                        "filename": getattr(fs, "filename", None),
                        "mimetype": getattr(fs, "mimetype", None),
                        "content_type": getattr(fs, "content_type", None),
                    })
                if files_meta:
                    payload["files"] = files_meta
        else:
            # Non-multipart: try JSON (no error if not JSON)
            if hasattr(req_or_body, "get_json"):
                body_data = req_or_body.get_json(silent=True)

        # Put body in one place; if nothing, store empty object
        if isinstance(body_data, dict) and body_data:
            payload["body"] = body_data
        else:
            payload["body"] = {}

    except Exception:
        # Never let extraction errors block exception logging
        pass

    return payload


def log_exception(*, url, request, func, client_email="", admin_id=None, plan=None, error=None, portal="Client"):
    """
    Logs an exception into DB (exception_logs collection)
    Parameters match your Node version for parity.

    `request` can be:
      - Flask `request` (preferred): captures FormData fields + file metadata + query.
      - dict: stored as-is.
      - others: ignored (stored as empty payload).
    """
    # Make a readable error string (stack if Exception, else str)
    if isinstance(error, BaseException):
        err_text = "".join(traceback.format_exception(type(error), error, error.__traceback__))
    else:
        err_text = str(error)

    request_payload = _extract_request_payload(request)

    doc = {
        "portal": portal,                 # default: "Client"
        "url": url,                       # API endpoint
        "request": request_payload or {}, # request payload (FormData/JSON/query)
        "func": func,                     # function/message
        "clientEmail": client_email,      # optional
        "adminId": admin_id,              # optional
        "plan": plan,                     # optional
        "error": err_text,                # detailed exception
        "timestamp": datetime.utcnow()    # UTC timestamp
    }

    try:
        ExceptionLogs.insert_one(doc)
    except Exception as e:
        # Keep it simple: just print if logging fails
        print("❌ Failed to log exception:", e)
