from flask import Flask, request, jsonify
from fastapi import APIRouter, File, UploadFile, Form, Request
from fastapi.responses import JSONResponse
from elasticsearch import Elasticsearch
import pandas as pd, os, time, uuid
from boto3.session import Session
from pymongo import MongoClient
from utils.build_elastic_query import build_elastic_query
from utils.build_elastic_query_company import build_elastic_query_company
from utils.rateLimitMiddleware import rate_limiter_middleware
from utils.exception_logger import log_exception
import urllib3
import jwt
import math
import os, io, csv, time, json
from flask_cors import CORS
from bson import ObjectId
import tempfile
import json
from datetime import datetime, timezone
from dotenv import load_dotenv




# ⚠️ Disable self-signed cert warnings
urllib3.disable_warnings()
load_dotenv()

app = Flask(__name__)
origins = [o for o in [
    os.getenv("PURIFY_BASE"),
    os.getenv("PURIFY_CLIENT"),
    os.getenv("PURIFY_CLIENT_LOCAL"),
] if o]  # filter out None/empty

CORS(app, supports_credentials=True, origins=origins)

# 🔌 Elasticsearch
es = Elasticsearch(
    os.getenv("ELASTIC_SEARCH_CONTAINER"),
    basic_auth=(os.getenv("ELASTIC_SEARCH_USERNAME"), os.getenv("ELASTIC_SEARCH_PASSWORD")),
    verify_certs=False
)

POEPLE_INDEX = os.getenv("POEPLE_INDEX")
COMPANY_INDEX = os.getenv("COMPANY_INDEX")
PAGE_SIZE = 25

# 🧩 MongoDB
mongo_client = MongoClient(os.getenv("MONGO_URI"))
admin_db = mongo_client[os.getenv("DATABASE_NAME")]
view_leads_collection = admin_db["viewleads"]
User = admin_db["users"]
EnrichmentHistory = admin_db["enrichmenthistories"]
totalCredits = admin_db["totalcredits"]
Teams = admin_db["teams"]
session = Session()
s3 = session.client(
    "s3",
    aws_access_key_id= os.getenv("AWS_ACCESS_KEY_ID"),
    aws_secret_access_key= os.getenv("AWS_SECRET_ACCESS_KEY"),
    endpoint_url= os.getenv("ENDPOINT_URL")
)
jwt_secret = os.getenv("JWT_SECRET")

CSV_HEADERS = [
   ("Company Name", "company_name"),
    ("Company Website", "company_domain"),
    ("Company Industry", "industry"),
    ("Company Founded", "year_found"),
    ("LinkedIn URL", "linked_URL"),
    ("Facebook URL", "facebook_url"),
    ("Twitter URL", "twitter_url"),
    ("Location", "location"),
    ("Country", "country"),
    ("Company Size", "size_range"),
    ("Number of Employees", "size"),
    ("Technologies", "technologies"),
    ("Number of Retail Locations", "number_of_retail_locations"),
    ("Total Funding", "total_funding"),
    ("Latest Funding Amount", "latest_funding_amount"),
    ("Last Funding Raised At", "last_raised_at"),
    ("Annual Revenue", "annual_revenue"),
    ("Phone", "phone"),
]

CSV_HEADERS_PEOPLE = [
    ("First Name", "first_name"),
    ("Last Name", "last_name"),
    ("Full Name", "full_name"),
    ("Job Title", "job_title"),
    ("Company Name", "company_name"),
    ("Company Industry", "company_industry"),
    ("Company Website", "company_website"),
    ("Company Size", "company_size"),
    ("Region", "region"),
    ("Linkedin Url", "linkedin_url"),
    ("Company Linkedin Url", "company_linkedin_url"),
    ("Company Location Name", "company_location_name"),
    ("Company Location Region", "company_location_region"),
    ("Facebook Url", "facebook_url"),
    ("Twitter Url", "twitter_url"),
    ("Technologies", "technologies"),
    ("Total Funding", "total_funding"),
    ("Latest Funding", "latest_funding"),
    ("Latest Funding Amount", "latest_funding_amount"),
    ("Last Raised At", "last_raised_at"),
    ("Annual Revenue", "annual_revenue"),
    ("Number Of Retail Locations", "number_of_retail_locations"),
    ("Company Logo Url", "company_logo_url"),
    ("Number Of Employees", "number_of_employees"),
    ("Company Founded", "company_founded"),
    ("Company Postal Code", "company_postal_code"),
    ("Account Stage", "account_stage"),
    ("Keywords", "keywords"),
    ("Seo Description", "seo_description"),
    ("Sic Codes", "sic_codes"),
    ("Short Description", "short_description"),
    ("City", "city"),
    ("State", "state"),
    ("Address Filter", "address_filter"),
    ("Address Filter Exact", "address_filter_exact"),
    ("Company Name Exact", "company_name_exact"),
    ("Full Name Exact", "full_name_exact"),
    ("Job Title Exact", "job_title_exact"),
    ("Business Email", "business_email"),
    ("Phone Numbers", "phone_numbers"),
]







    



def is_company_email_unlocked(view_doc, company_id):
    for lead in view_doc.get("companyLeads", []):
        if lead.get("id") == company_id and lead.get("email") == True:
            return True
    return False

def is_company_phone_unlocked(view_doc, company_id):
    print(company_id,'company id')
    for lead in view_doc.get("companyLeads", []):
        if lead.get("id") == company_id and lead.get("phone") == True:
            return True
    return False


@app.before_request
def check_rate_limit():
    # Only apply to this endpoint (function name, not the URL)
    if request.endpoint == "search_people":
        # rate_limiter_middleware() returns a function, so call it
        resp = rate_limiter_middleware()()
        if resp:   # If middleware returned a response, block the request
            return resp


@app.route("/search-people", methods=["GET"])
def search_people():
    try:
        # ✅ 1) Auth & token decoding
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return jsonify({"success": False, "error": "Missing or invalid token"}), 401

        token = auth_header.split(" ")[1]
        try:
            decoded = jwt.decode(token, jwt_secret, algorithms=["HS256"])
        except jwt.ExpiredSignatureError:
            return jsonify({"success": False, "error": "Token expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"success": False, "error": "Invalid token"}), 401

        user_id = decoded.get("id")
        user_doc = User.find_one({"_id": ObjectId(user_id)})
        if not user_doc:
            return jsonify({"success": False, "error": "User not found"}), 404

        plan_name = (user_doc.get("planName") or "").lower()

        # ✅ 2) Determine org scope from ViewLeads (preferred), fallback to user's adminId or self _id
        user_leads = view_leads_collection.find_one(
            {"_id": user_id},
            {"adminId": 1, "peopleLeads": 1}
        )
        people_leads = user_leads.get("peopleLeads", []) if user_leads else []

        org_admin_id = (
            user_leads.get("adminId") if user_leads and user_leads.get("adminId") is not None
            else (user_doc.get("adminId") or user_doc.get("_id"))
        )

        # Normalize admin id
        try:
            admin_oid = org_admin_id if isinstance(org_admin_id, ObjectId) else ObjectId(str(org_admin_id))
        except Exception:
            return jsonify({"success": False, "error": "Invalid admin id on ViewLeads/User"}), 400

        # ✅ 3) ORG-wide unlocked sets for PEOPLE
        unlocked_person_email_ids = set()
        unlocked_person_phone_ids = set()

        # Support both ObjectId and string adminId variants
        admin_match = {"$in": [admin_oid, str(admin_oid)]}

        org_cursor = view_leads_collection.find(
            {"adminId": admin_match},
            {"peopleLeads.id": 1, "peopleLeads.email.unlocked": 1, "peopleLeads.phone.unlocked": 1}
        )
        for vdoc in org_cursor:
            for pl in vdoc.get("peopleLeads", []):
                pid = pl.get("id")
                if not pid:
                    continue
                if bool(pl.get("email", {}).get("unlocked")):
                    unlocked_person_email_ids.add(pid)
                if bool(pl.get("phone", {}).get("unlocked")):
                    unlocked_person_phone_ids.add(pid)

        # ✅ 4) Params, pagination, plan limits
        params = request.args.to_dict()
        exclude_flag = params.pop("exclude", "false").lower() == "true"
        revealed_flag = params.pop("revealed", "false").lower() == "true"
        page = max(1, int(params.pop("page", 1)))

        plan_limits = {
            "starter": 5,
            "basic": 60,
            "professional": 100,
            "enterprise": float("inf"),
            "basic_annual": 60,
            "professional_annual": 100,
            "enterprise_annual": float("inf"),
        }
        max_pages = plan_limits.get(plan_name, 5)
        if page > max_pages:
            return jsonify({
                "success": False,
                "message": f"Your plan allows access up to {max_pages} pages."
            }), 403

        # ✅ 5) ES base query & counts (base totals kept cheap & stable)
        query = build_elastic_query(params)
        total_hits = es.count(index=POEPLE_INDEX, query=query)["count"]  # keep your constant name
        total_pages = math.ceil(total_hits / PAGE_SIZE) if PAGE_SIZE else 0

        # ✅ 6) Helpers & source filter
        FIELDS = [
            "full_name", "job_title", "company_name", "company_industry",
            "business_email", "phone_numbers", "region", "company_location_name",
            "number_of_employees", "annual_revenue", "company_founded", "technologies",
            "company_size", "total_funding", "latest_funding_amount", "last_raised_at",
            "latest_funding", "number_of_retail_locations", "company_website",
            "linkedin_url", "company_linkedin_url", "keywords"
        ]

        def visible_email(doc_id: str, src: dict):
            # Mask unless org-wide email is unlocked
            if doc_id in unlocked_person_email_ids:
                return src.get("business_email", "private & confidential")
            return "private & confidential"

        def visible_phone(doc_id: str, src: dict):
            # Mask unless org-wide phone is unlocked
            if doc_id in unlocked_person_phone_ids:
                return src.get("phone_numbers", "private & confidential")
            return "private & confidential"

        results = []

        # ✅ 7) Deep pagination-safe path for exclude/revealed
        if exclude_flag or revealed_flag:
            revealed_ids = list(unlocked_person_email_ids | unlocked_person_phone_ids)

            if revealed_flag and not revealed_ids:
                return jsonify({
                    "success": True,
                    "current_page": page,
                    "page_size": PAGE_SIZE,
                    "total_hits": 0,
                    "total_pages": 0,
                    "results": []
                }), 200

            # Gate at ES level to avoid Python-side scanning
            bool_q = {"must": [query]}
            if revealed_flag and revealed_ids:
                bool_q.setdefault("filter", []).append({"ids": {"values": revealed_ids}})
            elif exclude_flag and revealed_ids:
                bool_q.setdefault("must_not", []).append({"ids": {"values": revealed_ids}})
            gated_query = {"bool": bool_q}

            page_offset = (page - 1) * PAGE_SIZE
            kept_so_far = 0
            collected = 0
            search_after = None

            pit = es.open_point_in_time(index=POEPLE_INDEX, keep_alive="1m")
            pit_id = pit["id"]
            try:
                sort_clause = [
                    {"annual_revenue": {"order": "asc"}},  # keep your existing primary sort
                    {"_shard_doc": "asc"}                  # stable with PIT; avoids _id fielddata
                ]
                BATCH = min(PAGE_SIZE, 1000)

                while collected < PAGE_SIZE:
                    body = {
                        "size": BATCH,
                        "pit": {"id": pit_id, "keep_alive": "1m"},
                        "sort": sort_clause,
                        "track_total_hits": False,           # faster for deep scans
                        "_source": {"includes": FIELDS},     # slim payload
                        "query": gated_query
                    }
                    if search_after is not None:
                        body["search_after"] = search_after

                    resp = es.search(body=body)
                    hits = resp.get("hits", {}).get("hits", [])
                    if not hits:
                        break

                    pit_id = resp.get("pit_id", pit_id)  # keep PIT alive

                    for hit in hits:
                        if kept_so_far < page_offset:
                            kept_so_far += 1
                            continue
                        if collected >= PAGE_SIZE:
                            break

                        doc = hit.get("_source", {})
                        doc_id = str(hit.get("_id"))

                        results.append({
                            "_id": doc_id,
                            "full_name": doc.get("full_name"),
                            "job_title": doc.get("job_title"),
                            "company_name": doc.get("company_name"),
                            "company_industry": doc.get("company_industry"),
                            "business_email": visible_email(doc_id, doc),
                            "phone_numbers": visible_phone(doc_id, doc),
                            "region": doc.get("region"),
                            "conpany_location_name": doc.get("company_location_name"),
                            "number_of_employees": doc.get("number_of_employees"),
                            "annual_revenue": doc.get("annual_revenue"),
                            "company_founded": doc.get("company_founded"),
                            "technologies": doc.get("technologies"),
                            "company_size": doc.get("company_size"),
                            "total_funding": doc.get("total_funding"),
                            "latest_funding_amount": doc.get("latest_funding_amount"),
                            "last_raised_at": doc.get("last_raised_at"),
                            "latest_funding": doc.get("latest_funding"),
                            "number_of_retail_locations": doc.get("number_of_retail_locations"),
                            "company_website": doc.get("company_website"),
                            "linkedin_url": doc.get("linkedin_url"),
                            "company_linkedin_url": doc.get("company_linkedin_url"),
                            "keywords": doc.get("keywords")
                        })
                        collected += 1

                    search_after = hits[-1]["sort"]

            finally:
                try:
                    es.close_point_in_time(body={"id": pit_id})
                except Exception:
                    pass

        else:
            # ✅ 8) Normal pagination (UI-bounded; fine under 10k)
            from_index = (page - 1) * PAGE_SIZE
            response = es.search(
                index=POEPLE_INDEX,
                query=query,
                from_=from_index,
                size=PAGE_SIZE,
                sort=[{"annual_revenue": {"order": "asc"}}],
                track_total_hits=True,
                _source={"includes": FIELDS}
            )
            hits = response["hits"]["hits"]
            for hit in hits:
                doc = hit["_source"]
                doc_id = str(hit["_id"])

                results.append({
                    "_id": doc_id,
                    "full_name": doc.get("full_name"),
                    "job_title": doc.get("job_title"),
                    "company_name": doc.get("company_name"),
                    "company_industry": doc.get("company_industry"),
                    "business_email": visible_email(doc_id, doc),
                    "phone_numbers": visible_phone(doc_id, doc),
                    "region": doc.get("region"),
                    "conpany_location_name": doc.get("company_location_name"),
                    "number_of_employees": doc.get("number_of_employees"),
                    "annual_revenue": doc.get("annual_revenue"),
                    "company_founded": doc.get("company_founded"),
                    "technologies": doc.get("technologies"),
                    "company_size": doc.get("company_size"),
                    "total_funding": doc.get("total_funding"),
                    "latest_funding_amount": doc.get("latest_funding_amount"),
                    "last_raised_at": doc.get("last_raised_at"),
                    "latest_funding": doc.get("latest_funding"),
                    "number_of_retail_locations": doc.get("number_of_retail_locations"),
                    "company_website": doc.get("company_website"),
                    "linkedin_url": doc.get("linkedin_url"),
                    "company_linkedin_url": doc.get("company_linkedin_url"),
                    "keywords": doc.get("keywords")
                })

        # ✅ 9) Response
        return jsonify({
            "success": True,
            "current_page": page,
            "page_size": PAGE_SIZE,
            "total_hits": total_hits,    # base-query total
            "total_pages": total_pages,  # base-query pages
            "results": results
        }), 200

    except Exception as e:
        print("❌ Error:", str(e))
        log_exception(
        url=request.path,
        request= request,
        func="search people leads",
        client_email=user_doc.get("email", ""),
        admin_id=(user_doc.get("id") if user_doc.get("role") == "admin" else user_doc.get("adminId")) or None,
        plan=user_doc.get("planName"),
        error=  e,
        portal="Client",
)

        return jsonify({"success": False, "error": str(e)}), 500





@app.before_request
def check_rate_limit():
    # Only apply to this endpoint (function name, not the URL)
    if request.endpoint == "search_company":
        # rate_limiter_middleware() returns a function, so call it
        resp = rate_limiter_middleware()()
        if resp:   # If middleware returned a response, block the request
            return resp

@app.route("/search-company", methods=["GET"])
def search_company():
    try:
        # ✅ 1) Auth
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return jsonify({"success": False, "error": "Missing or invalid token"}), 401

        token = auth_header.split(" ")[1]
        try:
            decoded = jwt.decode(token, jwt_secret, algorithms=["HS256"])
        except jwt.ExpiredSignatureError:
            return jsonify({"success": False, "error": "Token expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"success": False, "error": "Invalid token"}), 401

        user_id = decoded.get("id")
        user_doc = User.find_one({"_id": ObjectId(user_id)})
        if not user_doc:
            return jsonify({"success": False, "error": "User not found"}), 404

        plan_name = (user_doc.get("planName") or "").lower()

        # ✅ 2) Determine org scope (adminId) from ViewLeads (preferred), fallback to user's adminId or self _id
        user_leads = view_leads_collection.find_one({"_id": user_id}, {"adminId": 1, "companyLeads": 1})
        user_company_leads = user_leads.get("companyLeads", []) if user_leads else []

        org_admin_id = (
            user_leads.get("adminId") if user_leads and user_leads.get("adminId") is not None
            else (user_doc.get("adminId") or user_doc.get("_id"))
        )
        try:
            if not isinstance(org_admin_id, ObjectId):
                org_admin_id = ObjectId(str(org_admin_id))
        except Exception:
            return jsonify({"success": False, "error": "Invalid admin id on ViewLeads/User"}), 400

        # ✅ 3) Build ORG-WIDE unlocked sets for companies (union across all users in this org)
        unlocked_phone_ids, unlocked_email_ids = set(), set()
        org_cursor = view_leads_collection.find(
            {"adminId": org_admin_id},
            {"companyLeads.id": 1, "companyLeads.phone.unlocked": 1, "companyLeads.email.unlocked": 1}
        )
        for vdoc in org_cursor:
            for cl in vdoc.get("companyLeads", []):
                cid = cl.get("id")
                if not cid:
                    continue
                if bool(cl.get("phone", {}).get("unlocked")):
                    unlocked_phone_ids.add(cid)
                if bool(cl.get("email", {}).get("unlocked")):
                    unlocked_email_ids.add(cid)

        # ✅ 4) Params / plan limits
        params = request.args.to_dict()
        exclude_flag = params.pop("exclude", "false").lower() == "true"
        revealed_flag = params.pop("revealed", "false").lower() == "true"
        page = max(1, int(params.pop("page", 1)))

        plan_limits = {
            "starter": 5,
            "basic": 60,
            "professional": 100,
            "enterprise": float("inf"),
            "basic_annual": 60,
            "professional_annual": 100,
            "enterprise_annual": float("inf"),
        }
        max_pages = plan_limits.get(plan_name, 5)
        if page > max_pages:
            return jsonify({
                "success": False,
                "message": f"Your plan allows access up to {max_pages} pages."
            }), 403

        # ✅ 5) Base ES query & counts (counts for the base query; fast & stable)
        query = build_elastic_query_company(params)
        total_hits = es.count(index=COMPANY_INDEX, query=query)["count"]
        total_pages = math.ceil(total_hits / PAGE_SIZE) if PAGE_SIZE else 0

        # ✅ 6) Helpers & source filter
        FIELDS = [
            "company_name","industry","phone","address_filter","location","number_of_employees",
            "annual_revenue","year_found","technologies","size","total_funding",
            "latest_funding_amount","last_raised_at","latest_funding","number_of_retail_locations",
            "company_domain","country","postal_code","size_range","linked_URL",
            "facebook_url","twitter_url","logo_url","keywords"
        ]

        def visible_phone(doc_id: str, source: dict):
            # Mask unless org-wide phone is unlocked
            if doc_id in unlocked_phone_ids:
                return source.get("phone", "private & confidential")
            return "private & confidential"

        results = []

        # ✅ 7) Deep pagination-safe path for exclude/revealed
        if exclude_flag or revealed_flag:
            revealed_ids = list(unlocked_phone_ids | unlocked_email_ids)

            if revealed_flag and not revealed_ids:
                return jsonify({
                    "success": True,
                    "current_page": page,
                    "page_size": PAGE_SIZE,
                    "total_hits": 0,
                    "total_pages": 0,
                    "results": []
                }), 200

            # Gate the base query at the ES level to avoid Python-side scanning
            bool_q = {"must": [query]}
            if revealed_flag and revealed_ids:
                bool_q.setdefault("filter", []).append({"ids": {"values": revealed_ids}})
            elif exclude_flag and revealed_ids:
                bool_q.setdefault("must_not", []).append({"ids": {"values": revealed_ids}})
            gated_query = {"bool": bool_q}

            page_offset = (page - 1) * PAGE_SIZE
            kept_so_far = 0
            collected = 0
            search_after = None

            pit = es.open_point_in_time(index=COMPANY_INDEX, keep_alive="1m")
            pit_id = pit["id"]
            try:
                sort_clause = [
                    {"annual_revenue": {"order": "asc"}},
                    {"_shard_doc": "asc"}  # stable with PIT; avoids _id fielddata
                ]
                BATCH = min(PAGE_SIZE, 1000)

                while collected < PAGE_SIZE:
                    body = {
                        "size": BATCH,
                        "pit": {"id": pit_id, "keep_alive": "1m"},
                        "sort": sort_clause,
                        "track_total_hits": False,            # faster in deep paths
                        "_source": {"includes": FIELDS},      # slim payload
                        "query": gated_query
                    }
                    if search_after is not None:
                        body["search_after"] = search_after

                    resp = es.search(body=body)
                    hits = resp.get("hits", {}).get("hits", [])
                    if not hits:
                        break

                    pit_id = resp.get("pit_id", pit_id)  # keep PIT fresh

                    for hit in hits:
                        if kept_so_far < page_offset:
                            kept_so_far += 1
                            continue

                        if collected >= PAGE_SIZE:
                            break

                        doc = hit.get("_source", {})
                        doc_id = str(hit.get("_id"))
                        results.append({
                            "_id": doc_id,
                            "company_name": doc.get("company_name"),
                            "industry": doc.get("industry"),
                            "phone": visible_phone(doc_id, doc),
                            "address_filter": doc.get("address_filter"),
                            "location": doc.get("location"),
                            "number_of_employees": doc.get("number_of_employees"),
                            "annual_revenue": doc.get("annual_revenue"),
                            "year_found": doc.get("year_found"),
                            "technologies": doc.get("technologies"),
                            "size": doc.get("size"),
                            "total_funding": doc.get("total_funding"),
                            "latest_funding_amount": doc.get("latest_funding_amount"),
                            "last_raised_at": doc.get("last_raised_at"),
                            "latest_funding": doc.get("latest_funding"),
                            "number_of_retail_locations": doc.get("number_of_retail_locations"),
                            "company_domain": doc.get("company_domain"),
                            "country": doc.get("country"),
                            "postal_code": doc.get("postal_code"),
                            "size_range": doc.get("size_range"),
                            "linked_URL": doc.get("linked_URL"),
                            "facebook_url": doc.get("facebook_url"),
                            "twitter_url": doc.get("twitter_url"),
                            "logo_url": doc.get("logo_url"),
                            "keywords": doc.get("keywords"),
                        })
                        collected += 1

                    search_after = hits[-1]["sort"]

            finally:
                try:
                    es.close_point_in_time(body={"id": pit_id})
                except Exception:
                    pass

        else:
            # ✅ 8) Normal mode: from_ + size (UI-bounded pages; fine under 10k)
            from_index = (page - 1) * PAGE_SIZE
            response = es.search(
                index=COMPANY_INDEX,
                query=query,
                from_=from_index,
                size=PAGE_SIZE,
                sort=[{"annual_revenue": {"order": "asc"}}],
                track_total_hits=True,
                _source={"includes": FIELDS}
            )
            hits = response["hits"]["hits"]
            for hit in hits:
                doc = hit["_source"]
                doc_id = str(hit["_id"])
                results.append({
                    "_id": doc_id,
                    "company_name": doc.get("company_name"),
                    "industry": doc.get("industry"),
                    "phone": visible_phone(doc_id, doc),
                    "address_filter": doc.get("address_filter"),
                    "location": doc.get("location"),
                    "number_of_employees": doc.get("number_of_employees"),
                    "annual_revenue": doc.get("annual_revenue"),
                    "year_found": doc.get("year_found"),
                    "technologies": doc.get("technologies"),
                    "size": doc.get("size"),
                    "total_funding": doc.get("total_funding"),
                    "latest_funding_amount": doc.get("latest_funding_amount"),
                    "last_raised_at": doc.get("last_raised_at"),
                    "latest_funding": doc.get("latest_funding"),
                    "number_of_retail_locations": doc.get("number_of_retail_locations"),
                    "company_domain": doc.get("company_domain"),
                    "country": doc.get("country"),
                    "postal_code": doc.get("postal_code"),
                    "size_range": doc.get("size_range"),
                    "linked_URL": doc.get("linked_URL"),
                    "facebook_url": doc.get("facebook_url"),
                    "twitter_url": doc.get("twitter_url"),
                    "logo_url": doc.get("logo_url"),
                    "keywords": doc.get("keywords"),
                })

        return jsonify({
            "success": True,
            "current_page": page,
            "page_size": PAGE_SIZE,
            "total_hits": total_hits,    # base-query total (cheap & consistent)
            "total_pages": total_pages,  # base-query pages
            "results": results
        }), 200

    except Exception as e:
        print("❌ Error:", str(e))
        log_exception(
        url=request.path,
        request= request,
        func="search company leads",
        client_email=user_doc.get("email", ""),
        admin_id=(user_doc.get("id") if user_doc.get("role") == "admin" else user_doc.get("adminId")) or None,
        plan=user_doc.get("planName"),
        error=  e,
        portal="Client",
)

        return jsonify({"success": False, "error": str(e)}), 500




@app.route("/api/enrichment/company", methods=["POST"])
def enrich_company_data():
    start_time = time.time()

    def normalize(s):
        return str(s).strip().lower()

    def first_str(v):
        if isinstance(v, list):
            return (str(v[0]).strip() if v and v[0] is not None else "")
        return "" if v is None else str(v).strip()

    try:
        # 1) Auth
        auth_header = request.headers.get("Authorization")
        if not auth_header or not auth_header.startswith("Bearer "):
            return jsonify({"success": False, "error": "Missing or invalid token"}), 401

        token = auth_header.split(" ")[1]
        try:
            decoded = jwt.decode(token, jwt_secret, algorithms=["HS256"])
        except jwt.ExpiredSignatureError:
            return jsonify({"success": False, "error": "Token expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"success": False, "error": "Invalid token"}), 401

        user_id = decoded.get("id")
        role = decoded.get("role")

        # 2) User & tenant scope (admin)
        try:
            user_oid = ObjectId(user_id)
        except Exception:
            return jsonify({"success": False, "error": "Invalid user id"}), 400

        user_doc = User.find_one({"_id": user_oid})
        if not user_doc:
            return jsonify({"success": False, "error": "User not found"}), 404

        admin_root_oid = user_doc["_id"] if user_doc.get("role") == "admin" else user_doc.get("adminId")
        if not admin_root_oid:
            return jsonify({"success": False, "error": "Unauthorized: missing admin scope"}), 403

        # IMPORTANT: ViewLeads uses a STRING id
        admin_id_str = str(admin_root_oid)

        # 3) Inputs (multipart form)
        if "file" not in request.files:
            return jsonify({"success": False, "error": "Missing file"}), 400
        file = request.files["file"]

        name = request.form.get("name", "Enrichment")
        enrich_type = request.form.get("type", "company")

        # Optional teamId + membership checks
        team_id_raw = (request.form.get("teamId") or "").strip()
        team_oid = None
        manager_snapshot_oid = None

        if team_id_raw:
            if not ObjectId.is_valid(team_id_raw):
                return jsonify({"success": False, "error": "Invalid teamId"}), 400

            team_oid = ObjectId(team_id_raw)
            team_doc = Teams.find_one(
                {"_id": team_oid, "adminId": admin_root_oid},
                {"adminId": 1, "managerId": 1, "members": 1}
            )
            if not team_doc:
                return jsonify({"success": False, "error": "Team not found"}), 404

            if role == "manager":
                if str(team_doc.get("managerId")) != str(user_oid):
                    return jsonify({"success": False, "error": "You are not the manager of this team"}), 403
            elif role == "member":
                member_ids = [str(m) for m in (team_doc.get("members") or [])]
                if str(user_oid) not in member_ids:
                    return jsonify({"success": False, "error": "You are not a member of this team"}), 403
            manager_snapshot_oid = team_doc.get("managerId")
        else:
            team_oid = None
            if role == "member":
                manager_snapshot_oid = user_doc.get("managerId")

        # 4) Name uniqueness per team (adminId + teamId + name)
        checkName = EnrichmentHistory.find_one({
            "adminId": admin_root_oid,
            "teamId": team_oid,
            "name": name
        })
        if checkName:
            return jsonify({
                "success": False,
                "error": "An enrichment with this name already exists in this team."
            }), 409

        # 5) Load CSV/XLSX
        df = pd.read_excel(file) if file.filename.endswith(".xlsx") else pd.read_csv(file)
        total_leads = len(df)
        colmap = {str(col).lower(): col for col in df.columns}

        values = []
        identifier_key = None

        if "company website" in colmap:
            identifier_key = "company_domain"
            values = [normalize(df[colmap["company website"]][i]) for i in range(len(df))]
        elif "linkedin url" in colmap:
            identifier_key = "linked_URL"
            values = [str(df[colmap["linkedin url"]][i]).strip() for i in range(len(df))]
        else:
            return jsonify({"success": False, "error": "No valid identifier columns found."}), 400

        # 6) Fetch matching docs from ES
        all_docs = {}
        batch_size = 1000
        for i in range(0, len(values), batch_size):
            slice_vals = values[i:i + batch_size]
            should_clauses = [{"match_phrase": {identifier_key: val}} for val in slice_vals if val]
            if not should_clauses:
                continue
            body = {"query": {"bool": {"should": should_clauses, "minimum_should_match": 1}}}
            resp = es.search(index=COMPANY_INDEX, body=body, size=batch_size)
            for hit in resp["hits"]["hits"]:
                doc = hit["_source"]
                doc["_id"] = hit["_id"]
                key = str(doc.get(identifier_key, "")).strip()
                if key:
                    all_docs[key] = doc

        # 7) Resolve org users (admin + sub-users)
        users = list(User.find({"$or": [{"_id": admin_root_oid}, {"adminId": admin_root_oid}]}))
        if not users:
            return jsonify({"success": False, "error": "No users found under this admin"}), 404

        # 8) Plan pricing (per-action cost)
        plan_name = (user_doc.get("planName") or "").lower()
        phone_cost = 10
        if plan_name in ["professional", "professional_annual"]:
            phone_cost = 8
        elif plan_name in ["enterprise", "enterprise_annual"]:
            phone_cost = 5

        # 9) SINGLE ViewLeads doc per workspace, keyed by STRING admin id
        admin_vl = view_leads_collection.find_one({"_id": admin_id_str})
        if not admin_vl:
            view_leads_collection.insert_one({
                "_id": admin_id_str,           # <-- STRING id
                "adminId": admin_id_str,       # (you can keep this as string for consistency)
                "peopleLeads": [],
                "companyLeads": []
            })
            admin_vl = {"_id": admin_id_str, "adminId": admin_id_str, "companyLeads": [], "peopleLeads": []}

        # Build unlock map from admin doc
        existing_company_leads = {str(e.get("id")): e for e in admin_vl.get("companyLeads", [])}

        # 10) Build unlock intents
        unlock_matrix = []
        for idx, val in enumerate(values):
            doc = all_docs.get(val)
            if not doc:
                unlock_matrix.append({"idx": idx, "has_doc": False})
                continue

            cid = str(doc.get("_id", ""))
            phone_val = first_str(doc.get("phone"))
            st = existing_company_leads.get(cid, {"phone": {"unlocked": False}})
            already_unlocked = bool(st.get("phone", {}).get("unlocked") is True)

            unlock_matrix.append({
                "idx": idx,
                "id": cid,
                "has_doc": True,
                "phone_available": bool(phone_val),
                "already_unlocked": already_unlocked,
                "will_unlock": False,
                "insufficient_credits": False
            })

        # 11) Deduction state (shared-pool floor model)
        user_ids = [u["_id"] for u in users]
        credits_map = {str(u["_id"]): float(u.get("credits", 0)) for u in users}
        admin_id_obj_str = str(admin_root_oid)  # same value as admin_id_str
        actor_id_str = str(user_oid)

        def current_floor():
            non_admins = [credits_map[str(uid)] for uid in user_ids if str(uid) != admin_id_obj_str]
            if not non_admins:
                return credits_map.get(admin_id_obj_str, 0.0)
            return min(non_admins)

        # 12) Process unlocks one-by-one with live balances
        successful_unlocks = 0
        org_total_deducted = 0.0
        actor_used_total = 0.0

        for entry in unlock_matrix:
            if not entry.get("has_doc"):
                continue
            if entry.get("already_unlocked"):
                continue

            cid = entry["id"]

            # ensure row exists (admin-level doc)
            if cid not in existing_company_leads:
                view_leads_collection.update_one(
                    {"_id": admin_id_str},
                    {"$push": {"companyLeads": {"id": cid, "phone": {"unlocked": False}}}}
                )
                existing_company_leads[cid] = {"id": cid, "phone": {"unlocked": False}}

            if not entry.get("phone_available"):
                # unlock for free
                res_pos = view_leads_collection.update_one(
                    {"_id": admin_id_str, "companyLeads.id": cid, "companyLeads.phone.unlocked": {"$ne": True}},
                    {"$set": {"companyLeads.$.phone.unlocked": True, "companyLeads.$.phone.addedAt": datetime.utcnow()}}
                )
                if res_pos.modified_count == 0:
                    view_leads_collection.update_one(
                        {"_id": admin_id_str},
                        {"$set": {"companyLeads.$[row].phone.unlocked": True,
                                  "companyLeads.$[row].phone.addedAt": datetime.utcnow()}},
                        array_filters=[{"row.id": cid, "row.phone.unlocked": {"$ne": True}}]
                    )
                entry["will_unlock"] = True
                successful_unlocks += 1
                continue

            # Try to flip to unlocked first (idempotent)
            transitioned = False
            res_pos = view_leads_collection.update_one(
                {"_id": admin_id_str, "companyLeads.id": cid, "companyLeads.phone.unlocked": {"$ne": True}},
                {"$set": {"companyLeads.$.phone.unlocked": True, "companyLeads.$.phone.addedAt": datetime.utcnow()}}
            )
            if res_pos.modified_count == 0:
                res_arr = view_leads_collection.update_one(
                    {"_id": admin_id_str},
                    {"$set": {"companyLeads.$[row].phone.unlocked": True,
                              "companyLeads.$[row].phone.addedAt": datetime.utcnow()}},
                    array_filters=[{"row.id": cid, "row.phone.unlocked": {"$ne": True}}]
                )
                transitioned = res_arr.modified_count > 0
            else:
                transitioned = True

            if not transitioned:
                entry["will_unlock"] = True
                successful_unlocks += 1
                continue

            # Deduct by role
            cost = float(phone_cost)
            try:
                if role == "admin":
                    floor = current_floor()
                    admin_credits = credits_map.get(admin_id_obj_str, 0.0)
                    admin_above = max(0.0, admin_credits - floor)

                    if cost <= admin_above:
                        upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": cost}},
                                              {"$inc": {"credits": -cost}})
                        if upd.modified_count == 0:
                            raise RuntimeError("Insufficient admin credits")
                        credits_map[admin_id_obj_str] = admin_credits - cost
                        org_total_deducted += cost
                        if actor_id_str == admin_id_obj_str:
                            actor_used_total += cost
                    else:
                        drop_to_floor = admin_above
                        remainder = cost - drop_to_floor

                        if drop_to_floor > 0:
                            upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": drop_to_floor}},
                                                  {"$inc": {"credits": -drop_to_floor}})
                            if upd.modified_count == 0:
                                raise RuntimeError("Insufficient admin credits for drop-to-floor")
                            credits_map[admin_id_obj_str] = admin_credits - drop_to_floor
                            org_total_deducted += drop_to_floor
                            if actor_id_str == admin_id_obj_str:
                                actor_used_total += drop_to_floor

                        if remainder > 0:
                            if any((credits_map[str(uid)] < remainder) for uid in user_ids):
                                raise RuntimeError("Insufficient credits for lockstep remainder")
                            User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -remainder}})
                            for uid in user_ids:
                                sid = str(uid)
                                credits_map[sid] = credits_map[sid] - remainder
                                org_total_deducted += remainder
                                if sid == actor_id_str:
                                    actor_used_total += remainder
                else:
                    # manager/member → lockstep
                    if any((credits_map[str(uid)] < cost) for uid in user_ids):
                        raise RuntimeError("Insufficient credits for lockstep deduction")
                    User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -cost}})
                    for uid in user_ids:
                        sid = str(uid)
                        credits_map[sid] = credits_map[sid] - cost
                        org_total_deducted += cost
                        if sid == actor_id_str:
                            actor_used_total += cost

                entry["will_unlock"] = True
                successful_unlocks += 1

            except Exception:
                # rollback unlock if deduction failed
                view_leads_collection.update_one(
                    {"_id": admin_id_str, "companyLeads.id": cid},
                    {"$set": {"companyLeads.$.phone.unlocked": False},
                     "$unset": {"companyLeads.$.phone.addedAt": ""}}
                )
                entry["insufficient_credits"] = True
                entry["will_unlock"] = False

        # 13) Prepare output CSV (masking based on ADMIN ViewLeads)
        admin_vl = view_leads_collection.find_one({"_id": admin_id_str}) or {}
        unlocked_map = {str(r.get("id")): r for r in admin_vl.get("companyLeads", [])}

        output = []
        for val, entry in zip(values, unlock_matrix):
            doc = all_docs.get(val, {})
            cid = str(doc.get("_id", "")) if doc else ""
            status = unlocked_map.get(cid, {})
            row = {}
            for label, key in CSV_HEADERS:
                if key == "phone":
                    v = first_str(doc.get("phone")) if doc else ""
                    is_unlocked = bool(status.get("phone", {}).get("unlocked"))
                    if is_unlocked and v:
                        row[label] = v
                    else:
                        if entry.get("has_doc") and entry.get("phone_available") and entry.get("insufficient_credits"):
                            row[label] = "Insufficient credits"
                        else:
                            row[label] = "Not Available"
                else:
                    row[label] = (doc.get(key, "") if doc else (val if key == identifier_key else ""))
            output.append(row)

        df_out = pd.DataFrame(output)
        csv_bytes = io.StringIO()
        df_out.to_csv(csv_bytes, index=False)
        csv_bytes.seek(0)

        filename = f"enriched_company_{int(time.time())}.csv"
        key = f"enriched-data/{filename}"
        s3.upload_fileobj(
            Fileobj=io.BytesIO(csv_bytes.read().encode()),
            Bucket=os.getenv("BUCKET_NAME"),
            Key=key,
            ExtraArgs={"ContentType": "text/csv", "ACL": "public-read"}
        )
        file_url = f'{os.getenv("ENDPOINT_URL")}/{os.getenv("BUCKET_NAME")}/enriched-data/{filename}'

        # 14) History doc
        history_doc = {
            "name": name,
            "type": enrich_type,
            "status": "complete",
            "totalLeads": total_leads,
            "enrichedLeads": successful_unlocks,
            "fileUrl": file_url,
            "userId": user_oid,
            "adminId": admin_root_oid,
            "teamId": team_oid
        }
        if manager_snapshot_oid:
            history_doc["managerId"] = manager_snapshot_oid
        now = datetime.now(timezone.utc)
        history_doc["createdAt"] = now
        history_doc["updatedAt"] = now
        EnrichmentHistory.insert_one(history_doc)

        # 15) Totals update (actor)
        totalCredits.update_one(
            {"_id": str(user_id)},
            {
                "$inc": {
                    "usedCredits": actor_used_total,
                    "phoneCredits": actor_used_total,
                    "totalLeaadsExported": total_leads,
                    "totalLeadsEnriched": successful_unlocks,
                    "totalLeadsRevealed": successful_unlocks
                }
            },
            upsert=True
        )

        return jsonify({
            "message": "Enrichment completed",
            "downloadUrl": file_url,
            "stats": {
                "totalLeads": total_leads,
                "enrichedLeads": successful_unlocks,
                "enrichmentRate": f"{(successful_unlocks / total_leads * 100):.2f}%" if total_leads else "0.00%",
                "processingTime": f"{(time.time() - start_time):.2f} seconds",
                "creditsDeductedOrg": org_total_deducted,
                "creditsDeductedActor": actor_used_total
            }
        }), 200

    except Exception as e:
        print("❌ Error:", str(e))
        log_exception(
        url=request.path,
        request= request,
        func="enrich company leads",
        client_email=user_doc.get("email", ""),
        admin_id=(user_doc.get("id") if user_doc.get("role") == "admin" else user_doc.get("adminId")) or None,
        plan=user_doc.get("planName"),
        error=  e,
        portal="Client",
)
        return jsonify({"success": False, "error": str(e)}), 500
        










@app.route("/api/enrichment/people", methods=["POST"])
def enrich_people_data():
    start_time = time.time()

    # ---------- Auth ----------
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return jsonify({"success": False, "error": "Missing or invalid token"}), 401

    token = auth_header.split(" ")[1]
    try:
        decoded = jwt.decode(token, jwt_secret, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        return jsonify({"success": False, "error": "Token expired"}), 401
    except jwt.InvalidTokenError:
        return jsonify({"success": False, "error": "Invalid token"}), 401

    def normalize(s):
        return str(s).strip().lower()

    def first_str(v):
        if isinstance(v, list):
            return (str(v[0]).strip() if v and v[0] is not None else "")
        return "" if v is None else str(v).strip()

    try:
        user_id = decoded.get("id")
        role = decoded.get("role")

        # ---------- user & tenant scope ----------
        try:
            user_oid = ObjectId(user_id)
        except Exception:
            return jsonify({"success": False, "error": "Invalid user id"}), 400

        user_doc = User.find_one({"_id": user_oid})
        if not user_doc:
            return jsonify({"success": False, "error": "User not found"}), 404

        admin_root_oid = user_doc["_id"] if user_doc.get("role") == "admin" else user_doc.get("adminId")
        if not admin_root_oid:
            return jsonify({"success": False, "error": "Unauthorized: missing admin scope"}), 403

        # IMPORTANT: ViewLeads uses a STRING id
        admin_id_str = str(admin_root_oid)

        # ---------- Inputs ----------
        if "file" not in request.files:
            return jsonify({"success": False, "error": "Missing file"}), 400

        file = request.files["file"]
        selected = request.form.get("selected", "")
        name = request.form.get("name", "Enrichment")
        enrich_type = request.form.get("type", "people")

        # Team membership checks (same rules)
        team_id_raw = (request.form.get("teamId") or "").strip()
        team_oid = None
        manager_snapshot_oid = None

        if team_id_raw:
            if not ObjectId.is_valid(team_id_raw):
                return jsonify({"success": False, "error": "Invalid teamId"}), 400

            team_oid = ObjectId(team_id_raw)
            team_doc = Teams.find_one(
                {"_id": team_oid, "adminId": admin_root_oid},
                {"adminId": 1, "managerId": 1, "members": 1}
            )
            if not team_doc:
                return jsonify({"success": False, "error": "Team not found"}), 404

            if role == "manager":
                if str(team_doc.get("managerId")) != str(user_oid):
                    return jsonify({"success": False, "error": "You are not the manager of this team"}), 403
            elif role == "member":
                member_ids = [str(m) for m in (team_doc.get("members") or [])]
                if str(user_oid) not in member_ids:
                    return jsonify({"success": False, "error": "You are not a member of this team"}), 403

            manager_snapshot_oid = team_doc.get("managerId")
        else:
            team_oid = None
            if role == "member":
                manager_snapshot_oid = user_doc.get("managerId")

        # ---------- Name uniqueness per team ----------
        checkName = EnrichmentHistory.find_one({
            "adminId": admin_root_oid,
            "teamId": team_oid,
            "name": name
        })
        if checkName:
            return jsonify({
                "success": False,
                "error": "An enrichment with this name already exists in this team."
            }), 409

        # ---------- Load file & identify keys ----------
        df = pd.read_excel(file) if file.filename.endswith(".xlsx") else pd.read_csv(file)
        total_leads = len(df)
        colmap = {str(col).lower(): col for col in df.columns}

        values = []
        identifier_keys = []
        if all(k in colmap for k in ["first name", "last name", "company name"]):
            identifier_keys = ["first_name", "last_name", "company_name_exact"]
            values = [
                (
                    str(df[colmap["first name"]][i]).strip().lower(),
                    str(df[colmap["last name"]][i]).strip().lower(),
                    str(df[colmap["company name"]][i]).strip().lower()
                )
                for i in range(len(df))
            ]
        elif all(k in colmap for k in ["first name", "last name", "company website"]):
            identifier_keys = ["first_name", "last_name", "company_website"]
            values = [
                (
                    str(df[colmap["first name"]][i]).strip().lower(),
                    str(df[colmap["last name"]][i]).strip().lower(),
                    str(df[colmap["company website"]][i]).strip().lower()
                )
                for i in range(len(df))
            ]
        elif "linkedin url" in colmap:
            identifier_keys = ["linkedin_url"]
            values = [str(df[colmap["linkedin url"]][i]).strip() for i in range(len(df))]
        elif "email" in colmap:
            identifier_keys = ["business_email"]
            values = [str(df[colmap["email"]][i]).strip().lower() for i in range(len(df))]
        else:
            return jsonify({"error": "No valid identifier columns found."}), 400

        # ---------- ES search ----------
        all_docs = {}
        batch_size = 1000
        for i in range(0, len(values), batch_size):
            slice_ = values[i:i + batch_size]

            if len(identifier_keys) == 1:
                should_clauses = [{"term": {identifier_keys[0]: val}} for val in slice_]
            else:
                should_clauses = [
                    {
                        "bool": {
                            "must": [
                                {"term": {identifier_keys[0]: fn}},
                                {"term": {identifier_keys[1]: ln}},
                                {"term": {identifier_keys[2]: comp}}
                            ]
                        }
                    }
                    for fn, ln, comp in slice_
                ]

            body = {"query": {"bool": {"should": should_clauses, "minimum_should_match": 1}}}
            resp = es.search(index="peoples", body=body, size=batch_size)

            for hit in resp["hits"]["hits"]:
                doc = hit["_source"]
                doc["_id"] = hit["_id"]
                key = tuple(str(doc.get(k, "")).strip().lower() for k in identifier_keys)
                if key:
                    all_docs[key] = doc

        # ---------- Org users ----------
        users = list(User.find({"$or": [{"_id": admin_root_oid}, {"adminId": admin_root_oid}]}))
        if not users:
            return jsonify({"success": False, "error": "No users found under this admin"}), 404

        # ---------- Pricing (per-action cost) ----------
        plan_name = (user_doc.get("planName") or "").lower()
        email_cost, phone_cost = 2.0, 10.0
        if plan_name in ["professional", "professional_annual"]:
            email_cost, phone_cost = 1.5, 8.0
        elif plan_name in ["enterprise", "enterprise_annual"]:
            email_cost, phone_cost = 1.0, 5.0

        include_email = selected == "email"
        include_phone = selected == "phone"
        include_both = selected == "EmailAndPhone"

        # ---------- SINGLE ViewLeads doc per workspace (STRING _id) ----------
        admin_vl = view_leads_collection.find_one({"_id": admin_id_str})
        if not admin_vl:
            view_leads_collection.insert_one({
                "_id": admin_id_str,      # STRING id
                "adminId": admin_id_str,  # store as string for consistency
                "peopleLeads": [],
                "companyLeads": []
            })
            admin_vl = {"_id": admin_id_str, "peopleLeads": [], "companyLeads": []}

        # Build unlock-state map from ADMIN doc
        existing_people_leads = {str(e.get("id")): e for e in (admin_vl.get("peopleLeads") or [])}

        # ---------- Build unlock matrix ----------
        def first_str(v):
            if isinstance(v, list):
                return (str(v[0]).strip() if v and v[0] is not None else "")
            return "" if v is None else str(v).strip()

        unlock_matrix = []
        for idx, val in enumerate(values):
            doc_key = (val,) if len(identifier_keys) == 1 else val
            doc = all_docs.get(doc_key)
            if not doc:
                unlock_matrix.append({})
                continue

            pid = str(doc.get("_id", ""))

            # normalize available values
            email_val = first_str(doc.get("business_email") or (doc.get("emails") or [""]))
            phone_val = first_str(doc.get("phone_numbers"))

            email_req = (include_email or include_both) and bool(email_val)
            phone_req = (include_phone or include_both) and bool(phone_val)

            st = existing_people_leads.get(pid, {"email": {"unlocked": False}, "phone": {"unlocked": False}})
            already_unlocked_email = bool(st.get("email", {}).get("unlocked"))
            already_unlocked_phone = bool(st.get("phone", {}).get("unlocked"))

            unlock_matrix.append({
                "idx": idx,
                "id": pid,
                "has_doc": True,
                "email_available": bool(email_val),
                "phone_available": bool(phone_val),
                "email_needed": bool(email_req and not already_unlocked_email),
                "phone_needed": bool(phone_req and not already_unlocked_phone),
                "will_unlock_email": False,
                "will_unlock_phone": False,
                "insufficient_email": False,
                "insufficient_phone": False
            })

        # ---------- Deduction state (shared-pool floor model) ----------
        user_ids = [u["_id"] for u in users]
        credits_map = {str(u["_id"]): float(u.get("credits", 0)) for u in users}
        admin_id_obj_str = str(admin_root_oid)
        actor_id_str = str(user_oid)

        def current_floor():
            non_admins = [credits_map[str(uid)] for uid in user_ids if str(uid) != admin_id_obj_str]
            if not non_admins:
                return credits_map.get(admin_id_obj_str, 0.0)
            return min(non_admins)

        # ---------- Process unlocks sequentially with live balances ----------
        successful_email = 0
        successful_phone = 0
        org_total_deducted = 0.0
        actor_used_total = 0.0
        actor_email_used = 0.0
        actor_phone_used = 0.0

        for it in unlock_matrix:
            if not it or not it.get("has_doc"):
                continue

            pid = it["id"]

            # Ensure row exists (admin-level doc)
            if pid not in existing_people_leads:
                view_leads_collection.update_one(
                    {"_id": admin_id_str},
                    {"$push": {"peopleLeads": {"id": pid, "email": {"unlocked": False}, "phone": {"unlocked": False}}}}
                )
                existing_people_leads[pid] = {"id": pid, "email": {"unlocked": False}, "phone": {"unlocked": False}}

            # ----- EMAIL -----
            if it.get("email_needed"):
                # Flip unlock on admin doc (idempotent)
                transitioned = False
                res_pos = view_leads_collection.update_one(
                    {"_id": admin_id_str, "peopleLeads.id": pid, "peopleLeads.email.unlocked": {"$ne": True}},
                    {"$set": {"peopleLeads.$.email.unlocked": True, "peopleLeads.$.email.addedAt": datetime.utcnow()}}
                )
                if res_pos.modified_count == 0:
                    res_arr = view_leads_collection.update_one(
                        {"_id": admin_id_str},
                        {"$set": {"peopleLeads.$[row].email.unlocked": True,
                                  "peopleLeads.$[row].email.addedAt": datetime.utcnow()}},
                        array_filters=[{"row.id": pid, "row.email.unlocked": {"$ne": True}}]
                    )
                    transitioned = res_arr.modified_count > 0
                else:
                    transitioned = True

                if transitioned:
                    cost = float(email_cost)
                    try:
                        if role == "admin":
                            floor = current_floor()
                            admin_credits = credits_map.get(admin_id_obj_str, 0.0)
                            admin_above = max(0.0, admin_credits - floor)

                            if cost <= admin_above:
                                upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": cost}},
                                                      {"$inc": {"credits": -cost}})
                                if upd.modified_count == 0:
                                    raise RuntimeError("Insufficient admin credits")
                                credits_map[admin_id_obj_str] = admin_credits - cost
                                org_total_deducted += cost
                                if actor_id_str == admin_id_obj_str:
                                    actor_used_total += cost
                                    actor_email_used += cost
                            else:
                                drop_to_floor = admin_above
                                remainder = cost - drop_to_floor

                                if drop_to_floor > 0:
                                    upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": drop_to_floor}},
                                                          {"$inc": {"credits": -drop_to_floor}})
                                    if upd.modified_count == 0:
                                        raise RuntimeError("Insufficient admin credits for drop-to-floor")
                                    credits_map[admin_id_obj_str] = admin_credits - drop_to_floor
                                    org_total_deducted += drop_to_floor
                                    if actor_id_str == admin_id_obj_str:
                                        actor_used_total += drop_to_floor
                                        actor_email_used += drop_to_floor

                                if remainder > 0:
                                    if any((credits_map[str(uid)] < remainder) for uid in user_ids):
                                        raise RuntimeError("Insufficient credits for lockstep remainder")
                                    User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -remainder}})
                                    for uid in user_ids:
                                        sid = str(uid)
                                        credits_map[sid] = credits_map[sid] - remainder
                                        org_total_deducted += remainder
                                        if sid == actor_id_str:
                                            actor_used_total += remainder
                                            actor_email_used += remainder
                        else:
                            # manager/member → lockstep
                            if any((credits_map[str(uid)] < cost) for uid in user_ids):
                                raise RuntimeError("Insufficient credits for lockstep deduction")
                            User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -cost}})
                            for uid in user_ids:
                                sid = str(uid)
                                credits_map[sid] = credits_map[sid] - cost
                                org_total_deducted += cost
                                if sid == actor_id_str:
                                    actor_used_total += cost
                                    actor_email_used += cost

                        it["will_unlock_email"] = True
                        successful_email += 1

                    except Exception:
                        # rollback unlock
                        view_leads_collection.update_one(
                            {"_id": admin_id_str, "peopleLeads.id": pid},
                            {"$set": {"peopleLeads.$.email.unlocked": False},
                             "$unset": {"peopleLeads.$.email.addedAt": ""}}
                        )
                        it["insufficient_email"] = True
                        it["will_unlock_email"] = False

            elif (include_email or include_both) and not it.get("email_available"):
                # unlock for free if requested but value missing
                res_pos = view_leads_collection.update_one(
                    {"_id": admin_id_str, "peopleLeads.id": pid, "peopleLeads.email.unlocked": {"$ne": True}},
                    {"$set": {"peopleLeads.$.email.unlocked": True, "peopleLeads.$.email.addedAt": datetime.utcnow()}}
                )
                if res_pos.modified_count == 0:
                    view_leads_collection.update_one(
                        {"_id": admin_id_str},
                        {"$set": {"peopleLeads.$[row].email.unlocked": True,
                                  "peopleLeads.$[row].email.addedAt": datetime.utcnow()}},
                        array_filters=[{"row.id": pid, "row.email.unlocked": {"$ne": True}}]
                    )
                it["will_unlock_email"] = True
                successful_email += 1

            # ----- PHONE -----
            if it.get("phone_needed"):
                transitioned = False
                res_pos = view_leads_collection.update_one(
                    {"_id": admin_id_str, "peopleLeads.id": pid, "peopleLeads.phone.unlocked": {"$ne": True}},
                    {"$set": {"peopleLeads.$.phone.unlocked": True, "peopleLeads.$.phone.addedAt": datetime.utcnow()}}
                )
                if res_pos.modified_count == 0:
                    res_arr = view_leads_collection.update_one(
                        {"_id": admin_id_str},
                        {"$set": {"peopleLeads.$[row].phone.unlocked": True,
                                  "peopleLeads.$[row].phone.addedAt": datetime.utcnow()}},
                        array_filters=[{"row.id": pid, "row.phone.unlocked": {"$ne": True}}]
                    )
                    transitioned = res_arr.modified_count > 0
                else:
                    transitioned = True

                if transitioned:
                    cost = float(phone_cost)
                    try:
                        if role == "admin":
                            floor = current_floor()
                            admin_credits = credits_map.get(admin_id_obj_str, 0.0)
                            admin_above = max(0.0, admin_credits - floor)

                            if cost <= admin_above:
                                upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": cost}},
                                                      {"$inc": {"credits": -cost}})
                                if upd.modified_count == 0:
                                    raise RuntimeError("Insufficient admin credits")
                                credits_map[admin_id_obj_str] = admin_credits - cost
                                org_total_deducted += cost
                                if actor_id_str == admin_id_obj_str:
                                    actor_used_total += cost
                                    actor_phone_used += cost
                            else:
                                drop_to_floor = admin_above
                                remainder = cost - drop_to_floor

                                if drop_to_floor > 0:
                                    upd = User.update_one({"_id": admin_root_oid, "credits": {"$gte": drop_to_floor}},
                                                          {"$inc": {"credits": -drop_to_floor}})
                                    if upd.modified_count == 0:
                                        raise RuntimeError("Insufficient admin credits for drop-to-floor")
                                    credits_map[admin_id_obj_str] = admin_credits - drop_to_floor
                                    org_total_deducted += drop_to_floor
                                    if actor_id_str == admin_id_obj_str:
                                        actor_used_total += drop_to_floor
                                        actor_phone_used += drop_to_floor

                                if remainder > 0:
                                    if any((credits_map[str(uid)] < remainder) for uid in user_ids):
                                        raise RuntimeError("Insufficient credits for lockstep remainder")
                                    User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -remainder}})
                                    for uid in user_ids:
                                        sid = str(uid)
                                        credits_map[sid] = credits_map[sid] - remainder
                                        org_total_deducted += remainder
                                        if sid == actor_id_str:
                                            actor_used_total += remainder
                                            actor_phone_used += remainder
                        else:
                            # manager/member → lockstep
                            if any((credits_map[str(uid)] < cost) for uid in user_ids):
                                raise RuntimeError("Insufficient credits for lockstep deduction")
                            User.update_many({"_id": {"$in": user_ids}}, {"$inc": {"credits": -cost}})
                            for uid in user_ids:
                                sid = str(uid)
                                credits_map[sid] = credits_map[sid] - cost
                                org_total_deducted += cost
                                if sid == actor_id_str:
                                    actor_used_total += cost
                                    actor_phone_used += cost

                        it["will_unlock_phone"] = True
                        successful_phone += 1

                    except Exception:
                        # rollback unlock
                        view_leads_collection.update_one(
                            {"_id": admin_id_str, "peopleLeads.id": pid},
                            {"$set": {"peopleLeads.$.phone.unlocked": False},
                             "$unset": {"peopleLeads.$.phone.addedAt": ""}}
                        )
                        it["insufficient_phone"] = True
                        it["will_unlock_phone"] = False

            elif (include_phone or include_both) and not it.get("phone_available"):
                res_pos = view_leads_collection.update_one(
                    {"_id": admin_id_str, "peopleLeads.id": pid, "peopleLeads.phone.unlocked": {"$ne": True}},
                    {"$set": {"peopleLeads.$.phone.unlocked": True, "peopleLeads.$.phone.addedAt": datetime.utcnow()}}
                )
                if res_pos.modified_count == 0:
                    view_leads_collection.update_one(
                        {"_id": admin_id_str},
                        {"$set": {"peopleLeads.$[row].phone.unlocked": True,
                                  "peopleLeads.$[row].phone.addedAt": datetime.utcnow()}},
                        array_filters=[{"row.id": pid, "row.phone.unlocked": {"$ne": True}}]
                    )
                it["will_unlock_phone"] = True
                successful_phone += 1

        # ---------- Output CSV (masking by ADMIN ViewLeads) ----------
        # refresh admin VL for latest state
        admin_vl = view_leads_collection.find_one({"_id": admin_id_str}) or {}
        unlocked_map = {str(r.get("id")): r for r in (admin_vl.get("peopleLeads") or [])}

        output_headers = [x for x in CSV_HEADERS_PEOPLE if x[1] not in ["business_email", "phone_numbers"]]
        if include_email or include_both:
            output_headers.append(("Business Email", "business_email"))
        if include_phone or include_both:
            output_headers.append(("Phone Numbers", "phone_numbers"))

        def mask_val(val, is_unlocked):
            has_val = False
            if isinstance(val, list):
                has_val = bool(val and str(val[0]).strip() != "")
            elif isinstance(val, str):
                has_val = bool(val.strip())
            else:
                has_val = val not in (None, "")
            if is_unlocked:
                if isinstance(val, list):
                    return (val[0] if val else "") or "Not Available"
                return val or "Not Available"
            return "Private & Confidential" if has_val else "Not Available"

        output = []
        for val, it in zip(values, unlock_matrix):
            doc_key = (val,) if len(identifier_keys) == 1 else val
            doc = all_docs.get(doc_key, {})
            pid = str(doc.get("_id", "")) if doc else ""
            status = unlocked_map.get(pid, {})

            row = {}
            for label, key in output_headers:
                if key == "business_email":
                    v = doc.get("business_email") or (doc.get("emails") or [""])[0] if doc else ""
                    is_unlocked = bool(status.get("email", {}).get("unlocked"))
                    if it and it.get("email_available") and (include_email or include_both) and it.get("insufficient_email"):
                        row[label] = "Insufficient credits"
                    else:
                        row[label] = mask_val(v, is_unlocked)
                elif key == "phone_numbers":
                    v = doc.get("phone_numbers") if doc else ""
                    is_unlocked = bool(status.get("phone", {}).get("unlocked"))
                    if it and it.get("phone_available") and (include_phone or include_both) and it.get("insufficient_phone"):
                        row[label] = "Insufficient credits"
                    else:
                        row[label] = mask_val(v, is_unlocked)
                else:
                    if doc:
                        row[label] = doc.get(key, "") or ""
                    else:
                        # if the key is the first identifier, echo input for missing doc
                        if identifier_keys and key == identifier_keys[0]:
                            row[label] = val if isinstance(val, str) else (val[0] if isinstance(val, tuple) else "")
                        else:
                            row[label] = ""
            output.append(row)

        df_out = pd.DataFrame(output)
        csv_bytes = io.StringIO()
        df_out.to_csv(csv_bytes, index=False)
        csv_bytes.seek(0)

        filename = f"enriched_people_{int(time.time())}.csv"
        key = f"enriched-data/{filename}"
        s3.upload_fileobj(
            Fileobj=io.BytesIO(csv_bytes.read().encode()),
            Bucket=os.getenv("BUCKET_NAME"),
            Key=key,
            ExtraArgs={"ContentType": "text/csv", "ACL": "public-read"}
        )
        file_url = f'{os.getenv("ENDPOINT_URL")}/{os.getenv("BUCKET_NAME")}/enriched-data/{filename}'

        # ---------- History doc (adminId/teamId; manager snapshot if present) ----------
        history_doc = {
            "name": name,
            "type": enrich_type,
            "status": "complete",
            "totalLeads": total_leads,
            "enrichedLeads": successful_email + successful_phone,
            "fileUrl": file_url,
            "userId": user_oid,
            "adminId": admin_root_oid,
            "teamId": team_oid,
            "selected": selected
        }
        if manager_snapshot_oid:
            history_doc["managerId"] = manager_snapshot_oid
        now = datetime.now(timezone.utc)
        history_doc["createdAt"] = now
        history_doc["updatedAt"] = now
        EnrichmentHistory.insert_one(history_doc)

        # ---------- Totals update (for ACTOR only) ----------
        totalCredits.update_one(
            {"_id": str(user_id)},
            {
                "$inc": {
                    "usedCredits": actor_used_total,
                    "emailCredits": actor_email_used,
                    "phoneCredits": actor_phone_used,
                    "totalLeaadsExported": total_leads,
                    "totalLeadsEnriched": successful_email + successful_phone,
                    "totalLeadsRevealed": successful_email + successful_phone
                }
            },
            upsert=True
        )

        return jsonify({
            "message": "Enrichment completed",
            "downloadUrl": file_url,
            "stats": {
                "totalLeads": total_leads,
                "enrichedLeads": successful_email + successful_phone,
                "enrichmentRate": f"{((successful_email + successful_phone) / total_leads * 100):.2f}%" if total_leads else "0.00%",
                "processingTime": f"{(time.time() - start_time):.2f} seconds",
                "creditsDeductedOrg": org_total_deducted,
                "creditsDeductedActor": actor_used_total,
                "Selected": selected
            }
        }), 200
    except Exception as e:
        print("❌ Error:", str(e))
        log_exception(
        url=request.path,
        request= request,
        func="enrich people leads",
        client_email=user_doc.get("email", ""),
        admin_id=(user_doc.get("id") if user_doc.get("role") == "admin" else user_doc.get("adminId")) or None,
        plan=user_doc.get("planName"),
        error=  e,
        portal="Client",
)

        return jsonify({"success": False, "error": str(e)}), 500















if __name__ == "__main__":
    app.run(debug=True, port=5000, host="0.0.0.0")
