const People = require("../models/People");
const ViewLeads = require("../models/ViewLeads");

const getAllPeople = async (req, res) => {
  try {
    const {
      page = 1,
      company_industry,
      company_industry_exclude,
      company_industry_exact,
      job_title,
      job_title_exact,
      job_title_exclude,
      country,
      country_exclude,
      company_founded,
      company_founded_exclude,
      company_size,
      company_size_exclude,
      emails,
      phone_numbers,
      industry,
      type,
      revenue_range,
      revenue_range_exclude,
      company_name,
      company_name_exact,
      company_name_exclude,
      company_website,
      company_website_exclude,
      full_name,
      full_name_exact,
      full_name_exclude,
      company_location_name,
      company_location_name_exact,
      company_location_name_exclude,
      region,
      technologies,
      technologies_exact,
      technologies_exclude,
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
      company_postal_code,
      number_of_employees,
      number_of_employees_exclude,
      email,
      phone,
      exclude = 'false',
      remove_fields,
      keywords
    } = req.query;

    // Build query
    const query = {};
      const globalOrConditions = [];
    ////////////////////////company industry filter start//////////////////////
    let industryIncludeConditions = [];
let industryExcludeRegexConditions = [];

if (company_industry && company_industry.trim().length >= 3) {
  const industryParts = company_industry
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const partialConditions = industryParts.map(part => ({
    company_industry: new RegExp(part, 'i')  // Loose substring match
  }));

  industryIncludeConditions.push(...partialConditions);
}

if (company_industry_exact) {
  const exactParts = company_industry_exact
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  const exactConditions = exactParts.map(part => ({
    company_industry: part
  }));

  industryIncludeConditions.push(...exactConditions);
}

if (company_industry_exclude) {
  const excludeParts = company_industry_exclude
    .split(',')
    .map(part => part.trim())
    .filter(Boolean);

  // Each $not condition should wrap a regex match for exact exclusion
  industryExcludeRegexConditions = excludeParts.map(part => ({
    company_industry: { $not: new RegExp(`^${part}$`, 'i') }
  }));
}

// Build the final query
if (industryIncludeConditions.length > 0) {
      globalOrConditions.push(...industryIncludeConditions);
    }
    if (industryExcludeRegexConditions.length > 0) {
      query.$and = [...(query.$and || []), ...industryExcludeRegexConditions];
    }

 ////////////////////////////company industry filter end///////////////////

   /////////////////////////job title filter start///////////
   //////////////////////// JOB TITLE FILTER ////////////////////////
let jobTitleConditions = [];

// Handle partial matches (job_title)
if (job_title) {
  const partialTitles = job_title.split(',')
    .map(title => title.trim())
    .filter(Boolean);

  if (partialTitles.length === 1) {
    jobTitleConditions.push({ 
      job_title: { $regex: partialTitles[0], $options: 'i' } 
    });
  } else if (partialTitles.length > 1) {
    jobTitleConditions.push({
      $or: partialTitles.map(title => ({
        job_title: { $regex: title, $options: 'i' }
      }))
    });
  }
}

// Handle exact matches (job_title_exact)
if (job_title_exact) {
  const exactTitles = job_title_exact.split(',')
    .map(title => title.trim())
    .filter(Boolean);

  if (exactTitles.length === 1) {
    jobTitleConditions.push({ job_title: exactTitles[0] });
  } else if (exactTitles.length > 1) {
    jobTitleConditions.push({
      $or: exactTitles.map(title => ({ job_title: title }))
    });
  }
}

// Handle exclusions (job_title_exclude)
if (job_title_exclude) {
  const excludeTitles = job_title_exclude.split(',')
    .map(title => title.trim())
    .filter(Boolean);

  if (excludeTitles.length > 0) {
    jobTitleConditions.push({
      $and: excludeTitles.map(title => ({
        job_title: { $not: new RegExp(title, 'i') }
      }))
    });
  }
}

// Add to main query
if (jobTitleConditions.length > 0) {
  query.$and = query.$and || [];
  
  // If only one condition, add directly
  if (jobTitleConditions.length === 1) {
    query.$and.push(jobTitleConditions[0]);
  } 
  // If multiple conditions, combine with AND
  else {
    query.$and.push({ $and: jobTitleConditions });
  }
}

/////////////////////////////////job title filter end/////////////////////////////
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


   if (company_size) {
  if (typeof company_size !== 'string') {
    throw new Error('company_size must be a string in "min-max" format');
  }

  const includeSizeConditions = [];
  const includeRanges = company_size.split(',').map(s => s.trim());

  for (const rangeStr of includeRanges) {
    const parts = rangeStr.split('-');
    if (parts.length !== 2) {
      throw new Error(`Invalid company_size format "${rangeStr}". Use "min-max"`);
    }

    const min = parseInt(parts[0]);
    const max = parseInt(parts[1]);

    if (isNaN(min) || isNaN(max)) {
      throw new Error(`Non-numeric values in company_size range "${rangeStr}"`);
    }

    includeSizeConditions.push({
      $and: [
        { "company_size.min": { $lte: max } },
        { "company_size.max": { $gte: min } }
      ]
    });
  }

  if (includeSizeConditions.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { $or: includeSizeConditions }
    ];
  }
}

if (company_size_exclude) {
  if (typeof company_size_exclude !== 'string') {
    throw new Error('company_size_exclude must be a string in "min-max" format');
  }

  const excludeSizeConditions = [];
  const excludeRanges = company_size_exclude.split(',').map(s => s.trim());

  for (const rangeStr of excludeRanges) {
    const parts = rangeStr.split('-');
    if (parts.length !== 2) {
      throw new Error(`Invalid company_size_exclude format "${rangeStr}". Use "min-max"`);
    }

    const min = parseInt(parts[0]);
    const max = parseInt(parts[1]);

    if (isNaN(min) || isNaN(max)) {
      throw new Error(`Non-numeric values in company_size_exclude range "${rangeStr}"`);
    }

    excludeSizeConditions.push({
      $nor: [{
        $and: [
          { "company_size.min": { $lte: max } },
          { "company_size.max": { $gte: min } }
        ]
      }]
    });
  }

  query.$and = [
    ...(query.$and || []),
    ...excludeSizeConditions
  ];
}


    if (emails) {
      query.emails = { $regex: `^${emails}$`, $options: "i" };
    }

    if (phone_numbers) {
      query.phone_numbers = { $regex: `^${phone_numbers}$`, $options: "i" };
    }

    if (industry) {
      query.industry = { $regex: industry, $options: "i" };
    }

    if (type) {
      const types = Array.isArray(type) ? type : [type];
      query.type = { $in: types };
    }

    if (revenue_range) {
      const [minStr, maxStr] = revenue_range.split("-");
      const min = parseFloat(minStr.replace(/[^0-9.]/g, ''));
      const max = parseFloat(maxStr.replace(/[^0-9.]/g, ''));
      query.revenue = { $gte: min, $lte: max };
    }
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

    if (company_website) {
  const websites = company_website
    .split(',')
    .map(w => w.trim())
    .filter(Boolean);

  const websiteIncludeConditions = websites.map(w => ({
    company_website: { $regex: w, $options: 'i' }
  }));

  if (websiteIncludeConditions.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { $or: websiteIncludeConditions }
    ];
  }
}

if (company_website_exclude) {
  const excludeWebsites = req.query.company_website_exclude
    .split(',')
    .map(w => w.trim())
    .filter(Boolean);

  const websiteExcludeConditions = excludeWebsites.map(w => ({
    company_website: { $not: new RegExp(`^${w}$`, 'i') }
  }));

  if (websiteExcludeConditions.length > 0) {
    query.$and = [
      ...(query.$and || []),
      ...websiteExcludeConditions
    ];
  }
}

    /////////////////////full name filter start////////////////////

let fullNameIncludeConditions = [];
let fullNameExcludeRegexConditions = [];

// --------- FULL_NAME (Partial Match) ---------

if (full_name) {
  const exactEntries = full_name.split(',')
    .map(entry => entry.trim())
    .filter(Boolean);

  const exactConditions = exactEntries.map(entry => {
    const parts = entry.split(' ').filter(Boolean);
    if (parts.length === 1) {
      return {
        $or: [
          { first_name: parts[0] },
          { last_name: parts[0] }
        ]
      };
    } else if (parts.length === 2) {
      return {
        $and: [
          { first_name: parts[0] },
          { last_name: parts[1] }
        ]
      };
    }
    return null;
  }).filter(Boolean);

  fullNameIncludeConditions.push(...exactConditions);
}
// --------- FULL_NAME_EXACT (Exact Match) ---------

if (full_name_exact) {
  const exactEntries = full_name_exact
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean);

  // Separate entries into first_names and last_names arrays
  // But since you want to match first and last pairs exactly,
  // build a combined query that matches any of these pairs.

  const namePairs = exactEntries
    .map(entry => entry.split(/\s+/).filter(Boolean))
    .filter(parts => parts.length === 1 || parts.length === 2)
    .map(parts => {
      if (parts.length === 1) {
        // both first and last name same
        return { first_name: parts[0], last_name: parts[0] };
      } else {
        return { first_name: parts[0], last_name: parts[1] };
      }
    });

  // Create one big $or with all name pairs, like:
  // { $or: [ {first_name:X, last_name:Y}, {first_name:A, last_name:B}, ... ] }

  if (namePairs.length > 0) {
    fullNameIncludeConditions.push({ $or: namePairs });
  }
}


// --------- FULL_NAME_EXCLUDE (Exclusion Logic) ---------
if (full_name_exclude) {
  const excludeParts = full_name_exclude.split(',')
    .map(part => part.trim())
    .filter(Boolean);

  fullNameExcludeRegexConditions = excludeParts.map(part => {
    const parts = part.split(' ').filter(Boolean);

    if (parts.length === 1) {
      return {
        $and: [
          { first_name: { $not: new RegExp(`^${parts[0]}$`, 'i') } },
          { last_name: { $not: new RegExp(`^${parts[0]}$`, 'i') } }
        ]
      };
    } else if (parts.length === 2) {
      return {
        $and: [
          { first_name: { $not: new RegExp(`^${parts[0]}$`, 'i') } },
          { last_name: { $not: new RegExp(`^${parts[1]}$`, 'i') } }
        ]
      };
    }

    return null;
  }).filter(Boolean);
}

// --------- FINAL QUERY COMBINATION ---------
if (fullNameIncludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: fullNameIncludeConditions }
  ];
}

if (fullNameExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...fullNameExcludeRegexConditions
  ];
}




/////////////////full name filter end//////////////////

////////////////company location name filter start//////////////////
    let locationIncludeConditions = [];
let locationExcludeRegexConditions = [];

if (company_location_name) {
  const values = company_location_name
    .split(/,(?!\s)/) // Split only on commas NOT followed by space
    .map(val => val.trim())
    .filter(Boolean);

  const partialConditions = values.map(val => ({
    company_location_name: { $regex: val, $options: 'i' }
  }));

  locationIncludeConditions.push(...partialConditions);
}



if (company_location_name_exclude) {
  const excludeValues = company_location_name_exclude
    .split(/,(?!\s)/)
    .map(val => val.trim())
    .filter(Boolean);

  locationExcludeRegexConditions = excludeValues.map(val => ({
    company_location_name: { $not: new RegExp(`^${val}$`, 'i') }
  }));
}

// Combine into final query
if (locationIncludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: locationIncludeConditions },
    ...locationExcludeRegexConditions
  ];
}

////////////////company location name filter end/////////////////////////

     if (region) {
    // First normalize the string
    const input = region.trim();
    
    // Split by commas that are NOT followed by space (indicating separate values)
    const values = input.split(/,(?=\S)/) // Positive lookahead for non-whitespace
      .map(val => val.trim())
      .filter(val => val.length > 0);
  
    // Build the query
    if (values.length === 1) {
        const singleValue = values[0];
        if (singleValue.includes(',')) {
            // If the single value contains a comma, do exact match
            query.region = singleValue;
        } else {
            // For single term without comma, do partial match
            query.region = { $regex: singleValue, $options: 'i' };
        }
    } else if (values.length > 1) {
        // Handle multiple values - check each one if it needs exact or partial match
        const orConditions = values.map(val => {
            if (val.includes(',')) {
                return { region: val }; // exact match
            } else {
                return { region: { $regex: val, $options: 'i' } }; // partial match
            }
        });
        query.$or = orConditions;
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
if (technologyIncludeConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    { $or: technologyIncludeConditions }
  ];
}

if (technologyExcludeRegexConditions.length > 0) {
  query.$and = [
    ...(query.$and || []),
    ...technologyExcludeRegexConditions
  ];
}

////////////////////technologies filter end////////////////////

  if (annual_revenue) {
  const revenueConditions = [];
  const revenueFilters = annual_revenue
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);

  for (const filter of revenueFilters) {
    if (filter.includes('-')) {
      const [minStr, maxStr] = filter.split('-').map(s => s.trim());
      const min = Number(minStr);
      const max = Number(maxStr);
      if (!isNaN(min) && !isNaN(max)) {
        revenueConditions.push({
          annual_revenue: { $gte: min, $lte: max }
        });
      }
    } else {
      const exactValue = Number(filter);
      if (!isNaN(exactValue)) {
        revenueConditions.push({ annual_revenue: exactValue });
      }
    }
  }

  if (revenueConditions.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { $or: revenueConditions }
    ];
  }
}

if (annual_revenue_exclude) {
  const excludeConditions = [];
  const excludeFilters = req.query.annual_revenue_exclude
    .split(',')
    .map(item => item.trim())
    .filter(item => item.length > 0);

  for (const filter of excludeFilters) {
    if (filter.includes('-')) {
      const [minStr, maxStr] = filter.split('-').map(s => s.trim());
      const min = Number(minStr);
      const max = Number(maxStr);
      if (!isNaN(min) && !isNaN(max)) {
        excludeConditions.push({
          annual_revenue: {
            $not: { $gte: min, $lte: max }
          }
        });
      }
    } else {
      const exactValue = Number(filter);
      if (!isNaN(exactValue)) {
        excludeConditions.push({
          annual_revenue: { $ne: exactValue }
        });
      }
    }
  }

  if (excludeConditions.length > 0) {
    query.$and = [
      ...(query.$and || []),
      ...excludeConditions
    ];
  }
}


    if (company_founded) {
  const years = company_founded.toString()
    .split(',')
    .map(year => parseInt(year.trim(), 10))
    .filter(year => !isNaN(year));

  if (years.length === 1) {
    query.company_founded = years[0]; // exact match
  } else if (years.length > 1) {
    query.company_founded = { $in: years }; // multiple exact values
  }
}

if (company_founded_exclude) {
  const excludeYears = company_founded_exclude.toString()
    .split(',')
    .map(year => parseInt(year.trim(), 10))
    .filter(year => !isNaN(year));

  if (excludeYears.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { company_founded: { $nin: excludeYears } }
    ];
  }
}


    if (number_of_employees) {
      console.log("in the number of employees")
  const sizeValues = number_of_employees.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (sizeValues.length === 1) {
    query.number_of_employees = sizeValues[0]; // Exact match
  } else if (sizeValues.length > 1) {
    query.number_of_employees = { $in: sizeValues }; // Multiple exact matches
  }
}

if (number_of_employees_exclude) {
  const excludeValues = number_of_employees_exclude.split(',')
    .map(val => parseInt(val.trim(), 10))
    .filter(val => !isNaN(val));

  if (excludeValues.length > 0) {
    query.$and = [
      ...(query.$and || []),
      { number_of_employees: { $nin: excludeValues } }
    ];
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
            { first_name: value },
             { last_name: value },
             { company_industry: value },
            { full_name: value },
            { company_name: value },
            { job_title: value }
          ]
        }))
      }
    ]);
  }
}
   if (company_postal_code) {
  const postalCodes = company_postal_code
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


    if (email) {
      query.business_email = { $ne: '', $exists: true };
    }

    if (phone) {
      query.phone_numbers = { $ne: '', $exists: true };
    };

    if (keywords) {
    const searchTerms = keywords.split(',').map(term => term.trim());
    const regexPatterns = searchTerms.map(term => new RegExp(term, 'i'));
    
    query.$and = regexPatterns.map(regex => ({
      $or: [
        { company_name: regex },
        { company_location_name: regex },
        { job_title: regex },
      ]
    }));
  }

    // Plan-based pagination
    const userPlan = req.user.planName;
    const planLimits = {
      starter: 5,
      basic: 60,
      professional: 100,
      enterprise: Infinity
    };
    if (globalOrConditions.length > 0) {
      query.$or = globalOrConditions;
    }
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
      ? [...(userLeads?.peopleLeads?.map(lead => lead.id) || [])]
      : [];

    // First query to get the base set

    let people = await People.find({
      ...query,
      ...(shouldExclude && { _id: { $nin: excludedIds } })
    })
    .skip((currentPage - 1) * LIMIT)
    .limit(LIMIT)
    .lean();
console.log('Final MongoDB Query:', JSON.stringify(query, null, 2));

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
      const personLead = userLeads?.peopleLeads?.find(lead => 
        lead.id === person._id.toString()
      );
      
      const result = {
        ...person,
        business_email: 'private & confidential',
        phone_numbers: 'private & confidential'
      };

      if (personLead) {
        if (personLead.email.unlocked === true) {
          result.business_email = person.business_email;
        }
        if (personLead.phone.unlocked === true) {
          result.phone_numbers = person.phone_numbers;
        }
      }

      return result;
    });

    // Get total count for pagination
   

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

module.exports = {
  getAllPeople
};