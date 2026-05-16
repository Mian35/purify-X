from pymongo import MongoClient
from elasticsearch import Elasticsearch, helpers
import urllib3
import json
import os
from dotenv import load_dotenv
# ✅ Disable SSL warnings for self-signed certs
urllib3.disable_warnings()
load_dotenv()

# 🔗 MongoDB Config
MONGO_URI = MongoClient(os.getenv("MONGO_URI"))
MONGO_DB = os.getenv("DATABASE_NAME")
MONGO_COLLECTION = "companies"

# 🔍 Elasticsearch Config
INDEX_NAME = os.getenv("COMPANY_INDEX")
BATCH_SIZE = 5000
FAILED_DOCS_FILE = "failed_docs.jsonl"

# ✅ Connect to MongoDB
mongo_client = MongoClient(MONGO_URI)
collection = mongo_client[MONGO_DB][MONGO_COLLECTION]

# ✅ Connect to Elasticsearch
es = Elasticsearch(
    os.getenv("ELASTIC_SEARCH_CONTAINER"),
    basic_auth=(os.getenv("ELASTIC_SEARCH_USERNAME"), os.getenv("ELASTIC_SEARCH_PASSWORD")),
    verify_certs=False
)

# ✅ Create index if it doesn't exist
if not es.indices.exists(index=INDEX_NAME):
    print(f"Creating index '{INDEX_NAME}'...")
    mapping = {
        "mappings": {
            "properties": {
                "id": {"type": "keyword"},
                "company_name": {"type": "text"},
                "company_domain": {"type": "keyword"},
                "industry": {"type": "text"},
                "year_found": {"type": "integer", "null_value": 0},
                "linkedin_url": {"type": "keyword"},
                "facebook_url": {"type": "keyword"},
                "twitter_url": {"type": "keyword"},
                "location": {"type": "text"},
                "country": {"type": "keyword"},
                "size": {"type": "integer"},
                "phone": {"type": "keyword"},
                "logo_url": {"type": "keyword"},
                "address_filter": {"type": "text"},
                "address_filter_exact": {"type": "keyword"},
                "technologies": {"type": "text"},
                "annual_revenue": {"type": "long", "null_value": 0},
                "size_range": {"type": "object"},
                "completed": {"type": "boolean"},
                "postal_code": {"type": "keyword"},
                "city": {"type": "keyword"},
                "state": {"type": "text"},
                "account_stage": {"type": "keyword"},
                "keywords": {"type": "text"},
                "seo_description": {"type": "text"},
                "short_description": {"type": "text"},
                "sic_codes": {"type": "keyword"},
                "enrich_name": {"type": "keyword"}
            }
        }
    }
    es.indices.create(index=INDEX_NAME, body=mapping)
else:
    print(f"Index '{INDEX_NAME}' already exists.")

# ✅ Generator for bulk actions with session
def generate_actions():
    with mongo_client.start_session() as session:
        cursor = collection.find({}, no_cursor_timeout=True, session=session)
        for doc in cursor:
            try:
                doc_id = str(doc.get("_id"))
                doc["id"] = doc_id
                doc.pop("_id", None)
                yield {
                    "_index": INDEX_NAME,
                    "_id": doc_id,
                    "_source": doc
                }
            except Exception as e:
                print(f"[ERROR] Skipping malformed doc: {e}")

# ✅ Bulk index documents with error handling
print("🚀 Starting bulk indexing...")
total_indexed = 0
total_failed = 0
batch = []

# Prepare ES client with options
bulk_es = es.options(
    request_timeout=60,
    ignore_status=[400, 404]
)

# Open file to store failed documents
failed_file = open(FAILED_DOCS_FILE, "w", encoding="utf-8")

# Process documents in batches
for i, action in enumerate(generate_actions(), 1):
    batch.append(action)
    if len(batch) >= BATCH_SIZE:
        success, errors = helpers.bulk(bulk_es, batch, raise_on_error=False, stats_only=False)
        failed_count = len(batch) - success
        total_indexed += success
        total_failed += failed_count

        print(f"✅ Batch Indexed: {success} | ❌ Failed: {failed_count} | Total Indexed: {total_indexed}")

        if errors:
            for error in errors:
                index_error = error.get("index", {})
                reason = index_error.get("error", {}).get("reason", "Unknown error")
                failed_doc = index_error.get("data", {})
                print(f"❌ Error indexing document ID: {index_error.get('_id')} | Reason: {reason}")
                failed_file.write(json.dumps(failed_doc) + "\n")

        batch = []

# ✅ Index any remaining documents
if batch:
    success, errors = helpers.bulk(bulk_es, batch, raise_on_error=False, stats_only=False)
    failed_count = len(batch) - success
    total_indexed += success
    total_failed += failed_count

    print(f"✅ Final Batch Indexed: {success} | ❌ Failed: {failed_count} | Total Indexed: {total_indexed}")

    if errors:
        for error in errors:
            index_error = error.get("index", {})
            reason = index_error.get("error", {}).get("reason", "Unknown error")
            failed_doc = index_error.get("data", {})
            print(f"❌ Error indexing document ID: {index_error.get('_id')} | Reason: {reason}")
            failed_file.write(json.dumps(failed_doc) + "\n")

failed_file.close()

# ✅ Final count from Elasticsearch
count = es.count(index=INDEX_NAME)["count"]
print(f"\n📦 Total documents in Elasticsearch index '{INDEX_NAME}': {count}")
print(f"❌ Total failed documents (written to '{FAILED_DOCS_FILE}'): {total_failed}")
