const Company = require( "../models/Cpmpany");
const ViewLeads = require("../models/ViewLeads");

const getAllCompanies = async (req,res) => {
  try {
    const {
      page = 1,
      industry,
      industry_exact,
      industry_exclude,
      country,
      country_exclude,
      size,
      size_exclude,
      technologies,
      technologies_exact,
      technologies_exclude,
      postal_code,
      year_found,
      year_found_min,
      year_found_max,
      size_range,
      size_range_exclude,
      type,
      revenue_range,
      company_name,
      company_name_exact,
      company_name_exclude,
      company_domain,
      address_filter,
      address_filter_exclude,
      address_filter_exact,
      annual_revenue,
      annual_revenue_exclude,
      total_funding,
      total_funding_exclude,
      latest_funding_amount,
      latest_funding_amount_exclude,
      latest_funding,
      latest_funding_exclude,
      last_raised_at,
      last_raised_at_exclude,
      number_of_retail_locations,
      number_of_retail_locations_exclude,
      keywords,
        email,
      phone,
      remove_fields,
      exclude = 'false',

    } = req.query;

    const query = {};

    ////////////////////////company industry filter start//////////////////////
    let industryIncludeConditions = [];
let industryExcludeRegexConditions = [];

if (industry && industry.trim().length >= 3) {
  const industryParts = industry
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const partialConditions = industryParts.map(part => ({
    industry: new RegExp(part, 'i')  // Loose substring match
  }));

  industryIncludeConditions.push(...partialConditions);
}

if (industry_exact) {
  const exactParts = industry_exact
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const exactConditions = exactParts.map(part => ({
    industry: part
  }));

  industryIncludeConditions.push(...exactConditions);
}

if (industry_exclude) {
  const excludeParts = industry_exclude
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  industryExcludeRegexConditions = excludeParts.map(part => ({
    industry: { $not: new RegExp(`^${part}$`, 'i') }
  }));
}

// Ensure query.$and is initialized
query.$and = query.$and || [];

// Push inclusion conditions inside a single $or group
if (industryIncludeConditions.length > 0) {
  query.$and.push({ $or: industryIncludeConditions });
}

// Push each exclusion condition directly into $and
if (industryExcludeRegexConditions.length > 0) {
  query.$and.push(...industryExcludeRegexConditions);
}

 ////////////////////////////company industry filter end///////////////////
  
  
  
  

 ///////////////////////////country filter start/////////////////////

   /* ---------- Country filter (include / exact / exclude) ---------- */

// initialise arrays
let countryIncludeConditions = [];
let countryExcludeRegexConditions = [];

/* 1.  Partial-match include  ──────────────  ?country=us,canada  */
if (country) {
  const partialCountries = country
    .split(',')
    .map(c => c.trim())
    .filter(Boolean);

  const partialConds = partialCountries.map(c => ({
    country: { $regex: c, $options: 'i' }   // substring match, case-insensitive
  }));

  countryIncludeConditions.push(...partialConds);
}



/* 3.  Exclude  ─────────────────────────────  ?country_exclude=china,russia  */
if (country_exclude) {
  const excludeCountries = country_exclude
    .split(',')
    .map(c => c.trim())
    .filter(Boolean);

  countryExcludeRegexConditions = excludeCountries.map(c => ({
    country: { $not: new RegExp(`${c}`, 'i') }  // substring exclusion, case-insensitive
  }));
}

/* 4.  Add to main query object exactly like the technologies block */
if (countryIncludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: countryIncludeConditions }
  ];
}

if (countryExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...countryExcludeRegexConditions
  ];
}
  
 // Convert string to number when building the query
 if (size) {
  const sizeValues = size.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (sizeValues.length === 1) {
    query.size = sizeValues[0]; // Exact match
  } else if (sizeValues.length > 1) {
    query.size = { $in: sizeValues }; // Multiple exact matches
  }
}

if (size_exclude) {
  const excludeValues = size_exclude.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (excludeValues.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { size: { $nin: excludeValues } }
    ];
  }
}

///////////////////////technologies filter start///////////////////
let technologyIncludeConditions = [];
let technologyExcludeRegexConditions = [];

// Partial match: technologies
if (technologies) {
  const partialTechs = technologies.split(',')
    .map(tech => tech.trim())
    .filter(Boolean);

  const partialConditions = partialTechs.map(tech => ({
    technologies: { $regex: tech, $options: 'i' }
  }));

  technologyIncludeConditions.push(...partialConditions);
}

// Exact match: technologies_exact
if (technologies_exact) {
  const exactTechs = technologies_exact.split(',')
    .map(tech => tech.trim())
    .filter(Boolean);

  const exactConditions = exactTechs.map(tech => ({
    technologies: tech
  }));

  technologyIncludeConditions.push(...exactConditions);
}

// Exclude logic: technologies_exclude
if (technologies_exclude) {
  const excludeTechs = technologies_exclude.split(',')
    .map(tech => tech.trim())
    .filter(Boolean);

  technologyExcludeRegexConditions = excludeTechs.map(tech => ({
    technologies: { $not: new RegExp(`${tech}`, 'i') }  // Substring exclusion
  }));
}

// Combine final query
if (technologyIncludeConditions.length > 0 && technologyExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: technologyIncludeConditions },
    ...technologyExcludeRegexConditions
  ];
} else if (technologyIncludeConditions.length > 0) {
  query.$or = technologyIncludeConditions;
} else if (technologyExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...technologyExcludeRegexConditions
  ];
}
////////////////////technologies filter end////////////////////
if (postal_code) {
  const postalCodes = postal_code
    .split(',')
    .map(code => code.trim().toUpperCase())
    .filter(code => code.length > 0);

  if (postalCodes.length > 0) {
    const orConditions = [];

    postalCodes.forEach(code => {
      if (/^\d{5}-\d{4}$/.test(code)) {
        // Format is like 35801-4213, match exact AND the suffix (e.g. "4213")
        const suffix = code.split('-')[1];
        orConditions.push({ postal_code: code });
        orConditions.push({ postal_code: suffix });
      } else if (/^\d{4}$/.test(code)) {
        // Suffix only, match exact or any postal code ending with -XXXX
        orConditions.push({ postal_code: code });
        orConditions.push({ postal_code: { $regex: `-${code}$`, $options: 'i' } });
      } else if (/^\d{5}$/.test(code)) {
        // Pure 5-digit code, match exact or any that starts with it and dash
        orConditions.push({ postal_code: code });
        orConditions.push({ postal_code: { $regex: `^${code}-`, $options: 'i' } });
      } else {
        // General fallback: match as exact
        orConditions.push({ postal_code: code });
      }
    });

    if (orConditions.length > 0) {
      query.$or = orConditions;
    }
  }
}

  // Exact Year Founded Filter
  if (year_found) {
    // Convert input to array of numbers
    const years = year_found.toString() // Ensure it's a string
      .split(',') // Split by commas
      .map(year => parseInt(year.trim())) // Convert to numbers
      .filter(year => !isNaN(year)); // Remove invalid numbers
  
    if (years.length === 1) {
      // Single year - exact match
      query.year_found = years[0];
    } else if (years.length > 1) {
      // Multiple years - use $in operator
      query.year_found = { $in: years };
    }
  }

  // Year Founded Range Filter with min max range
  if (year_found_min || year_found_max) {
    query.year_found = {};
    if (year_found_min) {
      query.year_found.$gte = parseInt(year_found_min);
    }
    if (year_found_max) {
      query.year_found.$lte = parseInt(year_found_max);
    }
  }

  // Company Size Filter
 if (size_range) {
  if (typeof size_range !== 'string') {
    throw new Error('size_range must be a string in "min-max" format');
  }

  const includeRangeConditions = [];
  const includeRanges = size_range.split(',').map(s => s.trim());

  for (const rangeStr of includeRanges) {
    const parts = rangeStr.split('-');
    if (parts.length !== 2) {
      throw new Error(`Invalid range format "${rangeStr}". Use "min-max" like "1-10"`);
    }

    const min = parseInt(parts[0]);
    const max = parseInt(parts[1]);

    if (isNaN(min) || isNaN(max)) {
      throw new Error(`Non-numeric values in range "${rangeStr}"`);
    }

    includeRangeConditions.push({
      $and: [
        { "size_range.min": { $lte: max } },
        { "size_range.max": { $gte: min } }
      ]
    });
  }

  if (includeRangeConditions.length === 1) {
    Object.assign(query, includeRangeConditions[0]);
  } else if (includeRangeConditions.length > 1) {
    query.$or = includeRangeConditions;
  }
}
if (size_range_exclude) {
  if (typeof size_range_exclude !== 'string') {
    throw new Error('size_range_exclude must be a string in "min-max" format');
  }

  const excludeRanges = size_range_exclude.split(',').map(s => s.trim());
  const excludeRangeConditions = [];

  for (const rangeStr of excludeRanges) {
    const parts = rangeStr.split('-');
    if (parts.length !== 2) {
      throw new Error(`Invalid exclude range format "${rangeStr}". Use "min-max"`);
    }

    const min = parseInt(parts[0]);
    const max = parseInt(parts[1]);

    if (isNaN(min) || isNaN(max)) {
      throw new Error(`Non-numeric values in exclude range "${rangeStr}"`);
    }

    // Exclude overlapping ranges
    excludeRangeConditions.push({
      $nor: [{
        $and: [
          { "size_range.min": { $lte: max } },
          { "size_range.max": { $gte: min } }
        ]
      }]
    });
  }

  query.$and = [
    ...(query.$and || []),
    ...excludeRangeConditions
  ];
}

  

  
  // Type Filter
  if (type) {
    const types = Array.isArray(type) ? type : [type];
    query.type = { $in: types };
  }

  // Revenue Range Filter
  if (revenue_range) {
    const [minStr, maxStr] = revenue_range.split("-");
    const min = parseRevenue(minStr);
    const max = parseRevenue(maxStr);
    query.revenue = { $gte: min, $lte: max };
  };


    //////////////////// company name filter start//////////////////////
let companyIncludeConditions = [];
let companyExcludeValues = [];
let companyExcludeRegexConditions = [];

if (company_name) {
  const companyEntries = company_name.split(',')
    .map(entry => entry.trim())
    .filter(Boolean);

  const partialCompanyConditions = companyEntries.map(entry => ({
    company_name: new RegExp(entry, 'i')
  }));

  companyIncludeConditions.push(...partialCompanyConditions);
}

if (company_name_exact) {
  const exactEntries = company_name_exact.split(',')
    .map(entry => entry.trim())
    .filter(Boolean);

  const exactCompanyConditions = exactEntries.map(name => ({
    company_name: name
  }));

  companyIncludeConditions.push(...exactCompanyConditions);
}

if (company_name_exclude) {
  const excludeEntries = company_name_exclude
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean);

  if (excludeEntries.length > 0) {
    companyExcludeValues = excludeEntries;

    companyExcludeRegexConditions = excludeEntries.map(name => ({
      company_name: { $not: new RegExp(`^${name}$`, 'i') }
    }));
  }
}

if (companyIncludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: companyIncludeConditions },
    ...companyExcludeRegexConditions
  ];
} else if (companyExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...companyExcludeRegexConditions
  ];
}

if (companyExcludeValues.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { company_name: { $nin: companyExcludeValues } }
  ];
}


       ///////////////////////////////////company name filter end//////////////////////



  
  // Usage example:
  // const finalQuery = await applyCompanyDomainFilter(filters, query);
  // In your query builder (where you construct the MongoDB query)
  if (company_domain) {
    // Handle both array and comma-separated string inputs
    const domains = Array.isArray(company_domain)
      ? company_domain // Already an array
      : company_domain.split(','); // Split string into array
  
    const normalizedDomains = domains
      .map(domain => {
        let processed = domain.trim().toLowerCase();
        
        // Normalize URL format (your existing logic)
        if (processed.startsWith('https://www.')) {
          processed = 'http://www.' + processed.substring(12);
        } 
        else if (!processed.startsWith('http://www.')) {
          processed = 'http://www.' + processed;
        }
        
        return processed;
      })
      .filter(domain => domain.length > 0); // Remove empty entries
  
    // Build query based on number of domains
    if (normalizedDomains.length === 1) {
      query.company_domain = normalizedDomains[0];
    } 
    else if (normalizedDomains.length > 1) {
      query.company_domain = { $in: normalizedDomains };
    }
  }
  /////////////////////////company location filter start///////////////////
  
let addressIncludeConditions = [];
let addressExcludeConditions = [];

// Partial match
if (address_filter) {
  const values = address_filter
    .split(/,(?=\S)/) // Split on commas NOT followed by space
    .map(val => val.trim())
    .filter(Boolean);

  const partialConditions = values.map(val => ({
    address_filter: new RegExp(val, 'i') // Partial case-insensitive match
  }));

  addressIncludeConditions.push(...partialConditions);
}



// Exclude match
if (address_filter_exclude) {
  const values = address_filter_exclude
    .split(/,(?=\S)/)
    .map(val => val.trim())
    .filter(Boolean);

  addressExcludeConditions = values.map(val => ({
    address_filter: { $not: new RegExp(`^${val}$`, 'i') }
  }));
}

// Combine into final query
if (addressIncludeConditions.length > 0 && addressExcludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: addressIncludeConditions },
    ...addressExcludeConditions
  ];
} else if (addressIncludeConditions.length > 0) {
  query.$or = addressIncludeConditions;
} else if (addressExcludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...addressExcludeConditions
  ];
}

/////////////////////////company location filter end////////////////////////



if (remove_fields) {
  const valuesToRemove = (typeof remove_fields === 'string' ? 
    remove_fields.split(',') : 
    Array.isArray(remove_fields) ? remove_fields : [remove_fields])
    .map(v => v.trim())
    .filter(v => v.length > 0);

  if (valuesToRemove.length > 0) {
    query.$and = (query.$and || []).concat([
      {
        $nor: valuesToRemove.map(value => ({
          $or: [
            { company_name: value },
             { industry: value },
             { address_filter: value },
          
          ]
        }))
      }
    ]);
  }
}
  
  if (annual_revenue) {
    const revenueConditions = [];
  
    // Example input: "2800000-3000000,3200000-4000000"
    const revenueFilters = annual_revenue
      .split(',')
      .map(item => item.trim())
      .filter(item => item.length > 0);
  
    for (const filter of revenueFilters) {
      if (filter.includes('-')) {
        // Handle range format: e.g. "2800000-3000000"
        const [minStr, maxStr] = filter.split('-').map(s => s.trim());
        const min = Number(minStr);
        const max = Number(maxStr);
  
        if (!isNaN(min) && !isNaN(max)) {
          revenueConditions.push({
            annual_revenue: {
              $gte: min,
              $lte: max
            }
          });
        }
      } else {
        // Handle exact value: e.g. "5000000"
        const exactValue = Number(filter);
        if (!isNaN(exactValue)) {
          revenueConditions.push({
            annual_revenue: exactValue
          });
        }
      }
    }
  
    // Apply to final MongoDB query
    if (revenueConditions.length === 1) {
      Object.assign(query, revenueConditions[0]);
    } else if (revenueConditions.length > 1) {
      query.$or = revenueConditions;
    }
  }

  if (annual_revenue_exclude) {
  const excludeFilters = annual_revenue_exclude
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  const exactExcludes = [];
  const rangeExcludes = [];

  for (const filter of excludeFilters) {
    if (filter.includes('-')) {
      const [minStr, maxStr] = filter.split('-').map(s => s.trim());
      const min = Number(minStr);
      const max = Number(maxStr);
      if (!isNaN(min) && !isNaN(max)) {
        rangeExcludes.push({ $gte: min, $lte: max });
      }
    } else {
      const exact = Number(filter);
      if (!isNaN(exact)) {
        exactExcludes.push(exact);
      }
    }
  }

  // Initialize $and if not set
  query.$and = query.$and || [];

  // Exclude exact values
  if (exactExcludes.length > 0) {
    query.$and.push({
      annual_revenue: { $nin: exactExcludes }
    });
  }

  // Exclude range values
  for (const range of rangeExcludes) {
    query.$and.push({
      annual_revenue: { $not: range }
    });
  }
}

  //total finding filter

   if (total_funding) {
    const revenueConditions = [];
  
    // Example input: "2800000-3000000,3200000-4000000"
    const revenueFilters = total_funding
      .split(',')
      .map(item => item.trim())
      .filter(item => item.length > 0);
  
    for (const filter of revenueFilters) {
      if (filter.includes('-')) {
        // Handle range format: e.g. "2800000-3000000"
        const [minStr, maxStr] = filter.split('-').map(s => s.trim());
        const min = Number(minStr);
        const max = Number(maxStr);
  
        if (!isNaN(min) && !isNaN(max)) {
          revenueConditions.push({
            total_funding: {
              $gte: min,
              $lte: max
            }
          });
        }
      } else {
        // Handle exact value: e.g. "5000000"
        const exactValue = Number(filter);
        if (!isNaN(exactValue)) {
          revenueConditions.push({
            total_funding: exactValue
          });
        }
      }
    }
  
    // Apply to final MongoDB query
    if (revenueConditions.length === 1) {
      Object.assign(query, revenueConditions[0]);
    } else if (revenueConditions.length > 1) {
      query.$or = revenueConditions;
    }
  };

  if (total_funding_exclude) {
  const excludeFilters = total_funding_exclude
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  const exactExcludes = [];
  const rangeExcludes = [];

  for (const filter of excludeFilters) {
    if (filter.includes('-')) {
      const [minStr, maxStr] = filter.split('-').map(s => s.trim());
      const min = Number(minStr);
      const max = Number(maxStr);
      if (!isNaN(min) && !isNaN(max)) {
        rangeExcludes.push({ $gte: min, $lte: max });
      }
    } else {
      const exact = Number(filter);
      if (!isNaN(exact)) {
        exactExcludes.push(exact);
      }
    }
  }

  query.$and = query.$and || [];

  // Exclude exact values
  if (exactExcludes.length > 0) {
    query.$and.push({
      total_funding: { $nin: exactExcludes }
    });
  }

  // Exclude ranges
  for (const range of rangeExcludes) {
    query.$and.push({
      total_funding: { $not: range }
    });
  }
}

  //latest funding amount filter

   if (latest_funding_amount) {
    const revenueConditions = [];
  
    // Example input: "2800000-3000000,3200000-4000000"
    const revenueFilters = latest_funding_amount
      .split(',')
      .map(item => item.trim())
      .filter(item => item.length > 0);
  
    for (const filter of revenueFilters) {
      if (filter.includes('-')) {
        // Handle range format: e.g. "2800000-3000000"
        const [minStr, maxStr] = filter.split('-').map(s => s.trim());
        const min = Number(minStr);
        const max = Number(maxStr);
  
        if (!isNaN(min) && !isNaN(max)) {
          revenueConditions.push({
            latest_funding_amount: {
              $gte: min,
              $lte: max
            }
          });
        }
      } else {
        // Handle exact value: e.g. "5000000"
        const exactValue = Number(filter);
        if (!isNaN(exactValue)) {
          revenueConditions.push({
            latest_funding_amount: exactValue
          });
        }
      }
    }
  
    // Apply to final MongoDB query
    if (revenueConditions.length === 1) {
      Object.assign(query, revenueConditions[0]);
    } else if (revenueConditions.length > 1) {
      query.$or = revenueConditions;
    }
  }

  if (latest_funding_amount_exclude) {
  const excludeFilters = latest_funding_amount_exclude
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  const exactExcludes = [];
  const rangeExcludes = [];

  for (const filter of excludeFilters) {
    if (filter.includes('-')) {
      const [minStr, maxStr] = filter.split('-').map(s => s.trim());
      const min = Number(minStr);
      const max = Number(maxStr);
      if (!isNaN(min) && !isNaN(max)) {
        rangeExcludes.push({ $gte: min, $lte: max });
      }
    } else {
      const exact = Number(filter);
      if (!isNaN(exact)) {
        exactExcludes.push(exact);
      }
    }
  }

  query.$and = query.$and || [];

  // Exclude exact matches
  if (exactExcludes.length > 0) {
    query.$and.push({
      latest_funding_amount: { $nin: exactExcludes }
    });
  }

  // Exclude range matches
  for (const range of rangeExcludes) {
    query.$and.push({
      latest_funding_amount: { $not: range }
    });
  }
}


  if (latest_funding) {
  const fundingArray = latest_funding
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);

  if (fundingArray.length > 0) {
    query.latest_funding = { $in: fundingArray };
  }
}

if (latest_funding_exclude) {
  const excludeArray = latest_funding_exclude
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);

  if (excludeArray.length > 0) {
    query.$and = query.$and || [];
    query.$and.push({
      latest_funding: { $nin: excludeArray }
    });
  }
}

  //last raised at filter
  if (last_raised_at) {
  const dateConditions = [];

  // Example input: "2025-01-01-2025-03-01,2024-12-01-2024-12-31,20250204"
  const dateFilters = last_raised_at
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);

  for (const filter of dateFilters) {
    if (filter.includes('-')) {
      const parts = filter.split('-');
      
      if (parts.length === 6) {
        // This handles range like "2025-01-01-2025-03-01"
        const min = Number(parts.slice(0, 3).join('')); // "20250101"
        const max = Number(parts.slice(3, 6).join('')); // "20250301"

        if (!isNaN(min) && !isNaN(max)) {
          dateConditions.push({
            last_raised_at: { $gte: min, $lte: max }
          });
        }
      } else {
        // If format is incorrect, skip
        continue;
      }
    } else {
      // Exact match like "20250204"
      const dateNum = Number(filter.replace(/-/g, ''));
      if (!isNaN(dateNum)) {
        dateConditions.push({
          last_raised_at: dateNum
        });
      }
    }
  }

  // Apply to final MongoDB query
  if (dateConditions.length === 1) {
    Object.assign(query, dateConditions[0]);
  } else if (dateConditions.length > 1) {
    query.$or = dateConditions;
  }
};

if (last_raised_at_exclude) {
  const excludeFilters = last_raised_at_exclude
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);

  const exactExcludes = [];
  const rangeExcludes = [];

  for (const filter of excludeFilters) {
    if (filter.includes('-')) {
      const parts = filter.split('-');
      if (parts.length === 6) {
        const min = Number(parts.slice(0, 3).join('')); // e.g. 20250101
        const max = Number(parts.slice(3, 6).join('')); // e.g. 20250301
        if (!isNaN(min) && !isNaN(max)) {
          rangeExcludes.push({ $gte: min, $lte: max });
        }
      }
    } else {
      const dateNum = Number(filter.replace(/-/g, '')); // clean up in case of dashes
      if (!isNaN(dateNum)) {
        exactExcludes.push(dateNum);
      }
    }
  }

  query.$and = query.$and || [];

  // Exclude exact matches
  if (exactExcludes.length > 0) {
    query.$and.push({
      last_raised_at: { $nin: exactExcludes }
    });
  }

  // Exclude date ranges
  for (const range of rangeExcludes) {
    query.$and.push({
      last_raised_at: { $not: range }
    });
  }
}

if (number_of_retail_locations) {
  const sizeValues = number_of_retail_locations.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (sizeValues.length === 1) {
    query.number_of_retail_locations = sizeValues[0]; // Exact match
  } else if (sizeValues.length > 1) {
    query.number_of_retail_locations = { $in: sizeValues }; // Multiple exact matches
  }
}

if (number_of_retail_locations_exclude) {
  const excludeValues = number_of_retail_locations_exclude.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (excludeValues.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { number_of_retail_locations: { $nin: excludeValues } }
    ];
  }
}

  
  if (keywords) {
    const searchTerms = keywords.split(',').map(term => term.trim());
    const regexPatterns = searchTerms.map(term => new RegExp(term, 'i'));
    
    query.$and = regexPatterns.map(regex => ({
      $or: [
        { company_name: regex },
        { location: regex },
        { technologies: regex },
      ]
    }));
  }

  if (email) {
      query.emails = { $ne: '', $exists: true };
    }

    if (phone) {
      query.phone = { $ne: null, $exists: true };
    };

    const userPlan = req.user.planName;
    const planLimits = {
      starter: 5,
      basic: 60,
      professional: 100,
      enterprise: Infinity
    };
    const maxPages = planLimits[userPlan] || 5;
    const LIMIT = 25;
    const currentPage = Math.max(Math.abs(Number(page)), 1);
    const shouldExclude = exclude.toLowerCase() === 'true';

    if (currentPage > maxPages) {
      return res.status(403).json({
        success: false,
        message: `Your plan allows access up to ${maxPages} pages.`
      });
    }

    // Get user's leads data
    const userLeads = await ViewLeads.findOne({ _id: req.user._id });
    const excludedIds = shouldExclude 
      ? [...(userLeads?.companyLeads?.map(lead => lead.id) || [])]
      : [];

    // First query to get the base set
    let people = await Company.find({
      ...query,
      ...(shouldExclude && { _id: { $nin: excludedIds } })
    })
    .skip((currentPage - 1) * LIMIT)
    .limit(LIMIT)
    .lean();

    // If excluding and we got less than LIMIT, fetch more
    if (shouldExclude && people.length < LIMIT) {
      const additionalNeeded = LIMIT - people.length;
      const additionalPeople = await People.find({
        ...query,
        _id: { $nin: [...excludedIds, ...people.map(p => p._id)] }
      })
      .limit(additionalNeeded)
      .lean();
      people = [...people, ...additionalPeople];
    }

    // Apply privacy filtering
    const processedPeople = people.map(person => {
      const personLead = userLeads?.companyLeads?.find(lead => 
        lead.id === person._id.toString()
      );
      
      const result = {
        ...person,
        emails: 'private & confidential',
        phone: 'private & confidential'
      };

      if (personLead) {
        if (personLead.email.unlocked === true) {
          result.emails = person.emails;
        }
        if (personLead.phone.unlocked === true) {
          result.phone = person.phone;
        }
      }

      return result;
    });

    res.status(200).json({
      success: true,
      data: processedPeople,
      currentPage,
      recordsOnPage: processedPeople.length,
      excluded: shouldExclude ? excludedIds.length : 0,
      filters: {
        email: email === 'true',
        phone: phone === 'true',
        exclude: shouldExclude
      }
    });
  
  } catch (error) {
     console.error(error);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching people data.",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
  
};




module.exports = {getAllCompanies };
