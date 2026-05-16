const csv = require('csv-parser');
const fs = require('fs');
const path = require('path');
const stream = require('stream');
const { companyBuildQuery, findCompaniesFilteredRecord } = require('../services/companyService');
const Company = require('../models/Cpmpany');
const { Parser } = require("json2csv");
const XLSX = require("xlsx");
const People = require('../models/People');
const User = require('../models/User');
const appError = require('../utils/appError');
const EnrichmentHistory = require('../models/EnrichmentHistory');
const { default: axios } = require('axios');
const pLimit = require('p-limit').default;
const cloudinary = require("cloudinary").v2;
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const TotalCredits = require('../models/TotalCredits');
const ViewLeads = require('../models/ViewLeads');
const logException = require('../utils/logException.js');
require("dotenv").config();

const s3Client = new S3Client({
  endpoint: process.env.HETZNER_ENDPOINT, // e.g., 'https://purifyx.fsn1.your-objectstorage.com'
  region: 'us-east-1', // Hetzner ignores region, but AWS SDK needs it
  credentials: {
    accessKeyId: process.env.HETZNER_ACCESS_KEY,
    secretAccessKey: process.env.HETZNER_SECRET_KEY,
  },
  forcePathStyle: true, // Required for compatibility
});

const creditsUsage = async (id, name, usedCredits, totalCredits, adminId, role) => {
  if (!id || !name || typeof totalCredits !== "number" || typeof usedCredits !== "number" || !role) {
    return { success: false, error: "Missing required parameters." };
  }

  if ((role === "manager" || role === "member") && !adminId) {
    return { success: false, error: "Admin ID is required for manager or member roles." };
  }

  try {
    const existing = await TotalCredits.findOne({ _id: id });

    if (existing) {
      existing.usedCredits += usedCredits;
      await existing.save();
      return { success: true, message: "Credits updated successfully." };
    } else {
      console.log("in the else condition");
      await TotalCredits.create({
        _id: id,
        name,
        usedCredits,
        totalCredits,
        adminId: (role === "manager" || role === "member") ? adminId : null,
        role,
      });
      return { success: true, message: "Credit log created successfully." };
    }
  } catch (error) {
    console.error("logOrUpdateUserCredits error:", error);
    return { success: false, error: "Internal server error." };
  }
};
let totalLeads;
let enrichedLeads;

const addFile = async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const columnNames = [];
  const bufferStream = new stream.PassThrough();
  bufferStream.end(req.file.buffer);

  bufferStream
    .pipe(csv())
    .on('headers', (headers) => {
      columnNames.push(...headers);
      console.log(columnNames)
      res.send(columnNames)
    })

    .on('error', (err) => {
      res.status(500).json({ error: 'Error reading CSV file' });
    });
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function safeCreateCompany(accessToken, company) {
  try {
    const response = await axios.post(
      'https://api.hubapi.com/crm/v3/objects/companies',
      { properties: company },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
      }
    );
    return { status: 'created', id: response.data.id, name: company.name };
  } catch (err) {
    const status = err.response?.status;
    const message = err.response?.data?.message || err.message;

    if (status === 429 || message.includes('ten_secondly_rolling')) {
      console.warn('Rate limit hit. Waiting 3s...');
      await sleep(3000); // Wait before retry
      return await safeCreateCompany(accessToken, company); // Retry
    }

    return { status: 'failed', name: company.name, error: message };
  }
}


const enrichData = async (req, res) => {
  try {
    // Ensure indexing is set up when the server starts
    // Ensure indexing is set up when the server starts
    await Company.syncIndexes();

    const { page = 1, ...filters } = req.query;

    const LIMIT = 25; // Number of companies per page
    const currentPage = Math.max(Number(page), 1); // Ensure the page is at least 1

    // Construct the query manually
    const query = {};

    // Optimize company_domain filtering with case-insensitive collation
    if (filters.company_domain) {
      query.company_domain = filters.company_domain.trim();
    }

    // Add other filters dynamically (assuming filters contain valid field names)
    for (const key in filters) {
      if (filters[key] && key !== "company_domain") {
        query[key] = filters[key]; // Direct equality check for indexed fields
      }
    }

    // Fetch filtered companies with sorting, pagination, and lean optimization
    const companies = await Company.find(query)
      .collation({ locale: "en", strength: 2 }) // Use collation for case-insensitive search
      .skip((currentPage - 1) * LIMIT)
      .limit(LIMIT)
      .select("company_name company_domain") // Fetch only necessary fields
      .lean(); // Improve performance by returning plain JS objects

    // Optimize counting for pagination
    const total = await Company.countDocuments(query);
    const totalPages = Math.ceil(total / LIMIT);

    if (companies.length !== 0) {
      return res.status(200).json({
        success: true,
        companies,
        totalPages,
        totalRecords: total,
        currentPage,
      });
    }


    // Calculate the total number of pages
    else if (companies.length === 0) {
      const response = await fetch('https://myapiconnect.com/api-product/incoming-webhook/enrich-company', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          api_key: 'S1T2Y4R3-L8L4A2V3-I6O7R8P9-I4A4X7G4',
          domain: req.body.domain  // Test with the same domain as Postman
        })
      });

      // Parse JSON response
      const data = await response.json();
      console.log(data.employees); // Log the response

      // Ensure data is an array before processing
      if (!Array.isArray(data.employees)) {
        return res.status(500).json({
          success: false,
          message: "Unexpected response format from external API",
        });
      };
      if (data.employees.length === 0) {
        return res.status(200).json({
          success: false,
          data: []
        })
      }
      const domain = req.body.domain.replace(/\W+/g, "_"); // Sanitize domain name
      const fileName = `company_${domain}.json`;
      const filePath = path.join("/home/externaldata", fileName);


      try {
        fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
      } catch (err) {
        console.error("Error writing to file:", err);
        return res.status(500).json({
          success: false,
          message: "Error saving data to file",
        });
      }

      // Pagination logic
      const page = parseInt(req.query.page) || 1; // Get page number from query, default to 1
      const pageSize = 25; // Number of records per page
      const totalRecords = data.employees.length; // Total number of records
      const totalPages = Math.ceil(totalRecords / pageSize); // Total pages

      // Validate page number
      if (page < 1 || page > totalPages) {
        return res.status(400).json({
          success: false,
          message: "Invalid page number",
        });
      }

      // Slice data to return only the requested page
      const paginatedData = data.employees.slice((page - 1) * pageSize, page * pageSize);

      // Return paginated response
      return res.status(200).json({
        success: true,
        currentPage: page,
        totalPages,
        totalRecords,
        data: paginatedData
      });
    }



  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching companies.",
    });
  }
};




const enrichmentCompanyApi = async (req, res) => {
  const startTime = Date.now();
  try {
    // 1. CSV Header Setup
    const allCsvHeaders = [
      { label: "Company Name", value: "company_name" },
      { label: "Company Website", value: "company_domain" },
      { label: "Company Industry", value: "industry" },
      { label: "Company Founded", value: "year_found" },
      { label: "LinkedIn URL", value: "linked_URL" },
      { label: "Facebook URL", value: "facebook_url" },
      { label: "Twitter URL", value: "twitter_url" },
      { label: "Location", value: "location" },
      { label: "Country", value: "country" },
      { label: "Company Size", value: "size_range" },
      { label: "Number of Employees", value: "size" },
      { label: "Technologies", value: "technologies" },
      { label: "Number of Retail Locations", value: "number_of_retail_locations" },
      { label: "Total Funding", value: "total_funding" },
      { label: "Latest Funding Amount", value: "latest_funding_amount" },
      { label: "Last Funding Raised At", value: "last_raised_at" },
      { label: "Annual Revnue", value: "annual_revenue" },
      { label: "Phone", value: "phone" },
      { label: "Email", value: "email" }
    ];

    // 2. Parse file and extract search values
    const file = req.file;
    const selected = req.body.selected || {};
    if (!file) return res.status(400).json({ error: "A file must be provided" });
    const filePath = file.path;

    // Parse file (xls/csv)
    const workbook = XLSX.readFile(filePath);
    const sheetName = workbook.SheetNames[0];
    const jsonData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
    const totalLeads = jsonData.length;

    const normalizedColumns = Object.keys(jsonData[0] || {}).reduce((acc, col) => {
      acc[col.toLowerCase()] = col;
      return acc;
    }, {});

    let searchField, extractedValues;
    if (normalizedColumns['company website']) {
      searchField = 'company_domain';
      extractedValues = jsonData
        .map(row => row[normalizedColumns['company website']])
        .filter(Boolean)
        .map(domain => domain.trim().toLowerCase());
    } else if (normalizedColumns['company name']) {
      searchField = 'company_name';
      extractedValues = jsonData
        .map(row => row[normalizedColumns['company name']])
        .filter(Boolean)
        .map(name => name.trim().replace(/[.,]/g, '').toLowerCase());
    } else if (normalizedColumns['company linkedin url']) {
      searchField = 'linked_URL';
      extractedValues = jsonData
        .map(row => row[normalizedColumns['company linkedin url']])
        .filter(Boolean)
        .map(url => url.trim());
    } else {
      fs.unlinkSync(filePath);
      return res.status(400).json({
        error: "No valid columns found (Company Website, Company Name, or Company LinkedIn URL)"
      });
    }

    // Clean up upload file
    fs.unlinkSync(filePath);

    // 3. Load companies in batches for memory safety
    const batchSize = 1000;
    let skip = 0;
    let allResults = [];
    while (true) {
      const query = {
        [searchField]: {
          $in: extractedValues.slice(skip, skip + batchSize)
        }
      };
      const batchResults = await Company.find(query).lean();
      allResults = allResults.concat(batchResults);
      if (batchResults.length < batchSize || skip + batchSize >= extractedValues.length) break;
      skip += batchSize;
    }
    // Company mapping
    const allCompanies = {};
    for (const doc of allResults) {
      let key = doc[searchField];
      if (typeof key === 'string') key = key.trim().toLowerCase();
      allCompanies[key] = doc;
    }

    // 4. Find team users
    const getUserToUpdate = await User.findById(req.user.id);
    if (!getUserToUpdate)
      return appError(res, 404, false, "User not found", null);

    let adminId, adminToUpdate = getUserToUpdate;
    if (getUserToUpdate.role === "admin") {
      adminId = getUserToUpdate._id;
    } else {
      if (!getUserToUpdate.adminId)
        return appError(res, 403, false, "Manager does not have an assigned admin", null);
      adminId = getUserToUpdate.adminId;
      adminToUpdate = await User.findById(adminId);
      if (!adminToUpdate)
        return appError(res, 404, false, "Admin not found", null);
    }
    const usersToUpdate = await User.find({ $or: [{ _id: adminId }, { adminId }] });
    if (!usersToUpdate.length)
      return appError(res, 404, false, "No users found under this admin", null);

    // 5. Load all ViewLeads for team
    const viewLeadsByUser = {};
    for (const user of usersToUpdate) {
      let viewLeads = await ViewLeads.findOne({ _id: user._id });
      if (!viewLeads) {
        viewLeads = new ViewLeads({
          _id: user._id,
          peopleLeads: [],
          companyLeads: [],
          adminId: user.adminId
        });
        await viewLeads.save();
      }
      viewLeadsByUser[user._id.toString()] = viewLeads;
    }

    // 6. Set plan deduction rates
    let emailDeductionPerRow = 2, phoneDeductionPerRow = 10;
    if (adminToUpdate.planName === "professional") {
      emailDeductionPerRow = 1.5; phoneDeductionPerRow = 8;
    } else if (adminToUpdate.planName === "enterprise") {
      emailDeductionPerRow = 1; phoneDeductionPerRow = 5;
    }

    // 7. Build unlock logic, matrix and rows
    let filteredHeaders = [...allCsvHeaders];
    if (selected === "email") filteredHeaders = filteredHeaders.filter(h => h.value !== "phone");
    if (selected === "phone") filteredHeaders = filteredHeaders.filter(h => h.value !== "email");
    if (!selected) filteredHeaders = filteredHeaders.filter(h => h.value !== "email" && h.value !== "phone");

    let unlockMatrix = []; // [{ companyId, unlockEmail, unlockPhone }]
    let csvRows = [];
    let validEmailCount = 0, validPhoneCount = 0;

    for (const value of extractedValues) {
      const doc = allCompanies[value] || {};
      const companyId = doc._id ? doc._id.toString() : null;
      let unlockEmail = false, unlockPhone = false;

      // Unlock/deduct only if found in DB
      if (companyId && selected) {
        // Email
        if (selected === "email" || selected === "EmailAndPhone") {
          const emailVal = doc.email || (Array.isArray(doc.emails) ? doc.emails[0] : "");
          if (emailVal && emailVal.trim() !== "") {
            let alreadyUnlocked = usersToUpdate.every(user => {
              const leads = viewLeadsByUser[user._id.toString()].companyLeads || [];
              const status = leads.find(l => l.id === companyId);
              return status && status.email && status.email.unlocked === true;
            });
            if (!alreadyUnlocked) {
              unlockEmail = true; validEmailCount++;
            }
          }
        }
        // Phone
        if (selected === "phone" || selected === "EmailAndPhone") {
          const phoneVal = doc.phone || null;
          if (phoneVal && typeof phoneVal === "string" && phoneVal.trim() !== "") {
            let alreadyUnlocked = usersToUpdate.every(user => {
              const leads = viewLeadsByUser[user._id.toString()].companyLeads || [];
              const status = leads.find(l => l.id === companyId);
              return status && status.phone && status.phone.unlocked === true;
            });
            if (!alreadyUnlocked) {
              unlockPhone = true; validPhoneCount++;
            }
          }
        }
      }
      unlockMatrix.push({ companyId, unlockEmail, unlockPhone });
    }

    // 8. Deduct credits only for new unlocks for all users
    const emailCreditsNeeded = validEmailCount * emailDeductionPerRow;
    const phoneCreditsNeeded = validPhoneCount * phoneDeductionPerRow;
    const totalDeduction = emailCreditsNeeded + phoneCreditsNeeded;

    if (selected && !usersToUpdate.every(u => u.credits >= totalDeduction)) {
      return appError(res, 400, false, "Insufficient credits for one or more team users", null);
    }

    // 9. Mark leads unlocked for all users
    for (const user of usersToUpdate) {
      let viewLeads = viewLeadsByUser[user._id.toString()];
      let updateNeeded = false;
      for (const { companyId, unlockEmail, unlockPhone } of unlockMatrix) {
        if (!companyId) continue;
        let status = viewLeads.companyLeads.find(l => l.id === companyId);
        if (!status) {
          viewLeads.companyLeads.push({
            id: companyId,
            email: unlockEmail ? { unlocked: true, addedAt: new Date() } : { unlocked: false },
            phone: unlockPhone ? { unlocked: true, addedAt: new Date() } : { unlocked: false }
          });
          updateNeeded = true;
        } else {
          if (unlockEmail && (!status.email || status.email.unlocked !== true)) {
            status.email = { unlocked: true, addedAt: new Date() }; updateNeeded = true;
          }
          if (unlockPhone && (!status.phone || status.phone.unlocked !== true)) {
            status.phone = { unlocked: true, addedAt: new Date() }; updateNeeded = true;
          }
        }
      }
      if (updateNeeded) await viewLeads.save();
    }

    // FIX: Fetch fresh ViewLeads for current user after unlocks!
    const freshUserViewLeads = await ViewLeads.findOne({ _id: req.user.id }).lean();

    // 10. Deduct credits from ALL users
    if (selected && totalDeduction > 0) {
      for (const user of usersToUpdate) {
        user.credits -= totalDeduction;
        await user.save();
        creditsUsage(user._id, user.name, totalDeduction, user.credits, user.adminId, user.role);
      }
    }

    // 11. CSV export logic — USE freshUserViewLeads for masking
    for (const value of extractedValues) {
      const doc = allCompanies[value] || {};
      const companyId = doc._id ? doc._id.toString() : null;
      let row = {};

      // Always use the **fresh** ViewLeads for current user!
      let status = null;
      if (companyId) {
        const leads = freshUserViewLeads?.companyLeads || [];
        status = leads.find(l => l.id === companyId);
      }
      const isEmailUnlocked = status && status.email && status.email.unlocked === true;
      const isPhoneUnlocked = status && status.phone && status.phone.unlocked === true;

      for (const header of filteredHeaders) {
        if (header.value === "email") {
          const emailVal = doc.email || (Array.isArray(doc.emails) ? doc.emails[0] : "");
          if (isEmailUnlocked) {
            row.email = emailVal && emailVal.trim() !== "" ? emailVal.trim() : "Not Available";
          } else {
            row.email = emailVal && emailVal.trim() !== "" ? "private & confidential" : "Not Available";
          }
        } else if (header.value === "phone") {
          const phoneVal = doc.phone || null;
          if (isPhoneUnlocked) {
            row.phone = phoneVal && typeof phoneVal === "string" && phoneVal.trim() !== ""
              ? phoneVal.trim()
              : "Not Available";
          } else {
            row.phone = phoneVal && typeof phoneVal === "string" && phoneVal.trim() !== ""
              ? "private & confidential"
              : "Not Available";
          }
        } else {
          row[header.value] = doc[header.value] !== undefined ? doc[header.value] : "";
        }
      }
      csvRows.push(row);
    }

    // 12. CSV file export
    const Parser = require('json2csv').Parser;
    const json2csvParser = new Parser({
      fields: filteredHeaders.map(header => ({
        label: header.label,
        value: header.value
      }))
    });
    const csvData = json2csvParser.parse(csvRows);

    const dataFolderPath = path.join(__dirname, "data");
    if (!fs.existsSync(dataFolderPath)) fs.mkdirSync(dataFolderPath);
    const outputFilePath = path.join(dataFolderPath, `enriched_data_${Date.now()}.csv`);
    fs.writeFileSync(outputFilePath, csvData, "utf8");

    const fileExtension = 'csv';
    const key = `enriched-data/${Date.now()}.${fileExtension}`;
    const uploadParams = {
      Bucket: process.env.HETZNER_BUCKET,
      Key: key,
      Body: fs.readFileSync(outputFilePath),
      ContentType: 'text/csv',
      ACL: 'public-read',
    };

    try {
      await s3Client.send(new PutObjectCommand(uploadParams));
      const fileUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${key}`;
      await EnrichmentHistory.create({
        name: req.body.name || 'Enrichment',
        type: req.body.type || 'company',
        status: 'complete',
        totalLeads: totalLeads,
        enrichedLeads: validEmailCount + validPhoneCount,
        fileUrl: fileUrl,
        userId: req.user.id
      });

      fs.unlinkSync(outputFilePath);

      res.status(200).json({
        message: "File processed successfully",
        downloadUrl: fileUrl,
        stats: {
          totalLeads,
          enrichedLeads: validEmailCount + validPhoneCount,
          enrichmentRate: `${((validEmailCount + validPhoneCount) / totalLeads * 100).toFixed(2)}%`,
          processingTime: `${(Date.now() - startTime) / 1000} seconds`,
          creditsDeducted: totalDeduction || 0
        }
      });
    } catch (uploadError) {
      fs.unlinkSync(outputFilePath);
      res.status(500).json({ error: "Failed to upload enriched data" });
    }
  } catch (error) {
    console.error("Error in enrichmentCompanyApi:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};







const enrichmentPeopleApi = async (req, res) => {
  const startTime = Date.now();
  console.log(req.user.credits)
  try {
    const file = req.file;
    const selected = req.body.selected || "EmailAndPhone"; // email | phone | EmailAndPhone
    let originalData = [];
    let originalHeaders = [];
    let normalizedColumns = {};
    let searchField = null;
    let extractedValues = [];
    let totalLeads = 0;

    // CSV headers
    const enrichedCsvHeaders = [
      { label: "First Name", value: "first_name" },
      { label: "Last Name", value: "last_name" },
      { label: "Job Title", value: "job_title" },
      { label: "Email", value: "business_email" },
      { label: "Phone", value: "phone_numbers" },
      { label: "Company Name", value: "company_name" },
      { label: "Company Industry", value: "company_industry" },
      { label: "Company Website", value: "company_website" },
      { label: "Company Size", value: "company_size" },
      { label: "LinkedIn URL", value: "linkedin_url" },
      { label: "Company LinkedIn URL", value: "company_linkedin_url" },
      { label: "Location", value: "company_location_name" }
    ];

    if (!file) {
      return res.status(400).json({ error: "A file must be provided" });
    }
    const filePath = file.path;
    try {
      const workbook = XLSX.readFile(filePath);
      const sheetName = workbook.SheetNames[0];
      originalData = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
      totalLeads = originalData.length;
      if (originalData.length > 0) originalHeaders = Object.keys(originalData[0]);
      normalizedColumns = Object.keys(originalData[0] || {}).reduce((acc, col) => {
        acc[col.toLowerCase()] = col;
        return acc;
      }, {});

      if (normalizedColumns['linkedin url']) {
        searchField = 'linkedin_url';
        extractedValues = originalData
          .map(row => row[normalizedColumns['linkedin url']])
          .filter(Boolean)
          .map(url => url.trim().toLowerCase());
      } else if (normalizedColumns['email address']) {
        searchField = 'business_email';
        extractedValues = originalData
          .map(row => row[normalizedColumns['email address']])
          .filter(Boolean)
          .map(email => email.trim().toLowerCase());
      } else if (normalizedColumns['first name'] && normalizedColumns['last name'] && normalizedColumns['company name']) {
        searchField = 'name_company';
        extractedValues = originalData
          .map(row => ({
            first_name: row[normalizedColumns['first name']]?.trim().toLowerCase(),
            last_name: row[normalizedColumns['last name']]?.trim().toLowerCase(),
            company_name: row[normalizedColumns['company name']]?.trim().toLowerCase()
          }))
          .filter(item => item.first_name && item.last_name && item.company_name);
      } else if (normalizedColumns['first name'] && normalizedColumns['last name'] && normalizedColumns['company website']) {
        searchField = 'name_website';
        extractedValues = originalData
          .map(row => ({
            first_name: row[normalizedColumns['first name']]?.trim().toLowerCase(),
            last_name: row[normalizedColumns['last name']]?.trim().toLowerCase(),
            company_website: row[normalizedColumns['company website']]?.trim().toLowerCase()
          }))
          .filter(item => item.first_name && item.last_name && item.company_website);
      } else {
        return res.status(400).json({
          error: "No valid columns found (LinkedIn URL, Email Address, or Name + Company combinations)"
        });
      }
    } catch (error) {
      console.error("Error processing file:", error);
      return res.status(400).json({ error: "Invalid file format" });
    }
    fs.unlinkSync(filePath);

    // Query for enrichment data
    const batchSize = 1000;
    let skip = 0;
    let allResults = [];
    while (true) {
      let query = {};
      if (searchField === 'linkedin_url' || searchField === 'business_email') {
        query = { [searchField]: { $in: extractedValues.slice(skip, skip + batchSize) } };
      } else if (searchField === 'name_company') {
        const batch = extractedValues.slice(skip, skip + batchSize);
        const firstNames = [...new Set(batch.map(i => i.first_name))];
        const lastNames = [...new Set(batch.map(i => i.last_name))];
        const companyNames = [...new Set(batch.filter(i => i.company_name).map(i => i.company_name))];
        query = {
          $and: [
            { first_name: { $in: firstNames } },
            { last_name: { $in: lastNames } },
            ...(companyNames.length > 0 ? [{ company_name: { $in: companyNames } }] : [])
          ]
        };
      } else if (searchField === 'name_website') {
        const batch = extractedValues.slice(skip, skip + batchSize);
        query = {
          $or: batch.map(item => ({
            first_name: item.first_name,
            last_name: item.last_name,
            company_website: item.company_website
          }))
        };
      }
      const batchResults = await People.find(query).lean();
      allResults = allResults.concat(batchResults);
      if (batchResults.length < batchSize || skip + batchSize >= extractedValues.length) break;
      skip += batchSize;
    }

    // Merge original and enriched data
    const mergedData = originalData.map((originalRow, i) => {
      let enrichedRecord = {};
      // 1. Try LinkedIn URL match
      if (normalizedColumns['linkedin url']) {
        const linkedinUrl = originalRow[normalizedColumns['linkedin url']]?.trim().toLowerCase();
        if (linkedinUrl) {
          enrichedRecord = allResults.find(r => r.linkedin_url?.toLowerCase() === linkedinUrl) || {};
        }
      }
      // 2. Try business_email if not found
      if (!enrichedRecord._id && normalizedColumns['email address']) {
        const email = originalRow[normalizedColumns['email address']]?.trim().toLowerCase();
        if (email) {
          enrichedRecord = allResults.find(r => r.business_email?.toLowerCase() === email) || enrichedRecord;
        }
      }
      // 3. Try name + company
      if (
        !enrichedRecord._id &&
        normalizedColumns['first name'] &&
        normalizedColumns['last name'] &&
        normalizedColumns['company name']
      ) {
        const firstName = originalRow[normalizedColumns['first name']]?.trim().toLowerCase();
        const lastName = originalRow[normalizedColumns['last name']]?.trim().toLowerCase();
        const companyName = originalRow[normalizedColumns['company name']]?.trim().toLowerCase();
        if (firstName && lastName && companyName) {
          enrichedRecord =
            allResults.find(
              r =>
                r.first_name?.toLowerCase() === firstName &&
                r.last_name?.toLowerCase() === lastName &&
                r.company_name?.toLowerCase() === companyName
            ) || enrichedRecord;
        }
      }
      // 4. Try name + website
      if (
        !enrichedRecord._id &&
        normalizedColumns['first name'] &&
        normalizedColumns['last name'] &&
        normalizedColumns['company website']
      ) {
        const firstName = originalRow[normalizedColumns['first name']]?.trim().toLowerCase();
        const lastName = originalRow[normalizedColumns['last name']]?.trim().toLowerCase();
        const companyWebsite = originalRow[normalizedColumns['company website']]?.trim().toLowerCase();
        if (firstName && lastName && companyWebsite) {
          enrichedRecord =
            allResults.find(
              r =>
                r.first_name?.toLowerCase() === firstName &&
                r.last_name?.toLowerCase() === lastName &&
                r.company_website?.toLowerCase() === companyWebsite
            ) || enrichedRecord;
        }
      }
      // Final fallback (only if none found)
      return {
        ...originalRow,
        ...enrichedRecord,
        _id: enrichedRecord._id || originalRow._id || enrichedRecord.id || originalRow.id || String(i)
      };
    });


    // Find user, admin/team, rates
    const getUserToUpdate = await User.findById(req.user.id);
    if (!getUserToUpdate) return appError(res, 404, false, "User not found", null);

    let adminId, adminToUpdate = getUserToUpdate;
    if (getUserToUpdate.role === "admin") adminId = getUserToUpdate._id;
    else if (getUserToUpdate.role === "manager") {
      if (!getUserToUpdate.adminId) return appError(res, 403, false, "Unauthorized: Manager does not have an assigned admin", null);
      adminId = getUserToUpdate.adminId;
      adminToUpdate = await User.findById(adminId);
      if (!adminToUpdate) return appError(res, 404, false, "Admin not found", null);
    }
    const usersToUpdate = await User.find({ $or: [{ _id: adminId }, { adminId }] });
    if (!usersToUpdate.length) return appError(res, 404, false, "No users found under this admin", null);

    // Deduction per plan
    let emailDeductionPerRow = 2, phoneDeductionPerRow = 10;
    if (adminToUpdate.planName === "professional") { emailDeductionPerRow = 1.5; phoneDeductionPerRow = 8; }
    else if (adminToUpdate.planName === "enterprise") { emailDeductionPerRow = 1; phoneDeductionPerRow = 5; }

    // Load all ViewLeads for the users into memory
    let viewLeadsByUser = {};
    for (const user of usersToUpdate) {
      let v = await ViewLeads.findOne({ _id: user._id });
      if (!v) {
        v = new ViewLeads({ _id: user._id, peopleLeads: [], companyLeads: [], adminId });
        await v.save();
      }
      viewLeadsByUser[user._id] = v;
    }

    // Unlock logic and credit deduction
    // 1. Lowercased set of original headers
    const lowerOrigHeaders = new Set(originalHeaders.map(h => h.toLowerCase()));

    // 2. Start with enriched headers: If CSV has the field (by value, e.g., 'first_name'), use the CSV header label, else use the enriched label
    let filteredHeaders = [];
    const usedHeaderValues = new Set();

    for (const enrichedHeader of enrichedCsvHeaders) {
      // Try to find a matching original header (case-insensitive, allows mapping "First Name" -> "first_name")
      const foundOriginalHeader = originalHeaders.find(
        h => h.toLowerCase().replace(/[\s_]/g, "") === enrichedHeader.value.toLowerCase().replace(/[\s_]/g, "")
      );
      if (foundOriginalHeader && !usedHeaderValues.has(enrichedHeader.value.toLowerCase())) {
        filteredHeaders.push({ label: enrichedHeader.label, value: enrichedHeader.value });
        usedHeaderValues.add(enrichedHeader.value.toLowerCase());
      } else if (!usedHeaderValues.has(enrichedHeader.value.toLowerCase())) {
        filteredHeaders.push({ label: enrichedHeader.label, value: enrichedHeader.value });
        usedHeaderValues.add(enrichedHeader.value.toLowerCase());
      }
    }

    // 3. Add any extra/original headers not already included
    for (const origHeader of originalHeaders) {
      // Only include if it's not mapped already (by value)
      if (
        !usedHeaderValues.has(origHeader.toLowerCase().replace(/[\s_]/g, "")) &&
        !filteredHeaders.some(fh => fh.label === origHeader)
      ) {
        filteredHeaders.push({ label: origHeader, value: origHeader });
        usedHeaderValues.add(origHeader.toLowerCase().replace(/[\s_]/g, ""));
      }
    }

    if (selected === "email") {
      filteredHeaders = filteredHeaders.filter(header => header.value.toLowerCase() !== "phone_numbers" && header.value.toLowerCase() !== "phone");
    } else if (selected === "phone") {
      filteredHeaders = filteredHeaders.filter(header => header.value.toLowerCase() !== "business_email" && header.value.toLowerCase() !== "email");
    }

    let unlockedEmail = 0, unlockedPhone = 0, totalDeduction = 0;
    let creditsLeft = Math.min(...usersToUpdate.map(u => u.credits));
    console.log(usersToUpdate,'/////////////////////////////////')
    for (const [idx, row] of mergedData.entries()) {
      const leadId = row._id ? String(row._id) : String(idx);

      // --- EMAIL ---
      let hasEmail = row.business_email && row.business_email.trim() !== "";
      let alreadyUnlockedEmail = usersToUpdate.every(user =>
        (viewLeadsByUser[user._id].peopleLeads.find(l => l.id === leadId)?.email?.unlocked) === true
      );
      if (selected === "email" || selected === "EmailAndPhone") {
        if (!hasEmail) {
          for (const user of usersToUpdate) {
            let v = viewLeadsByUser[user._id];
            let found = v.peopleLeads.find(l => l.id === leadId);
            if (!found) {
              v.peopleLeads.push({
                id: leadId,
                email: { unlocked: true, addedAt: new Date() },
                phone: { unlocked: false }
              });
              await v.save();
            } else if (!found.email?.unlocked) {
              found.email = { unlocked: true, addedAt: new Date() };
              await v.save();
            }
          }
          row.business_email = ""; // just keep blank if not present
        }
        else if (!alreadyUnlockedEmail && creditsLeft >= emailDeductionPerRow) {
          for (const user of usersToUpdate) {
            let v = viewLeadsByUser[user._id];
            let found = v.peopleLeads.find(l => l.id === leadId);
            if (!found) {
              v.peopleLeads.push({
                id: leadId,
                email: { unlocked: true, addedAt: new Date() },
                phone: { unlocked: false }
              });
            } else {
              found.email = { unlocked: true, addedAt: new Date() };
            }
            await v.save();
          }
          unlockedEmail++;
          creditsLeft -= emailDeductionPerRow;
        }
        else if (alreadyUnlockedEmail) {
          // already unlocked; no action needed
        }
        else if (!alreadyUnlockedEmail) {
          row.business_email = "Insufficient credits";
        }
      }

      // --- PHONE ---
      let hasPhone = row.phone_numbers && row.phone_numbers.trim() !== "";
      let alreadyUnlockedPhone = usersToUpdate.every(user =>
        (viewLeadsByUser[user._id].peopleLeads.find(l => l.id === leadId)?.phone?.unlocked) === true
      );
      if (selected === "phone" || selected === "EmailAndPhone") {
        if (!hasPhone) {
          for (const user of usersToUpdate) {
            let v = viewLeadsByUser[user._id];
            let found = v.peopleLeads.find(l => l.id === leadId);
            if (!found) {
              v.peopleLeads.push({
                id: leadId,
                email: { unlocked: false },
                phone: { unlocked: true, addedAt: new Date() }
              });
              await v.save();
            } else if (!found.phone?.unlocked) {
              found.phone = { unlocked: true, addedAt: new Date() };
              await v.save();
            }
          }
          row.phone_numbers = "";
        }
        else if (!alreadyUnlockedPhone && creditsLeft >= phoneDeductionPerRow) {
          for (const user of usersToUpdate) {
            let v = viewLeadsByUser[user._id];
            let found = v.peopleLeads.find(l => l.id === leadId);
            if (!found) {
              v.peopleLeads.push({
                id: leadId,
                email: { unlocked: false },
                phone: { unlocked: true, addedAt: new Date() }
              });
            } else {
              found.phone = { unlocked: true, addedAt: new Date() };
            }
            await v.save();
          }
          unlockedPhone++;
          creditsLeft -= phoneDeductionPerRow;
        }
        else if (alreadyUnlockedPhone) {
          // already unlocked; no action needed
        }
        else if (!alreadyUnlockedPhone) {
          row.phone_numbers = "Insufficient credits";
        }
      }
    }

    totalDeduction = unlockedEmail * emailDeductionPerRow + unlockedPhone * phoneDeductionPerRow;

    // Deduct credits at the end (only once for unlocked leads)
    if (totalDeduction > 0) {
      for (const user of usersToUpdate) {
       
        user.credits -= totalDeduction;
        await user.save();
        creditsUsage(req.user.id, req.user.name, totalDeduction, user.credits, req.user.adminId, req.user.role);
      }
    }

    // CSV export
    const json2csvParser = new Parser({ fields: filteredHeaders });
    const csvData = json2csvParser.parse(mergedData);
  
    // Ensure each row has all filtered headers (so no undefined, no missing cols)
    for (const row of mergedData) {
      for (const header of filteredHeaders) {
        if (!row.hasOwnProperty(header.value)) {
          row[header.value] = "";
        }
      }
    }

    const dataFolderPath = path.join(__dirname, "data");
    if (!fs.existsSync(dataFolderPath)) {
      fs.mkdirSync(dataFolderPath);
    }
    const outputFilePath = path.join(dataFolderPath, `enriched_data_${Date.now()}.csv`);
    fs.writeFileSync(outputFilePath, csvData, "utf8");

    // Upload to S3
    const fileExtension = 'csv';
    const key = `enriched-data/${Date.now()}.${fileExtension}`;
    const uploadParams = {
      Bucket: process.env.HETZNER_BUCKET,
      Key: key,
      Body: fs.readFileSync(outputFilePath),
      ContentType: 'text/csv',
      ACL: 'public-read',
    };

    await s3Client.send(new PutObjectCommand(uploadParams));
    const fileUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${key}`;

    await EnrichmentHistory.create({
      name: req.body.name || 'Enrichment',
      type: req.body.type || 'people',
      status: 'complete',
      totalLeads: totalLeads,
      enrichedLeads: unlockedEmail + unlockedPhone,
      fileUrl: fileUrl,
      userId: req.user.id
    });

    fs.unlinkSync(outputFilePath);

    res.status(200).json({
      message: "File processed successfully",
      downloadUrl: fileUrl,
      stats: {
        totalLeads,
        unlockedEmail,
        unlockedPhone,
        enrichmentRate: `${((unlockedEmail + unlockedPhone) / totalLeads * 100).toFixed(2)}%`,
        processingTime: `${(Date.now() - startTime) / 1000} seconds`,
        creditsDeducted: totalDeduction || 0
      }
    });
  } catch (error) {
    console.error("Error in enrichmentPeopleApi:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};




const getEnrichmentHistory = async (req, res) => {
  try {
    const userId = req.user?._id;
    const userRole = req.user?.role;

    if (!userId) {
      return appError(res, 404, false, "Enrichment history not found", null);
    }

    // collect user ids this requester is allowed to see
    const userIdsToFetch = [userId];

    if (userRole === "admin") {
      // everyone in this workspace
      const subs = await User.find({ adminId: userId }, "_id").lean();
      userIdsToFetch.push(...subs.map((u) => u._id));
    } else if (userRole === "manager") {
      // this manager + their members
      const members = await User.find({ managerId: userId }, "_id").lean();
      userIdsToFetch.push(...members.map((u) => u._id));
    }

    const raw = await EnrichmentHistory.find({
      userId: { $in: userIdsToFetch },
    })
      .sort({ createdAt: -1 })
      .populate({ path: "userId",    select: "_id name email role" })   // owner
      .populate({ path: "adminId",   select: "_id name email role" })   // admin
      .populate({ path: "managerId", select: "_id name email role" })   // manager
      .populate({ path: "teamId",    select: "_id name" })              // <-- ensure _id + name
      .lean();

    // Optional: expose a clean `team` object for the client while keeping teamId populated
    const enrichedHistory = raw.map(({ teamId, ...rest }) => ({
      ...rest,
      team: teamId ? { _id: teamId._id, name: teamId.name } : null,
     
    }));

    return res.status(200).json({
      success: true,
      message: "Enrichment history",
      count: enrichedHistory.length,
      enrichedHistory,
    });
  } catch (error) {
    console.error("getEnrichmentHistory error:", error);
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "get enrichment history",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
    return res.status(500).json({
      success: false,
      message: "Server error while fetching enrichment history.",
      error: error?.message || error,
    });
  }
};





const pushDataToHubspot = async (req, res) => {
  const accessToken = req.headers.authorization?.split(' ')[1];
  const filePath = req.file?.path;
  const contacts = [];

  fs.createReadStream(filePath)
    .pipe(csv())
    .on('data', (row) => {
      // Automatically push all columns (fields) as HubSpot contact properties
      const cleanedRow = {};
      for (const key in row) {
        if (row[key] !== '') {
          cleanedRow[key.trim()] = row[key].trim(); // trim keys & values
        }
      }
      contacts.push(cleanedRow);
    })
    .on('end', async () => {
      const results = [];

      for (const contact of contacts) {
        if (!contact.email) {
          results.push({ status: 'skipped', reason: 'Missing email', data: contact });
          continue;
        }

        try {
          const response = await axios.post(
            'https://api.hubapi.com/crm/v3/objects/contacts',
            { properties: contact },
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
            }
          );

          results.push({
            email: contact.email,
            status: 'created',
            id: response.data.id,
          });
        } catch (err) {
          results.push({
            email: contact.email,
            status: 'failed',
            error: err.response?.data?.message || err.message,
          });
        }
      }

      fs.unlinkSync(filePath); // cleanup uploaded file

      res.status(200).json({
        message: 'CSV processed',
        created: results.filter((r) => r.status === 'created').length,
        failed: results.filter((r) => r.status === 'failed').length,
        skipped: results.filter((r) => r.status === 'skipped').length,
        results,
      });
    });
};

const getContacts = async (req, res) => {
  const accessToken = req.headers.authorization?.split(' ')[1];

  if (!accessToken) {
    return res.status(400).json({ error: 'Access token is missing' });
  }

  const properties = req.query.properties || 'email,firstname,lastname';
  const limit = req.query.limit || 10;

  try {
    const response = await axios.get(
      `https://api.hubapi.com/crm/v3/objects/contacts`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params: {
          limit,
          properties,
        },
      }
    );

    const contacts = response.data.results.map(contact => ({
      id: contact.id,
      ...contact.properties,
    }));

    res.json({ count: contacts.length, contacts });
  } catch (err) {
    console.error('Error fetching contacts:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch contacts from HubSpot' });
  }
}

const getCompanies = async (req, res) => {
  const accessToken = req.headers.authorization?.split(' ')[1];

  if (!accessToken) {
    return res.status(400).json({ error: 'Access token is missing' });
  }

  const properties = req.query.properties || 'name,domain,industry';
  const limit = req.query.limit || 100;

  try {
    const response = await axios.get(
      `https://api.hubapi.com/crm/v3/objects/companies`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params: {
          limit,
          properties,
        },
      }
    );

    const companies = response.data.results.map(company => ({
      id: company.id,
      ...company.properties,
    }));

    res.json({ count: companies.length, companies });
  } catch (err) {
    console.error('Error fetching companies:', err.response?.data || err.message);
    res.status(500).json({ error: 'Failed to fetch companies from HubSpot' });
  }
};

const pushCompaniesToHubspot = async (req, res) => {
  const accessToken = req.headers.authorization?.split(' ')[1];
  const filePath = req.file?.path;
  const companies = [];

  if (!accessToken || !filePath) {
    return res.status(400).json({ error: 'Missing access token or file' });
  }

  fs.createReadStream(filePath)
    .pipe(csv())
    .on('data', (row) => {
      const cleanedRow = {};
      for (const key in row) {
        if (row[key] !== '') {
          cleanedRow[key.trim()] = row[key].trim();
        }
      }
      companies.push(cleanedRow);
    })
    .on('end', async () => {
      const results = [];
      const limit = pLimit(5); // Lower concurrency to reduce hitting rate limit

      const tasks = companies.map((company) =>
        limit(async () => {
          if (!company.name) {
            results.push({ status: 'skipped', reason: 'Missing company name', data: company });
            return;
          }

          const result = await safeCreateCompany(accessToken, company);
          results.push(result);
        })
      );

      await Promise.allSettled(tasks);
      fs.unlinkSync(filePath);

      res.status(200).json({
        message: 'CSV processed',
        created: results.filter((r) => r.status === 'created').length,
        failed: results.filter((r) => r.status === 'failed').length,
        skipped: results.filter((r) => r.status === 'skipped').length,
        results,
      });
    });
};

const getContactsFromSalesforce = async (req, res) => {
  try {
    const SF_INSTANCE_URL = req.body.intance;
    const ACCESS_TOKEN = req.body.token
    const query = "SELECT Id, Name, Email, Phone, Account.Name FROM Contact";
    const encodedQuery = encodeURIComponent(query);

    const response = await axios.get(
      `${SF_INSTANCE_URL}/services/data/v56.0/query?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${ACCESS_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );

    console.log('Contacts:', response.data.records);
    res.send(response.data.records)
  } catch (error) {
    console.error('Error fetching contacts:', error.response?.data || error.message);
    throw error;
  }
};

const getCompaniesFromSalesforce = async (req, res) => {
  try {
    const SF_INSTANCE_URL = req.body.intance;
    const ACCESS_TOKEN = req.body.token
    const query = "SELECT Id, Name, Industry, AnnualRevenue, BillingCity, BillingCountry, Phone, Website FROM Account";
    const encodedQuery = encodeURIComponent(query);

    const response = await axios.get(
      `${SF_INSTANCE_URL}/services/data/v56.0/query?q=${encodedQuery}`,
      {
        headers: {
          'Authorization': `Bearer ${ACCESS_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );

    console.log('Companies:', response.data.records);
    res.send(response.data.records)
  } catch (error) {
    console.error('Error fetching contacts:', error.response?.data || error.message);
    throw error;
  }
};

const createCompaniesFromSalesforce = async (req, res) => {
  try {
    const SF_INSTANCE_URL = req.body.intance;
    const ACCESS_TOKEN = req.body.token


    const response = await axios.post(
      `${SF_INSTANCE_URL}/services/data/v56.0/sobjects/Account`,
      {
        Name: 'Voltic Inc',
        Industry: 'Technology',
        BillingCity: 'Delware',
        BillingCountry: 'United States',
        Phone: '+1 415-555-1234',
        Website: 'https://voltic.agency',
        AnnualRevenue: 5000000
      },
      {
        headers: {
          'Authorization': `Bearer ${ACCESS_TOKEN}`,
          'Content-Type': 'application/json'
        }
      }
    );

    console.log('Companies:', response.data);
    res.send(response.data.records)
  } catch (error) {
    console.error('Error fetching contacts:', error.response?.data || error.message);
    throw error;
  }
};

const deleteEnrichmentHistory = async (req, res) => {
  try {
    const { ids } = req.body; // Expects { ids: ["id1", "id2"] } or { ids: ["id1"] }

    // Check if IDs array exists and is not empty
    if (!ids || !Array.isArray(ids)) {
      return appError(res, 400, false, "Please provide an array of IDs to delete", null);
    }

    if (ids.length === 0) {
      return appError(res, 400, false, "No IDs provided for deletion", null);
    }

    // Find lists that match the given IDs
    const listsToDelete = await EnrichmentHistory.find({ _id: { $in: ids } });

    if (listsToDelete.length === 0) {
      return appError(res, 404, false, "No lists found with the provided IDs", null);
    }

    // Extract found IDs and file URLs
    const deleteOperations = listsToDelete.map(async (list) => {
      try {
        // Delete S3 file if it exists
        if (list.fileUrl) {
          const urlParts = list.fileUrl.split('/');
          const bucket = urlParts[3]; // Extract bucket name
          const key = urlParts.slice(4).join('/'); // Extract file key

          await s3Client.send(new DeleteObjectCommand({
            Bucket: bucket,
            Key: key
          }));
        }

        // Delete the list document
        await EnrichmentHistory.deleteOne({ _id: list._id });

        return {
          _id: list._id,
          fileDeleted: !!list.fileUrl,
          status: 'success'
        };
      } catch (error) {
        return {
          _id: list._id,
          error: error.message,
          status: 'failed'
        };
      }
    });

    // Execute all delete operations
    const results = await Promise.all(deleteOperations);

    // Count successful deletions
    const successfulDeletions = results.filter(r => r.status === 'success');
    const failedDeletions = results.filter(r => r.status === 'failed');
    // Success response
    appError(res, 200, true, "Enrichment History deleted successfully", {
      successful: successfulDeletions.length,
      failed: failedDeletions.length,
    });
  } catch (error) {
    appError(res, 500, false, "Error deleting lists", error.message);
  }
};

const updateEnrichmentListName = async (req, res) => {
  try {
    const { id } = req.params;
    const { name } = req.body;
    const userId = req.user.id;

    if (!name) {
      return res.status(400).json({ success: false, message: "List name is required." });
    }

    const findListToUpdate = await EnrichmentHistory.findById(id);

    if (!findListToUpdate) {
      return res.status(404).json({ success: false, message: "No list with this id." });
    }
    const newName = name.trim();
    const currentName = (findListToUpdate.name || "").trim();

    // Block if user tries to set the same name (case-insensitive)
    if (currentName.toLowerCase() === newName.toLowerCase()) {
      return res.status(409).json({
        success: false,
        message: "New name must be different from the current name.",
      });
    }
     const existingList = await EnrichmentHistory.findOne({ userId: userId, name });

    if (existingList) {
      return res.status(400).send({ error: "A enrichment with this name already exists for this user." });
    }

    const updatedList = await EnrichmentHistory.findByIdAndUpdate(
      id,
      { name },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      message: "Enrichment List name updated successfully.",
      data: updatedList,
    });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
};









module.exports = { addFile, enrichData, enrichmentCompanyApi, enrichmentPeopleApi, getEnrichmentHistory, pushDataToHubspot, getContacts, getCompanies, getContactsFromSalesforce, pushCompaniesToHubspot, getCompaniesFromSalesforce, createCompaniesFromSalesforce, deleteEnrichmentHistory, updateEnrichmentListName }