from pymongo import MongoClient
from elasticsearch import Elasticsearch, helpers
import urllib3
import os
from dotenv import load_dotenv
load_dotenv()
# Disable insecure request warnings
urllib3.disable_warnings()

MONGO_URI = MongoClient(os.getenv("MONGO_URI"))
MONGO_DB = os.getenv("DATABASE_NAME")
MONGO_COLLECTION = "peoples"
INDEX_NAME = os.getenv("POEPLE_INDEX")
BATCH_SIZE = 5000

# Connect to MongoDB
mongo_client = MongoClient(MONGO_URI)
collection = mongo_client[MONGO_DB][MONGO_COLLECTION]

# Connect to Elasticsearch
es = Elasticsearch(
    os.getenv("ELASTIC_SEARCH_CONTAINER"),
    basic_auth=(os.getenv("ELASTIC_SEARCH_USERNAME"), os.getenv("ELASTIC_SEARCH_PASSWORD")),
    verify_certs=False
)

# Create index if not exists
if not es.indices.exists(index=INDEX_NAME):
    print(f"Creating index '{INDEX_NAME}'...")
    es.indices.create(index=INDEX_NAME, body={
        "mappings": {
            "properties": {
                "id": {"type": "keyword"},
                "first_name": {"type": "keyword"},
                "last_name": {"type": "keyword"},
                "address_filter": {"type": "text"},
                "address_filter_exact": {"type": "keyword"},
                "full_name": {"type": "text"},
                "full_name_exact": {"type": "keyword"},
                "job_title": {"type": "text"},
                "job_title_exact": {"type": "keyword"},
                "business_email": {"type": "keyword"},
                "phone_numbers": {"type": "keyword"},
                "company_name": {"type": "text"},
                "company_name_exact": {"type": "keyword"},
                "company_industry": {"type": "text"},
                "company_size": {"type": "object"},
                "region": {"type": "text"},
                "linkedin_url": {"type": "keyword"},
                "company_website": {"type": "keyword"},
                "annual_revenue": {"type": "long"},
                "company_postal_code": {"type": "keyword"},
                "keywords": {"type": "text"},
                "technologies": {"type":"text"},
                "city": {"type": "keyword"},
                "state": {"type": "text"}
            }
        }
    })
else:
    print(f"Index '{INDEX_NAME}' already exists.")

# Generator for bulk actions
def generate_actions():
    cursor = collection.find({}, no_cursor_timeout=True)
    for doc in cursor:
        doc_id = str(doc.get("_id"))
        doc["id"] = doc_id  # 🟢 Include Mongo _id in _source
        doc.pop("_id", None)  # Optional: remove original _id

        yield {
            "_index": INDEX_NAME,
            "_id": doc_id,
            "_source": doc
        }

# Bulk index documents
print(f"Starting bulk indexing...")
total_indexed = 0
batch = []

for i, action in enumerate(generate_actions(), 1):
    batch.append(action)
    if len(batch) >= BATCH_SIZE:
        helpers.bulk(es, batch, raise_on_error=False)
        total_indexed += len(batch)
        print(f"Indexed {total_indexed} documents...")
        batch = []

# Index remaining docs
if batch:
    helpers.bulk(es, batch, raise_on_error=False)
    total_indexed += len(batch)
    print(f"Final batch indexed. Total: {total_indexed}")

# Confirm count
count = es.count(index=INDEX_NAME)["count"]
print(f"Total docs in index '{INDEX_NAME}': {count}")
