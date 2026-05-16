import re

def build_elastic_query_company(params, excluded_ids=None):
    if excluded_ids is None:
        excluded_ids = []

    must = []
    must_not = []

    def string_filter(field, val, exact=False):
        parts = [p.strip() for p in val.split(',') if p.strip()]
        if exact:
            return [{"term": {field: p}} for p in parts]
        else:
            return [{"match": {field: {"query": p, "operator": "and"}}} for p in parts]

    # Inclusion filters
    if params.get("industry"):
        must.append({"bool": {"should": string_filter("industry", params["industry"])}})
    if params.get("industry_exact"):
        must.append({"bool": {"should": string_filter("industry", params["industry_exact"], exact=True)}})

    if params.get("job_title"):
        must.append({"bool": {"should": string_filter("job_title", params["job_title"])}})
    if params.get("job_title_exact"):
        must.append({"bool": {"should": string_filter("job_title", params["job_title_exact"], exact=True)}})

    if params.get("country"):
        must.append({"bool": {"should": string_filter("country", params["country"])}})

    if params.get("company_name"):
        company_names = [name.strip() for name in params["company_name"].split(",") if name.strip()]

        should_queries = []
        for name in company_names:
            should_queries.extend(string_filter("company_name", name))  # extend so each name gets its own filter

        must.append({
            "bool": {
                "should": should_queries,
                "minimum_should_match": 1  # At least one must match
            }
        })

    if params.get("enrich_name"):
        must.append({
            "term": {
                "enrich_name": params["enrich_name"]
            }
        })

    if params.get("address_filter"):
        must.append({"bool": {"should": string_filter("address_filter", params["address_filter"])}})

    if params.get("address_filter_exact"):
        must.append({
            "term": {
                "address_filter_exact": params["address_filter_exact"]
            }
        })
    if params.get("address_filter_exclude"):
        must_not.extend(string_filter("address_filter", params["address_filter_exclude"], exact=True))
    if params.get("region"):
        must.append({"bool": {"should": string_filter("region", params["region"])}})

    if params.get("postal_code"):
        postal_codes = [p.strip() for p in params["postal_code"].split(",") if p.strip()]
        should_conditions = []
        for code in postal_codes:
            should_conditions.append({
                "wildcard": {
                    "postal_code": f"*{code}*"
                }
            })
        must.append({"bool": {"should": should_conditions}})

    if params.get("enrich_name"):
        must.append({"bool": {"should": string_filter("enrich_name", params["enrich_name"], exact=True)}})

    if params.get("technologies"):
        must.append({"bool": {"should": string_filter("technologies", params["technologies"])}})

    if params.get("technologies_exact"):
        must.append({"bool": {"should": string_filter("technologies", params["technologies_exact"], exact=True)}})

    if params.get("full_name"):
        must.append({"bool": {"should": string_filter("full_name", params["full_name"])}})

    if params.get("full_name_exact"):
        must.append({"bool": {"should": string_filter("full_name", params["full_name_exact"], exact=True)}})

    if params.get("company_domain"):
        raw_websites = [title.strip() for title in params["company_domain"].split(',') if title.strip()]
        company_websites = set()

        for website in raw_websites:
            if website.startswith("https://"):
                website = website[len("https://"):]
            elif website.startswith("http://"):
                website = website[len("http://"):]

            if website.startswith("www."):
                website = website[len("www."):]

            formatted = f"http://www.{website}"
            company_websites.add(formatted)

        should_conditions = []
        for website in company_websites:
            should_conditions.append({
                "term": {
                    "company_domain": website
                }
            })

        must.append({
            "bool": {
                "should": should_conditions,
                "minimum_should_match": 1
            }
        })

    # Range filters
    if params.get("total_funding"):
        total_funding = params["total_funding"]
        if "-" in total_funding:
            try:
                start, end = map(int, total_funding.split("-"))
                must.append({
                    "range": {
                        "total_funding": {
                            "gte": start,
                            "lte": end
                        }
                    }
                })
            except ValueError:
                pass
        else:
            try:
                value = int(total_funding)
                must.append({"term": {"total_funding": value}})
            except ValueError:
                pass

    if params.get("latest_funding_amount"):
        latest_funding_amount = params["latest_funding_amount"]
        if "-" in latest_funding_amount:
            try:
                start, end = map(int, latest_funding_amount.split("-"))
                must.append({"range": {"latest_funding_amount": {"gte": start, "lte": end}}})
            except ValueError:
                pass
        else:
            try:
                value = int(latest_funding_amount)
                must.append({"term": {"latest_funding_amount": value}})
            except ValueError:
                pass

    if params.get("last_raised_at"):
        last_raised_at = params["last_raised_at"]
        if "-" in last_raised_at:
            try:
                start, end = map(int, last_raised_at.split("-"))
                must.append({"range": {"last_raised_at": {"gte": start, "lte": end}}})
            except ValueError:
                pass
        else:
            try:
                value = int(last_raised_at)
                must.append({"term": {"last_raised_at": value}})
            except ValueError:
                pass

    if params.get("latest_funding"):
        latest_funding = [title.strip() for title in params["latest_funding"].split(',') if title.strip()]
        should_conditions = []
        for title in latest_funding:
            should_conditions.append({
                "term": {
                    "latest_funding.keyword": title
                }
            })
        must.append({
            "bool": {
                "should": should_conditions,
                "minimum_should_match": 1
            }
        })

    if params.get("number_of_retail_locations"):
        retail_values = [v.strip() for v in params["number_of_retail_locations"].split(",") if v.strip()]
        should_conditions = []
        for val in retail_values:
            try:
                value = int(val)
                should_conditions.append({
                    "term": {"number_of_retail_locations": value}
                })
            except ValueError:
                continue

        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("year_found"):
        years = [y.strip() for y in params["year_found"].split(",") if y.strip()]
        should_conditions = []
        for y in years:
            try:
                value = int(y)
                should_conditions.append({
                    "term": {"year_found": value}
                })
            except ValueError:
                continue
        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("year_found_exclude"):
        # Require field to exist (missing fields excluded)
        must.append({"exists": {"field": "year_found"}})

        # Exclude the null sentinel injected by mapping
        must_not.append({"term": {"year_found": 0}})

        # Parse "2010, 2020" (or spaces) -> bounds
        parts = [p for p in re.split(r"[,\s]+", str(params["year_found_exclude"])) if p.isdigit()]
        years = sorted(int(p) for p in parts)

        if len(years) >= 2:
            lo, hi = years[0], years[-1]
            # Return ONLY years outside [lo, hi]
            must.append({
                "bool": {
                    "should": [
                        {"range": {"year_found": {"lt": lo}}},
                        {"range": {"year_found": {"gt": hi}}}
                    ],
                    "minimum_should_match": 1
                }
            })
        elif len(years) == 1:
            y = years[0]
            must.append({
                "bool": {
                    "should": [
                        {"range": {"year_found": {"lt": y}}},
                        {"range": {"year_found": {"gt": y}}}
                    ],
                    "minimum_should_match": 1
                }
            })

    if params.get("year_found_range"):
        parts = [p.strip() for p in params["year_found_range"].split(",")]
        parts = [p for p in parts if p]  # remove empty strings
        range_query = {}

        # Handle 1 or 2 inputs
        if len(parts) == 1:
            if params["year_found_range"].startswith(","):
                if parts[0].isdigit():
                    range_query["lte"] = int(parts[0])
            else:
                if parts[0].isdigit():
                    range_query["gte"] = int(parts[0])
        elif len(parts) == 2:
            y1 = int(parts[0]) if parts[0].isdigit() else None
            y2 = int(parts[1]) if parts[1].isdigit() else None
            if y1 is not None and y2 is not None:
                range_query["gte"] = min(y1, y2)
                range_query["lte"] = max(y1, y2)
            elif y1 is not None:
                range_query["gte"] = y1
            elif y2 is not None:
                range_query["lte"] = y2

        if range_query:
            must.append({
                "range": {
                    "year_found": range_query
                }
            })

    if params.get("annual_revenue"):
        ranges = [r.strip() for r in params["annual_revenue"].split(",") if r.strip()]
        should_conditions = []

        for r in ranges:
            if "-" in r:
                try:
                    start, end = map(int, r.split("-"))
                    should_conditions.append({
                        "range": {
                            "annual_revenue": {
                                "gte": start,
                                "lte": end
                            }
                        }
                    })
                except ValueError:
                    continue
            else:
                try:
                    value = int(r)
                    should_conditions.append({
                        "term": {
                            "annual_revenue": value
                        }
                    })
                except ValueError:
                    continue

        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

        must_not.append({
            "term": {
                "annual_revenue": 0
            }
        })

    if params.get("annual_revenue_exclude"):
        exclude_ranges = [r.strip() for r in params["annual_revenue_exclude"].split(",") if r.strip()]
        for r in exclude_ranges:
            if "-" in r:
                try:
                    min_val, max_val = map(int, r.split("-"))
                    must.append({
                        "bool": {
                            "should": [
                                {"range": {"annual_revenue": {"lt": min_val}}},
                                {"range": {"annual_revenue": {"gt": max_val}}}
                            ],
                            "minimum_should_match": 1
                        }
                    })
                except ValueError:
                    continue

        must_not.append({
            "term": {
                "annual_revenue": 0
            }
        })

    if params.get("size"):
        try:
            value = int(params["size"])
            must.append({"term": {"size": value}})
        except ValueError:
            pass

    if params.get("number_of_employees"):
        employee_values = [v.strip() for v in params["number_of_employees"].split(",") if v.strip()]
        should_conditions = []
        for val in employee_values:
            try:
                value = int(val)
                should_conditions.append({
                    "term": {"number_of_employees": value}
                })
            except ValueError:
                continue
        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("size"):
        size_values = [s.strip() for s in params["size"].split(",") if s.strip()]
        should_conditions = []
        for val in size_values:
            try:
                value = int(val)
                should_conditions.append({
                    "term": {"size": value}
                })
            except ValueError:
                continue

        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("size_range"):
        size_ranges = [s.strip() for s in params["size_range"].split(",") if s.strip()]
        should_conditions = []

        for s in size_ranges:
            if "-" in s:
                try:
                    min_size, max_size = map(int, s.split("-", 1))
                    should_conditions.append({
                        "bool": {
                            "must": [
                                {"range": {"size_range.min": {"gte": min_size}}},
                                {"range": {"size_range.max": {"lte": max_size}}}
                            ]
                        }
                    })
                except ValueError:
                    continue
            else:
                try:
                    size = int(s)
                    should_conditions.append({
                        "bool": {
                            "must": [
                                {"range": {"size_range.min": {"lte": size}}},
                                {"range": {"size_range.max": {"gte": size}}}
                            ]
                        }
                    })
                except ValueError:
                    continue

        if should_conditions:
            must.append({
                "bool": {
                    "should": should_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("size_range_exclude"):
        size_ranges = [s.strip() for s in params["size_range_exclude"].split(",") if s.strip()]
        exclusion_conditions = []

        for s in size_ranges:
            if "-" in s:
                try:
                    min_ex, max_ex = map(int, s.split("-"))
                    exclusion_conditions.append({
                        "bool": {
                            "should": [
                                {"range": {"size_range.max": {"lt": min_ex}}},
                                {"range": {"size_range.min": {"gt": max_ex}}}
                            ],
                            "minimum_should_match": 1
                        }
                    })
                except ValueError:
                    continue
            else:
                val = int(s)
                exclusion_conditions.append({
                    "bool": {
                        "should": [
                            {"range": {"size_range.max": {"lt": val}}},


                            {"range": {"size_range.min": {"gt": val}}}
                        ],
                        "minimum_should_match": 1
                    }
                })

        if exclusion_conditions:
            must.append({
                "bool": {
                    "should": exclusion_conditions,
                    "minimum_should_match": 1
                }
            })

    if params.get("phone"):
        must.append({
            "bool": {
                "must": [
                    {"exists": {"field": "phone"}},
                    {"bool": {"must_not": [{"term": {"phone": ""}}]}}
                ]
            }
        })

    if params.get("keywords"):
        must.append({"bool": {"should": string_filter("keywords", params["keywords"])}})

    if params.get("keywords_search"):
        keywords = [k.strip() for k in params["keywords_search"].split(",") if k.strip()]
        should_clauses = []

        for idx, keyword in enumerate(keywords[::-1]):
            boost = 100 + idx
            should_clauses.extend([
                {"match": {"company_name": {"query": keyword, "operator": "and", "boost": boost}}},
                {"match": {"address_filter": {"query": keyword, "operator": "and", "boost": boost}}}
            ])

        must.append({
            "bool": {
                "should": should_clauses,
                "minimum_should_match": 1
            }
        })

    # Exclusion filters
    if params.get("industry_exclude"):
        must_not.extend(string_filter("industry", params["industry_exclude"]))
    if params.get("job_title_exclude"):
        must_not.extend(string_filter("job_title", params["job_title_exclude"]))
    if params.get("country_exclude"):
        must_not.extend(string_filter("country", params["country_exclude"]))
    if params.get("company_name_exclude"):
        must_not.extend(string_filter("company_name", params["company_name_exclude"]))
    if params.get("technologies_exclude"):
        must_not.extend(string_filter("technologies", params["technologies_exclude"]))
    if params.get("full_name_exclude"):
        must_not.extend(string_filter("full_name", params["full_name_exclude"]))

    if params.get("number_of_employees_exclude"):
        try:
            must_not.append({"range": {"number_of_employees": {"gte": int(params["number_of_employees_exclude"])}}})
        except ValueError:
            pass

    if params.get("exclude", "false").lower() == "true" and excluded_ids:
        print("I am in the exclude")
        must_not.append({"ids": {"values": excluded_ids}})

    return {"bool": {"must": must, "must_not": must_not}}
