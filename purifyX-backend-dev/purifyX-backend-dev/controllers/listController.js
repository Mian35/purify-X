
const List = require('../models/List');
const User = require('../models/User');
const appError = require('../utils/appError');
const { Parser } = require('json2csv');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { v4: uuidv4 } = require('uuid');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const Company = require('../models/Cpmpany');
const People = require('../models/People');
const TotalCredits = require('../models/TotalCredits');
const ViewLeads = require('../models/ViewLeads');
const { logOrUpdateUserCredits } = require('../utils/creditsRecord');
const { Types } = require("mongoose");
const Teams = require('../models/Teams');
const logException = require('../utils/logException.js');
const logActivity = require('../utils/logActivity.js');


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

/**
 * Convert CSV headers to Title Case without modifying data values
 * @param {Array} data - Your original dataset
 * @returns {Array} New array with formatted headers
 */
const formatCSVHeaders = (data) => {

  if (!Array.isArray(data) || data.length === 0) return [];

  return data.map(row => {
    const newRow = {};
    Object.keys(row).forEach(originalHeader => {
      // Convert header to Title Case
      const formattedHeader = originalHeader
        .toString()
        .replace(/_/g, ' ')       // Convert underscores to spaces
        .replace(/([a-z])([A-Z])/g, '$1 $2')  // Split camelCase
        .toLowerCase()
        .split(' ')
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');

      // Preserve original data value
      newRow[formattedHeader] = row[originalHeader];

    });
    return newRow;
  });
};

const creditRates = {
  starter:      { email: 2,    phone: 10 },
  basic:        { email: 2,  phone: 10  },
  professional: { email: 1.5,    phone: 8  },
  enterprise:   { email: 1,  phone: 5  }
};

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

const COMPANY_FIELDS = [
  'company_name', 'company_domain', 'industry', 'year_found', 'linked_URL',
  'facebook_url', 'twitter_url', 'location', 'country', 'size_range',
  'size', 'technologies', 'number_of_retail_locations', 'total_funding',
  'latest_funding_amount', 'last_raised_at', 'annual_revenue', 'phone', 'email'
];

const PEOPLE_FIELDS = [
  'first_name', 'last_name', 'job_title', 'business_email', 'phone_numbers',
  'company_name', 'company_industry', 'company_website', 'company_size',
  'linkedin_url', 'company_linkedin_url', 'company_location_name'
];

const createList = async (req, res) => {
  try {
    const userId = req.user.id;           // string
    const role   = req.user.role;
    const { name, source, teamId } = req.body || {};

    if (!name?.trim()) {
      return res.status(400).send({ error: "List name is required." });
    }

    // ----- tenant resolution (as you had it) -----
    let adminIdForList = null;
    let managerIdForList = null;

    if (role === "admin") {
      adminIdForList = req.user.id;          // tenant root
      managerIdForList = null;
    } else if (role === "manager") {
      adminIdForList = req.user.adminId;     // manager’s admin
      managerIdForList = null;
    } else if (role === "member") {
      adminIdForList = req.user.adminId;     // member’s admin
      managerIdForList = req.user.managerId ?? null;
    } else {
      return res.status(403).send({ error: "Unauthorized role for creating lists." });
    }

    // ----- team handling + membership check -----
    let teamIdToSave = null;

    if (typeof teamId !== "undefined" && teamId !== "") {
      if (!Types.ObjectId.isValid(teamId)) {
        return res.status(400).send({ error: "Invalid teamId." });
      }

      const team = await Teams.findById(teamId, { adminId: 1, managerId: 1, members: 1 });
      if (!team) return res.status(404).send({ error: "Team not found." });

      // same tenant/org
      if (String(team.adminId) !== String(adminIdForList)) {
        return res.status(403).send({ error: "You do not have access to this team." });
      }

      // role-based membership checks
      if (role === "manager") {
        if (String(team.managerId) !== String(userId)) {
          return res.status(403).send({ error: "You are not the manager of this team." });
        }
      } else if (role === "member") {
        const isInMembers = (team.members || []).some(m => String(m) === String(userId));
        if (!isInMembers) return res.status(403).send({ error: "You are not a member of this team." });
      }
      // admin passes via tenant check

      teamIdToSave = team._id;
    } else {
      // no teamId => individual list
      teamIdToSave = null;
    }

    // ----- NEW: per-team uniqueness (adminId + teamId + name) -----
    const existing = await List.findOne({
      adminId: adminIdForList,
      teamId: teamIdToSave,          // <— same team (or null for individual)
      name: name.trim()
    });
    if (existing) {
      return res.status(409).send({ error: "A list with this name already exists in this team." });
    }

    // ----- create -----
    const newList = await List.create({
      name: name.trim(),
      source,
      createdBy: userId,
      adminId: adminIdForList,
      managerId: managerIdForList,   // you’re keeping this; fine as a snapshot/partition key if you want
      teamId: teamIdToSave           // null (individual) or a validated team id
    });

    return res.status(201).send({ message: "List created successfully.", list: newList });
  } catch (err) {
   await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "create new list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return res.status(500).send({ error: "An error occurred while creating the list." });
  }
};

const userProjection = { _id: 1, name: 1, email: 1, role: 1 };

const listPopulate = [
  { path: "createdBy", select: "name email role" },
  { path: "teamId", select: "_id name" },
];

const fetchAndSanitizeLists = async (creatorIds) => {
  if (!creatorIds?.length) return [];

  const raw = await List.find({ createdBy: { $in: creatorIds } })
    .populate(listPopulate)
    .sort({ createdAt: -1 })
    .lean();

  return raw.map(({ adminId, managerId, teamId, ...rest }) => ({
    ...rest,
    team: teamId || null,
  }));
};


const getList = async (req, res) => {
  try {
    const loginUserId = String(req.user?._id || "");
    const role = req.user?.role;

    if (!loginUserId) {
      return res.status(404).json({ success: false, error: "User not found." });
    }
    if (!["admin", "manager", "member"].includes(role)) {
      return res.status(403).json({ success: false, error: "Unsupported role" });
    }

    // ─────────────────────────────────────────────────────────────
    // ADMIN → adminLists + managerLists + memberLists (tenant-wide)
    // ─────────────────────────────────────────────────────────────
    if (role === "admin") {
      const adminId = loginUserId;

      // Fetch all managers & members under this admin (tenant)
      const [managers, members] = await Promise.all([
        User.find({ adminId, role: "manager" }, userProjection).lean(),
        User.find({ adminId, role: "member" }, userProjection).lean(),
      ]);

      const managerIds = managers.map(u => String(u._id));
      const memberIds = members.map(u => String(u._id));

      // Pull lists for each bucket (cross-team, includes personal/no-team)
      const [adminLists, managerLists, memberLists] = await Promise.all([
        fetchAndSanitizeLists([adminId]),
        fetchAndSanitizeLists(managerIds),
        fetchAndSanitizeLists(memberIds),
      ]);

      return res.status(200).json({
        success: true,
        mode: "admin",
        adminId,
        counts: {
          adminLists: adminLists.length,
          managerLists: managerLists.length,
          memberLists: memberLists.length,
          total: adminLists.length + managerLists.length + memberLists.length,
        },
        adminLists,
        managerLists,
        memberLists,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // MANAGER → managerLists (own) + memberLists (all teams they manage)
    // ─────────────────────────────────────────────────────────────
    if (role === "manager") {
      const managerId = loginUserId;

      // Find every team this manager owns; union all member IDs across teams
      const teams = await Teams.find(
        { managerId },
        { _id: 1, members: 1 }
      ).lean();

      const memberIdSet = new Set();
      for (const t of teams) (t.members || []).forEach(m => memberIdSet.add(String(m)));
      const memberIds = [...memberIdSet];

      const [managerLists, memberLists] = await Promise.all([
        fetchAndSanitizeLists([managerId]),
        fetchAndSanitizeLists(memberIds),
      ]);

      return res.status(200).json({
        success: true,
        mode: "manager",
        managerId,
        counts: {
          managerLists: managerLists.length,
          memberLists: memberLists.length,
          total: managerLists.length + memberLists.length,
        },
        managerLists,
        memberLists,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // MEMBER → memberLists (all lists created by this member)
    // ─────────────────────────────────────────────────────────────
    if (role === "member") {
      const memberId = loginUserId;
      const memberLists = await fetchAndSanitizeLists([memberId]);

      return res.status(200).json({
        success: true,
        mode: "member",
        memberId,
        counts: {
          memberLists: memberLists.length,
          total: memberLists.length,
        },
        memberLists,
      });
    }

    // Fallback (shouldn’t reach here because of role guard above)
    return res.status(403).json({ success: false, error: "Unsupported role" });
  } catch (err) {
    
    console.error("getList error:", err);
    await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "get lists",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};





const addCompaniesToList = async (req, res) => {
  try {
    console.log(req.body);

    const { listId } = req.params;
    const { source, companyIds, peopleIds } = req.body;

    // Fetch the list by ID
    const getList = await List.findById(listId);
    if (!getList) {
      return res.status(400).json({ message: "No list with this ID" });
    }

    console.log(getList, "This is the fetched list");

    // Check if source is provided
    let updatedSource = getList.source;
    if (!updatedSource) {
      if (!source || typeof source !== "string") {
        return res.status(400).json({ message: "Please provide a valid source" });
      }
      // Update the source in the database
      getList.source = source;
      await getList.save();
      updatedSource = source;
    }

    // Validate source value
    if (updatedSource !== "Companies" && updatedSource !== "People") {
      return res.status(400).json({ message: "Invalid source value. Allowed values are 'Companies' or 'People'" });
    }

    // Validate input based on the updated source
    if (updatedSource === "Companies") {
      if (!companyIds || !Array.isArray(companyIds) || companyIds.length === 0) {
        return res.status(400).json({ message: "No people allowed in a companies list" });
      }
      if (peopleIds) {
        return res.status(400).json({ message: "peopleIds should not be provided when source is 'Companies'" });
      }
    } else if (updatedSource === "People") {
      if (!peopleIds || !Array.isArray(peopleIds) || peopleIds.length === 0) {
        return res.status(400).json({ message: "No Companies allowed in a people's list" });
      }
      if (companyIds) {
        return res.status(400).json({ message: "companyIds should not be provided when source is 'People'" });
      }
    }

    // Update the list with new IDs first
    const updatedList = await List.findByIdAndUpdate(
      listId,
      updatedSource === "Companies"
        ? { $addToSet: { company_ids: { $each: companyIds } } }
        : { $addToSet: { people_ids: { $each: peopleIds } } },
      { new: true }
    ).populate(updatedSource === "Companies" ? 'company_ids' : 'people_ids');

    // Prepare data for CSV
    let dataToExport;
    if (updatedSource === "Companies") {
      dataToExport = updatedList.company_ids.map(company => {
        const { _id, __v, ...rest } = company.toObject();
        return rest;
      });
    } else {
      dataToExport = updatedList.people_ids.map(person => {
        const { _id, __v, ...rest } = person.toObject();
        return rest;
      });
    }

    // Generate CSV
    const json2csvParser = new Parser();
    const csv = json2csvParser.parse(dataToExport);

    // Create a unique filename
    const dataFolderPath = path.join(__dirname, "data");
    if (!fs.existsSync(dataFolderPath)) {
      fs.mkdirSync(dataFolderPath);
    }

    const outputFilePath = path.join(dataFolderPath, `enriched_data_${Date.now()}.csv`);
    fs.writeFileSync(outputFilePath, csv, "utf8");



    // Upload to Cloudinary
    const fileExtension = 'csv';
    const key = `list-data/${Date.now()}.${fileExtension}`;

    const uploadParams = {
      Bucket: process.env.HETZNER_BUCKET,
      Key: key,
      Body: fs.readFileSync(outputFilePath),
      ContentType: 'text/csv',
      ACL: 'public-read',
    };
    await s3Client.send(new PutObjectCommand(uploadParams));
    const fileUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${key}`;
    // Update the list with the file URL
    const finalUpdatedList = await List.findByIdAndUpdate(
      listId,
      { fileUrl: fileUrl },
      { new: true }
    ).populate(updatedSource === "Companies" ? 'company_ids' : 'people_ids');

    // Clean up: Delete the local CSV file after upload


    // Return success response with file info
    res.status(200).json({
      message: 'Added to List successfully and CSV generated',
      data: finalUpdatedList,
      csvFile: fileUrl,
    });

  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "An error occurred", error: error.message });
  }
};





const getCompaniesList = async (req, res) => {
  try {
    console.log(req.user)
    const listId = req.params.id;

    if (!listId) {
      return res.status(400).json({
        message: "Please provide a list ID",
        data: null,
      });
    }

    // 1. Fetch the list document
    const list = await List.findById(listId).lean();
    if (!list) {
      return res.status(404).json({
        message: "No list found with this ID",
        data: null,
      });
    }

    // 2. Identify source (company or people) and config accordingly
    let ids = [];
    let Model = null;
    let leadsKey = '';
    let emailField = '';
    let phoneField = '';
    const source = (list.source || '').toLowerCase();

    if (source === 'companies' || source === 'company') {
      ids = (list.company_ids || []).map(x => x.toString());
      Model = Company;
      leadsKey = 'companyLeads';
      emailField = 'email';
      phoneField = 'phone';
    } else if (source === 'people') {
      ids = (list.people_ids || []).map(x => x.toString());
      Model = People;
      leadsKey = 'peopleLeads';
      emailField = 'business_email';
      phoneField = 'phone_numbers';
    } else {
      return res.status(400).json({
        message: "List has unknown source",
        data: null,
      });
    }

    // 3. Fetch the data for only the IDs in the list
    const docs = await Model.find({ _id: { $in: ids } }).lean();

    // 4. Fetch the user's leads status (for privacy enforcement)
    const userLeads = await ViewLeads.findOne({ _id: req.user._id }).lean();

    // 5. Helper function for display logic
    const getDisplayVal = (val, unlocked) => {
     console.log(unlocked)
      if (!unlocked) return 'private & confidential';
      if (
        val === undefined ||
        val === null ||
        (Array.isArray(val) && (val.length === 0 || !val[0] || val[0].trim() === "")) ||
        (typeof val === "string" && val.trim() === "")
      ) {
        return 'Not Available';
      }
      if (Array.isArray(val)) {
        return val[0] ? val[0].trim() : 'Not Available';
      }
      return typeof val === "string" ? val.trim() : val;
    };

    // 6. Mask private fields based on unlock status
    const processed = docs.map(entry => {
  const entryId = entry._id.toString();
  const leadStatus = userLeads?.[leadsKey]?.find(lead => lead.id === entryId);
  console.log(userLeads)

  return {
    ...entry,
    [emailField]: getDisplayVal(
      entry[emailField],
      Boolean(leadStatus?.email?.unlocked)
    ),
    [phoneField]: getDisplayVal(
      entry[phoneField],
      Boolean(leadStatus?.phone?.unlocked)
    ),
  };
});


    // 7. Respond with the list and items
    return res.status(200).json({
      message: "List found",
      data: {
        ...list,
        items: processed, // the privacy-filtered result
      },
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      message: "An error occurred while fetching the list",
      data: null,
    });
  }
};


const updateListName = async (req, res) => {
  try {
    const { id } = req.params;
    const { name } = req.body;
    const userId = req.user.id;

    if (!name) {
      return res.status(400).json({ success: false, message: "List name is required." });
    }

    const findListToUpdate = await List.findById(id);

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
     const existingList = await List.findOne({ createdBy: userId, name });

    if (existingList) {
      return res.status(400).send({ error: "A list with this name already exists for this user." });
    }
    const updatedList = await List.findByIdAndUpdate(
      id,
      { name },
      { new: true }
    );

    return res.status(200).json({
      success: true,
      message: "List name updated successfully.",
      data: updatedList,
    });
  } catch (error) {
    await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "update list name",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    console.error(error);
    return res.status(500).json({
      success: false,
      message: "Internal server error.",
    });
  }
};




const deleteList = async (req, res) => {
  try {
    const { ids } = req.body;

    // Input validation
    if (!ids || !Array.isArray(ids)) {
      return appError(res, 400, false, "Please provide an array of IDs to delete", null);
    }

    if (ids.length === 0) {
      return appError(res, 400, false, "No IDs provided for deletion", null);
    }

    // Find lists that match the given IDs
    const listsToDelete = await List.find({ _id: { $in: ids } });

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
        await List.deleteOne({ _id: list._id });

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
    appError(res, 200, true, "Lists deletion processed", {
      totalAttempted: ids.length,
      successful: successfulDeletions.length,
      failed: failedDeletions.length,
      results: results
    });

  } catch (error) {
    await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "delete list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    appError(res, 500, false, "Error deleting lists", error.message);
  }
};
const deductCreditsForList = async (req, res) => {
  console.log("inside the api")
  try {
    const listId = req.params.id;
    if (!listId) {
      return res.status(400).json({ message: "Please provide a list ID", data: null });
    }

    // Fetch the logged-in user from the token
    const userId = req.user.id;
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: "User not found", data: null });
    }

    // Determine the target adminId
    let adminId = user._id;
    if (user.role === "manager" && user.adminId) {
      adminId = user.adminId;
    }

    // Fetch all users (admin, managers & members) under this adminId
    const usersToUpdate = await User.find({ $or: [{ _id: adminId }, { adminId }] });

    if (usersToUpdate.length === 0) {
      return res.status(404).json({ message: "No users found under this admin", data: null });
    }

    // Fetch the list to determine its source
    let list = await List.findById(listId);
    if (!list) {
      return res.status(404).json({ message: "No list found with this ID", data: null });
    }

    let query = List.findById(listId);

    // Populate based on the source type
    if (list.source === "Company") {
      query = query.populate({ path: "company_ids", model: "companies" });
    } else if (list.source === "People") {
      query = query.populate({ path: "people_ids", model: "People" });
    }

    // Execute the query to get populated list
    list = await query.exec();

    // Filter valid companies or people based on email and phone presence
    let validEntries = [];
    if (list.source === "Companies") {

      validEntries = list.company_ids.filter(company =>
        !company.phone && company.phone !== "");
    } else if (list.source === "People") {
      validEntries = list.people_ids.filter(person =>
        person.business_email && person.business_email.length > 0 ||
        person.phone_numbers && person.phone_numbers.length > 0 && person.phone_numbers !== "");

    }

    if (validEntries.length === 0) {
      return res.status(404).json({ message: "No eligible entries found in the provided list", data: null });
    }

    // Deduct email and phone credits based on the admin's plan
    let emailDeduction = 2;
    let phoneDeduction = 10;

    const adminUser = usersToUpdate.find(user => user._id.toString() === adminId.toString());
    if (adminUser.planName === "professional" || adminUser.planName === "professional_annual") {
      emailDeduction = 1.5;
      phoneDeduction = 8;
    } else if (adminUser.planName === "enterprise" || adminUser.planName === "enterprise_annual") {
      emailDeduction = 1;
      phoneDeduction = 5;
    }

    // Calculate total required credits
    const totalDeduction = (emailDeduction + phoneDeduction) * validEntries.length;
    if (adminUser.credits < totalDeduction) {
      return res.status(400).json({ message: "Insufficient credits", data: null });
    }

    // Deduct credits from all associated users
    await Promise.all(
      usersToUpdate.map(user => {
        user.credits -= totalDeduction;
        return user.save();
      })
    );

    res.status(200).json({ success: true, message: "Credits deducted successfully for all eligible entries in the list" });
  } catch (error) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "delete list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    console.error(error);
    res.status(500).json({ message: "An error occurred while deducting credits", data: null });
  }
};

const addToDeductForList = async (req, res) => {
  try {
    const { listId } = req.params;
    const { source, fields = [], columns } = req.body;

    // Normalize ids by source
    const peopleIds  = req.body.peopleIds  || [];
    const companyIds = req.body.companyIds || [];
    let ids = [];
    if (source === "people") ids = Array.isArray(peopleIds) ? peopleIds : [];
    else if (source === "company") ids = Array.isArray(companyIds) ? companyIds : [];
    ids = Array.from(new Set(ids.map(x => String(x))));

    // Basic input validation
    if (!listId) return res.status(400).json({ success: false, message: "Parameter listId is required" });
    if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ success: false, message: "Invalid or empty ids array" });
    if (!["people", "company"].includes(source)) return res.status(400).json({ success: false, message: "Invalid source; must be 'people' or 'company'" });
    if (!fields.length || !fields.every(f => ["email", "phone"].includes(f)))
      return res.status(400).json({ success: false, message: "fields must include 'email' and/or 'phone'" });

    // Models & fields per source
    const Model         = source === "people" ? People : Company;
    const identifierKey = source === "people" ? "people_ids" : "company_ids";
    const leadsKey      = source === "people" ? "peopleLeads" : "companyLeads";
    const emailField    = source === "people" ? "business_email" : "email";
    const phoneField    = source === "people" ? "phone_numbers"  : "phone";

    // Auth user
    const actor = await User.findById(req.user._id).lean();
    if (!actor) return res.status(404).json({ success: false, message: "User not found" });

    // Tenant root (admin)
    const adminRootId = actor.role === "admin" ? actor._id : actor.adminId;
    if (!adminRootId) return res.status(403).json({ success: false, message: "Unauthorized: missing admin scope" });

    // List exists and matches source
    const list = await List.findById(listId);
    if (!list) return res.status(404).json({ success: false, message: "List not found" });
    if (!list.source) {
      list.source = source === "people" ? "People" : "Companies";
      await list.save();
    }
    if ((list.source === "People" && source !== "people") || (list.source === "Companies" && source !== "company")) {
      return res.status(400).json({ success: false, message: `List source is ${list.source}, but you requested ${source}` });
    }

    // IDs already present in the list
    const alreadyInListIds = (list[identifierKey] || []).map(x => String(x));
    const newIds = ids.filter(id => !alreadyInListIds.includes(id));
    const alreadyPresentIds = ids.filter(id => alreadyInListIds.includes(id));

    // Load admin, plan, and workspace users (admin + all under admin)
    const adminDoc = await User.findById(adminRootId).lean();
    if (!adminDoc) return res.status(404).json({ success: false, message: "Admin not found" });

    const usersInWorkspace = await User.find(
      { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
      { _id: 1, credits: 1 }
    ).lean();
    if (!usersInWorkspace.length) return res.status(404).json({ success: false, message: "No users found under this admin" });

    // Per-action cost by plan (NOT per-user)
    // (same as your single-unlock endpoints)
    let emailCost = 2;
    let phoneCost = 10;
    const pn = (adminDoc.planName || "").toLowerCase();
    if (pn === "professional" || pn === "professional_annual") { emailCost = 1.5; phoneCost = 8; }
    else if (pn === "enterprise" || pn === "enterprise_annual") { emailCost = 1; phoneCost = 5; }

    // Ensure a SINGLE ViewLeads doc exists for the whole workspace keyed by admin _id
    await ViewLeads.updateOne(
      { _id: adminRootId },
      { $setOnInsert: { _id: adminRootId, adminId: adminRootId, peopleLeads: [], companyLeads: [] } },
      { upsert: true }
    );

    // Read current admin-level ViewLeads once (we'll keep a local mirror and update as we go)
    let adminView = await ViewLeads.findById(adminRootId, { peopleLeads: 1, companyLeads: 1 }).lean();
    if (!adminView) return res.status(500).json({ success: false, message: "ViewLeads upsert failed unexpectedly" });

    // Helper-ish locals (inline, not external helpers)
    const adminIdStr = String(adminRootId);
    const actorIdStr = String(actor._id);
    const userIdsAll = usersInWorkspace.map(u => String(u._id));
    const creditsMap = new Map(usersInWorkspace.map(u => [String(u._id), Number(u.credits || 0)]));
    const failures = [];
    const toAddIds = [];

    // aggregate logs per user (so we can call logOrUpdateUserCredits once per user at the end)
    const perUserLog = new Map(); // userId -> { usedCredits, emailCredits, phoneCredits, totalLeadsRevealed, totalLeadsExported }
    function bumpUserLog(userId, patch) {
      const id = String(userId);
      if (!perUserLog.has(id)) perUserLog.set(id, { usedCredits: 0, emailCredits: 0, phoneCredits: 0, totalLeadsRevealed: 0, totalLeadsExported: 0 });
      const o = perUserLog.get(id);
      for (const k of Object.keys(patch)) o[k] += patch[k] || 0;
    }

    let totalDeducted = 0;
    let totalEmailCredits = 0;
    let totalPhoneCredits = 0;

    // NEW: track actor-only per-lead credits for activity logging
    const actorLeadCredits = new Map(); // idStr -> { email: number, phone: number }
    const markActorPaid = (id, field, amount) => {
      const amt = Number(amount || 0);
      if (amt <= 0) return;
      const cur = actorLeadCredits.get(id) || { email: 0, phone: 0 };
      cur[field] = Number(cur[field] || 0) + amt;
      actorLeadCredits.set(id, cur);
    };

    // Build unlock-state map from adminView for quick checks/updates
    const unlockState = new Map(); // id -> { email:{unlocked, addedAt?}, phone:{unlocked, addedAt?} }
    for (const row of (adminView[leadsKey] || [])) {
      unlockState.set(String(row.id), {
        email: (row.email && typeof row.email === "object") ? row.email : { unlocked: !!row.email },
        phone: (row.phone && typeof row.phone === "object") ? row.phone : { unlocked: !!row.phone }
      });
    }

    // Prevent re-adding if fully unlocked already (based on ADMIN doc)
    let alreadyFullyUnlocked = [];
    if (alreadyPresentIds.length) {
      if (source === "people") {
        alreadyFullyUnlocked = alreadyPresentIds.filter(id => {
          const st = unlockState.get(id);
          return st && st.email?.unlocked === true && st.phone?.unlocked === true;
        });
      } else {
        // company: consider phone only as "full"
        alreadyFullyUnlocked = alreadyPresentIds.filter(id => {
          const st = unlockState.get(id);
          return st && st.phone?.unlocked === true;
        });
      }
    }
    if (newIds.length === 0 && alreadyFullyUnlocked.length === ids.length) {
      return res.status(400).json({
        success: false,
        message: source === "people"
          ? "Cannot add the same leads again; both email and phone are already unlocked for these people."
          : "Cannot add the same leads again; phone is already unlocked for these companies.",
        duplicateIds: alreadyFullyUnlocked
      });
    }

    // Process IDs: new ones + those already present but not fully unlocked
    const unlockableOldIds = alreadyPresentIds.filter(id => !alreadyFullyUnlocked.includes(id));
    const toProcessIds = [...newIds, ...unlockableOldIds];
    if (!toProcessIds.length) {
      // nothing to process, but still add to list if any truly new ids
      if (newIds.length) {
        await List.findByIdAndUpdate(listId, { $addToSet: { [identifierKey]: { $each: newIds } } });
      }
    } else {
      // Fetch docs for toProcessIds
      const docs = await Model.find({ _id: { $in: toProcessIds } }).lean();

      // NEW: map id -> doc to pull unlocked values later for the activity log
      const docById = new Map();
      for (const d of docs) docById.set(String(d._id), d);

      for (const doc of docs) {
        const idStr = String(doc._id);

        // Ensure ViewLeads entry exists for this id on the ADMIN doc
        if (!unlockState.has(idStr)) {
          await ViewLeads.updateOne(
            { _id: adminRootId },
            { $push: { [leadsKey]: { id: idStr, email: { unlocked: false }, phone: { unlocked: false } } } }
          );
          unlockState.set(idStr, { email: { unlocked: false }, phone: { unlocked: false } });
        }

        // Read current unlock status (local mirror)
        let status = unlockState.get(idStr) || { email: { unlocked: false }, phone: { unlocked: false } };

        // Helper to read a normalized first string value
        const firstStr = (v) => {
          if (Array.isArray(v)) return (v[0] || "").toString().trim();
          if (typeof v === "string") return v.trim();
          return (v ?? "").toString().trim();
        };

        // Field: EMAIL
        if (fields.includes("email")) {
          const val = firstStr(doc[emailField]);
          if (!status.email?.unlocked) {
            if (val) {
              // Unlock transition on admin doc (positional first)
              let transitioned = false;
              const posUpd = await ViewLeads.updateOne(
                { _id: adminRootId, [`${leadsKey}.id`]: idStr, [`${leadsKey}.email.unlocked`]: { $ne: true } },
                { $set: { [`${leadsKey}.$.email.unlocked`]: true, [`${leadsKey}.$.email.addedAt`]: new Date() } }
              );
              if (posUpd.modifiedCount === 0) {
                const arrUpd = await ViewLeads.updateOne(
                  { _id: adminRootId },
                  { $set: { [`${leadsKey}.$[row].email.unlocked`]: true, [`${leadsKey}.$[row].email.addedAt`]: new Date() } },
                  { arrayFilters: [{ "row.id": idStr, "row.email.unlocked": { $ne: true } }] }
                );
                transitioned = arrUpd.modifiedCount > 0;
              } else {
                transitioned = true;
              }

              if (transitioned) {
                status.email = { unlocked: true, addedAt: new Date() };
                unlockState.set(idStr, status);

                // Deduction logic (shared-pool model)
                const cost = emailCost;

                // Latest credits snapshot from our local map
                // Compute floor among non-admins
                let floor;
                const nonAdminsCredits = userIdsAll.filter(uid => uid !== adminIdStr).map(uid => creditsMap.get(uid) ?? 0);
                floor = nonAdminsCredits.length ? Math.min(...nonAdminsCredits) : (creditsMap.get(adminIdStr) ?? 0);

                if (actor.role === "admin") {
                  const adminCredits = creditsMap.get(adminIdStr) ?? 0;
                  const adminAboveFloor = Math.max(0, adminCredits - floor);

                  if (cost <= adminAboveFloor) {
                    // Admin-only
                    const upd = await User.updateOne({ _id: adminRootId, credits: { $gte: cost } }, { $inc: { credits: -cost } });
                    if (!upd.modifiedCount) {
                      // rollback unlock (best effort)
                      await ViewLeads.updateOne(
                        { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                        { $set: { [`${leadsKey}.$.email.unlocked`]: false }, $unset: { [`${leadsKey}.$.email.addedAt`]: "" } }
                      );
                      status.email = { unlocked: false };
                      unlockState.set(idStr, status);
                      failures.push({ id: idStr, field: "email", message: "Insufficient admin credits" });
                    } else {
                      creditsMap.set(adminIdStr, adminCredits - cost);
                      totalDeducted += cost;
                      totalEmailCredits += cost;
                      bumpUserLog(adminRootId, { usedCredits: cost, emailCredits: cost, totalLeadsRevealed: 1 });
                      // NEW: actor-only credit log
                      markActorPaid(idStr, "email", cost);
                    }
                  } else {
                    // Drop admin to floor, then lockstep remainder
                    const dropToFloor = adminAboveFloor;
                    const remainder = cost - dropToFloor;

                    if (dropToFloor > 0) {
                      const a = await User.updateOne(
                        { _id: adminRootId, credits: { $gte: dropToFloor } },
                        { $inc: { credits: -dropToFloor } }
                      );
                      if (!a.modifiedCount) {
                        // rollback unlock
                        await ViewLeads.updateOne(
                          { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                          { $set: { [`${leadsKey}.$.email.unlocked`]: false }, $unset: { [`${leadsKey}.$.email.addedAt`]: "" } }
                        );
                        status.email = { unlocked: false };
                        unlockState.set(idStr, status);
                        failures.push({ id: idStr, field: "email", message: "Insufficient admin credits for drop-to-floor" });
                      } else {
                        creditsMap.set(adminIdStr, (creditsMap.get(adminIdStr) ?? 0) - dropToFloor);
                        totalDeducted += dropToFloor;
                        totalEmailCredits += dropToFloor;
                        bumpUserLog(adminRootId, { usedCredits: dropToFloor, emailCredits: dropToFloor, totalLeadsRevealed: 1 });
                        // NEW
                        markActorPaid(idStr, "email", dropToFloor);
                      }
                    }

                    // Check lockstep affordability for remainder
                    if (remainder > 0) {
                      const anyInsufficient = userIdsAll.some(uid => (creditsMap.get(uid) ?? 0) < remainder);
                      if (anyInsufficient) {
                        // rollback unlock (best effort), DO NOT roll back any previous admin-only decrement
                        await ViewLeads.updateOne(
                          { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                          { $set: { [`${leadsKey}.$.email.unlocked`]: false }, $unset: { [`${leadsKey}.$.email.addedAt`]: "" } }
                        );
                        status.email = { unlocked: false };
                        unlockState.set(idStr, status);
                        failures.push({ id: idStr, field: "email", message: "Insufficient credits for one or more users for lockstep deduction" });
                      } else {
                        await User.updateMany({ _id: { $in: userIdsAll } }, { $inc: { credits: -remainder } });
                        for (const uid of userIdsAll) {
                          creditsMap.set(uid, (creditsMap.get(uid) ?? 0) - remainder);
                          totalDeducted += remainder;
                          totalEmailCredits += remainder;
                          bumpUserLog(uid, { usedCredits: remainder, emailCredits: remainder, totalLeadsRevealed: 1 });
                        }
                        // NEW: actor is in userIdsAll
                        markActorPaid(idStr, "email", remainder);
                      }
                    }
                  }
                } else {
                  // Manager/Member spend: lockstep for everyone
                  const anyInsufficient = userIdsAll.some(uid => (creditsMap.get(uid) ?? 0) < cost);
                  if (anyInsufficient) {
                    // rollback unlock
                    await ViewLeads.updateOne(
                      { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                      { $set: { [`${leadsKey}.$.email.unlocked`]: false }, $unset: { [`${leadsKey}.$.email.addedAt`]: "" } }
                    );
                    status.email = { unlocked: false };
                    unlockState.set(idStr, status);
                    failures.push({ id: idStr, field: "email", message: "Insufficient credits for one or more users" });
                  } else {
                    await User.updateMany({ _id: { $in: userIdsAll } }, { $inc: { credits: -cost } });
                    for (const uid of userIdsAll) {
                      creditsMap.set(uid, (creditsMap.get(uid) ?? 0) - cost);
                      totalDeducted += cost;
                      totalEmailCredits += cost;
                      bumpUserLog(uid, { usedCredits: cost, emailCredits: cost, totalLeadsRevealed: 1 });
                    }
                    // NEW
                    markActorPaid(idStr, "email", cost);
                  }
                }
              }
            } else {
              // No value but not unlocked: unlock for free (workspace-level)
              const posUpd = await ViewLeads.updateOne(
                { _id: adminRootId, [`${leadsKey}.id`]: idStr, [`${leadsKey}.email.unlocked`]: { $ne: true } },
                { $set: { [`${leadsKey}.$.email.unlocked`]: true, [`${leadsKey}.$.email.addedAt`]: new Date() } }
              );
              if (posUpd.modifiedCount === 0) {
                await ViewLeads.updateOne(
                  { _id: adminRootId },
                  { $set: { [`${leadsKey}.$[row].email.unlocked`]: true, [`${leadsKey}.$[row].email.addedAt`]: new Date() } },
                  { arrayFilters: [{ "row.id": idStr, "row.email.unlocked": { $ne: true } }] }
                );
              }
              status.email = { unlocked: true, addedAt: new Date() };
              unlockState.set(idStr, status);
            }
          }
        }

        // Field: PHONE
        if (fields.includes("phone")) {
          const val = firstStr(doc[phoneField]);
          if (!status.phone?.unlocked) {
            if (val) {
              // Unlock transition on admin doc
              let transitioned = false;
              const posUpd = await ViewLeads.updateOne(
                { _id: adminRootId, [`${leadsKey}.id`]: idStr, [`${leadsKey}.phone.unlocked`]: { $ne: true } },
                { $set: { [`${leadsKey}.$.phone.unlocked`]: true, [`${leadsKey}.$.phone.addedAt`]: new Date() } }
              );
              if (posUpd.modifiedCount === 0) {
                const arrUpd = await ViewLeads.updateOne(
                  { _id: adminRootId },
                  { $set: { [`${leadsKey}.$[row].phone.unlocked`]: true, [`${leadsKey}.$[row].phone.addedAt`]: new Date() } },
                  { arrayFilters: [{ "row.id": idStr, "row.phone.unlocked": { $ne: true } }] }
                );
                transitioned = arrUpd.modifiedCount > 0;
              } else {
                transitioned = true;
              }

              if (transitioned) {
                status.phone = { unlocked: true, addedAt: new Date() };
                unlockState.set(idStr, status);

                const cost = phoneCost;

                // Latest credits snapshot from local map
                let floor;
                const nonAdminsCredits = userIdsAll.filter(uid => uid !== adminIdStr).map(uid => creditsMap.get(uid) ?? 0);
                floor = nonAdminsCredits.length ? Math.min(...nonAdminsCredits) : (creditsMap.get(adminIdStr) ?? 0);

                if (actor.role === "admin") {
                  const adminCredits = creditsMap.get(adminIdStr) ?? 0;
                  const adminAboveFloor = Math.max(0, adminCredits - floor);

                  if (cost <= adminAboveFloor) {
                    const upd = await User.updateOne({ _id: adminRootId, credits: { $gte: cost } }, { $inc: { credits: -cost } });
                    if (!upd.modifiedCount) {
                      // rollback unlock
                      await ViewLeads.updateOne(
                        { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                        { $set: { [`${leadsKey}.$.phone.unlocked`]: false }, $unset: { [`${leadsKey}.$.phone.addedAt`]: "" } }
                      );
                      status.phone = { unlocked: false };
                      unlockState.set(idStr, status);
                      failures.push({ id: idStr, field: "phone", message: "Insufficient admin credits" });
                    } else {
                      creditsMap.set(adminIdStr, adminCredits - cost);
                      totalDeducted += cost;
                      totalPhoneCredits += cost;
                      bumpUserLog(adminRootId, { usedCredits: cost, phoneCredits: cost, totalLeadsRevealed: 1 });
                      // NEW
                      markActorPaid(idStr, "phone", cost);
                    }
                  } else {
                    const dropToFloor = adminAboveFloor;
                    const remainder   = cost - dropToFloor;

                    if (dropToFloor > 0) {
                      const a = await User.updateOne(
                        { _id: adminRootId, credits: { $gte: dropToFloor } },
                        { $inc: { credits: -dropToFloor } }
                      );
                      if (!a.modifiedCount) {
                        // rollback unlock
                        await ViewLeads.updateOne(
                          { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                          { $set: { [`${leadsKey}.$.phone.unlocked`]: false }, $unset: { [`${leadsKey}.$.phone.addedAt`]: "" } }
                        );
                        status.phone = { unlocked: false };
                        unlockState.set(idStr, status);
                        failures.push({ id: idStr, field: "phone", message: "Insufficient admin credits for drop-to-floor" });
                      } else {
                        creditsMap.set(adminIdStr, (creditsMap.get(adminIdStr) ?? 0) - dropToFloor);
                        totalDeducted += dropToFloor;
                        totalPhoneCredits += dropToFloor;
                        bumpUserLog(adminRootId, { usedCredits: dropToFloor, phoneCredits: dropToFloor, totalLeadsRevealed: 1 });
                        // NEW
                        markActorPaid(idStr, "phone", dropToFloor);
                      }
                    }

                    if (remainder > 0) {
                      const anyInsufficient = userIdsAll.some(uid => (creditsMap.get(uid) ?? 0) < remainder);
                      if (anyInsufficient) {
                        // rollback unlock
                        await ViewLeads.updateOne(
                          { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                          { $set: { [`${leadsKey}.$.phone.unlocked`]: false }, $unset: { [`${leadsKey}.$.phone.addedAt`]: "" } }
                        );
                        status.phone = { unlocked: false };
                        unlockState.set(idStr, status);
                        failures.push({ id: idStr, field: "phone", message: "Insufficient credits for one or more users for lockstep deduction" });
                      } else {
                        await User.updateMany({ _id: { $in: userIdsAll } }, { $inc: { credits: -remainder } });
                        for (const uid of userIdsAll) {
                          creditsMap.set(uid, (creditsMap.get(uid) ?? 0) - remainder);
                          totalDeducted += remainder;
                          totalPhoneCredits += remainder;
                          bumpUserLog(uid, { usedCredits: remainder, phoneCredits: remainder, totalLeadsRevealed: 1 });
                        }
                        // NEW
                        markActorPaid(idStr, "phone", remainder);
                      }
                    }
                  }
                } else {
                  // Manager/Member spend: lockstep
                  const anyInsufficient = userIdsAll.some(uid => (creditsMap.get(uid) ?? 0) < cost);
                  if (anyInsufficient) {
                    // rollback unlock
                    await ViewLeads.updateOne(
                      { _id: adminRootId, [`${leadsKey}.id`]: idStr },
                      { $set: { [`${leadsKey}.$.phone.unlocked`]: false }, $unset: { [`${leadsKey}.$.phone.addedAt`]: "" } }
                    );
                    status.phone = { unlocked: false };
                    unlockState.set(idStr, status);
                    failures.push({ id: idStr, field: "phone", message: "Insufficient credits for one or more users" });
                  } else {
                    await User.updateMany({ _id: { $in: userIdsAll } }, { $inc: { credits: -cost } });
                    for (const uid of userIdsAll) {
                      creditsMap.set(uid, (creditsMap.get(uid) ?? 0) - cost);
                      totalDeducted += cost;
                      totalPhoneCredits += cost;
                      bumpUserLog(uid, { usedCredits: cost, phoneCredits: cost, totalLeadsRevealed: 1 });
                    }
                    // NEW
                    markActorPaid(idStr, "phone", cost);
                  }
                }
              }
            } else {
              // No value but not unlocked: unlock for free (workspace-level)
              const posUpd = await ViewLeads.updateOne(
                { _id: adminRootId, [`${leadsKey}.id`]: idStr, [`${leadsKey}.phone.unlocked`]: { $ne: true } },
                { $set: { [`${leadsKey}.$.phone.unlocked`]: true, [`${leadsKey}.$.phone.addedAt`]: new Date() } }
              );
              if (posUpd.modifiedCount === 0) {
                await ViewLeads.updateOne(
                  { _id: adminRootId },
                  { $set: { [`${leadsKey}.$[row].phone.unlocked`]: true, [`${leadsKey}.$[row].phone.addedAt`]: new Date() } },
                  { arrayFilters: [{ "row.id": idStr, "row.phone.unlocked": { $ne: true } }] }
                );
              }
              status.phone = { unlocked: true, addedAt: new Date() };
              unlockState.set(idStr, status);
            }
          }
        }

        // Only add to list if not already present
        if (!alreadyInListIds.includes(idStr)) toAddIds.push(doc._id);
      } // end for each doc

      // Add new ids to list (set-like)
      if (toAddIds.length) {
        await List.findByIdAndUpdate(listId, { $addToSet: { [identifierKey]: { $each: toAddIds } } });
      }
    }

    // Build CSV (based on *admin-level* unlock state)
    const updatedList = await List.findById(listId).lean();
    const allCsvIds = (updatedList[identifierKey] || []).map(x => String(x));
    const csvDocs = allCsvIds.length ? await Model.find({ _id: { $in: allCsvIds } }).lean() : [];

    // Refresh admin view for export (to reflect changes)
    adminView = await ViewLeads.findById(adminRootId, { peopleLeads: 1, companyLeads: 1 }).lean();
    const unlockedMap = new Map();
    for (const row of (adminView[leadsKey] || [])) {
      unlockedMap.set(String(row.id), {
        email: (row.email && typeof row.email === "object") ? row.email : { unlocked: !!row.email },
        phone: (row.phone && typeof row.phone === "object") ? row.phone : { unlocked: !!row.phone }
      });
    }

    const getDisplayVal = (val, unlocked) => {
      const hasVal = Array.isArray(val) ? (val.length > 0 && (val[0] || "").toString().trim() !== "")
                   : typeof val === "string" ? val.trim() !== ""
                   : !!val;
      if (!unlocked?.unlocked) return hasVal ? "private & confidential" : "Not Available";
      if (!hasVal) return "Not Available";
      if (Array.isArray(val)) return (val[0] || "").toString().trim() || "Not Available";
      return typeof val === "string" ? val.trim() : val;
    };

    // Determine columns
    let requestedColumns = Array.isArray(columns) && columns.length ? columns.filter(c => typeof c === "string") : null;
    if (!requestedColumns) {
      const sampleDoc = csvDocs[0] || {};
      requestedColumns = Object.keys(sampleDoc).filter(k => !["_id", "__v", emailField, phoneField].includes(k)).concat([emailField, phoneField]);
    } else {
      if (!requestedColumns.includes(emailField)) requestedColumns.push(emailField);
      if (!requestedColumns.includes(phoneField)) requestedColumns.push(phoneField);
    }

    const csvRows = [];
    for (const doc of csvDocs) {
      const idStr = String(doc._id);
      const unlock = unlockedMap.get(idStr) || {};
      const row = {};
      for (const col of requestedColumns) {
        if (col === emailField) row[emailField] = getDisplayVal(doc[emailField], unlock.email);
        else if (col === phoneField) row[phoneField] = getDisplayVal(doc[phoneField], unlock.phone);
        else row[col] = doc[col] !== undefined ? doc[col] : "";
      }
      csvRows.push(row);
    }

    // Generate & upload CSV (same as your existing flow)
    let downloadUrl = null;
    if (csvRows.length) {
      const columnsForCSV = Object.keys(csvRows[0]);
      const parser = new Parser({ fields: columnsForCSV });
      const csv = parser.parse(csvRows);

      const tmpPath = path.join(os.tmpdir(), `leads-${Date.now()}-${uuidv4()}.csv`);
      fs.writeFileSync(tmpPath, csv, "utf8");

      const s3Key = `leads-export/${Date.now()}-${uuidv4()}.csv`;
      await s3Client.send(new PutObjectCommand({
        Bucket: process.env.HETZNER_BUCKET,
        Key: s3Key,
        Body: fs.readFileSync(tmpPath),
        ContentType: "text/csv",
        ACL: "public-read"
      }));
      fs.unlinkSync(tmpPath);
      downloadUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${s3Key}`;
    }
    await List.findByIdAndUpdate(listId,{fileUrl: downloadUrl})
    // Persist per-user aggregated logs
    for (const [uid, stats] of perUserLog.entries()) {
      await logOrUpdateUserCredits(uid, {
        usedCredits: stats.usedCredits,
        phoneCredits: stats.phoneCredits,
        emailCredits: stats.emailCredits,
        totalLeadsRevealed: stats.totalLeadsRevealed,
        totalLeadsExported: csvRows.length // export count once for every user who paid
      });
    }

    // NEW: Activity log with actor-only, per-lead minimal details
    try {
      // Build simple unlocked values (actual values if unlocked, otherwise "Not Available")
      const leadsForActivity = [];
      for (const [leadId, cred] of actorLeadCredits.entries()) {
        // Prefer csvDocs map (covers all list leads); fallback to earlier processed docs if needed
        let doc = csvDocs.find(d => String(d._id) === leadId);
        // If not found in csvDocs (very rare), no extra fetch — just log Not Available
        const unlock = unlockedMap.get(leadId) || {};
        const emailUnlocked = !!(unlock.email && unlock.email.unlocked);
        const phoneUnlocked = !!(unlock.phone && unlock.phone.unlocked);

        const pickFirst = (v) => {
          if (!doc) return "";
          const raw = doc[v];
          if (Array.isArray(raw)) return (raw[0] || "").toString().trim();
          if (typeof raw === "string") return raw.trim();
          return (raw ?? "").toString().trim();
        };

        const emailVal = emailUnlocked ? (pickFirst(emailField) || "Not Available") : "Not Available";
        const phoneVal = phoneUnlocked ? (pickFirst(phoneField) || "Not Available") : "Not Available";

        leadsForActivity.push({
          source,
          id: leadId,
          creditsDeducted: {
            email: Number(cred.email || 0),
            phone: Number(cred.phone || 0)
          },
          unlocked: {
            email: emailVal,
            phone: phoneVal
          }
        });
      }

      await logActivity({
        action: "add leads to list export",
        description: {
          source,
          numberOfLeadsExported: csvRows.length,
          leads: leadsForActivity
        },
        clientEmail: req.user.email || "",
        plan: actor.planName || "starter",
        adminId: actor.role === "admin" ? actor._id : actor.adminId,
        portal: "Client",
      });
    } catch (logErr) {
      // don't block the request on logging issues
      console.error("Activity log failed:", logErr?.message || logErr);
    }

    // Remaining credits for actor (from local map, reflects our updates)
    const remainingCredits = creditsMap.get(actorIdStr) ?? (await User.findById(actor._id).lean())?.credits ?? 0;

    return res.status(200).json({
      success: true,
      downloadUrl,
      message: `Exported ${csvRows.length} leads from the list.`,
      stats: {
        rowsExported: csvRows.length,
        failures,
        creditsDeducted: totalDeducted,
        totalEmailCredits,
        totalPhoneCredits,
        remainingCredits
      }
    });
  } catch (err) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "add leads to list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    console.error("Error in addToDeductForList:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === "development" ? err.message : undefined
    });
  }
};



const exportLeadsToAnotherList = async (req, res) => {
  try {
    const { sourceListId, destListId, leadIds } = req.body;
    if (!sourceListId || !destListId || !Array.isArray(leadIds) || !leadIds.length) {
      return res.status(400).json({
        success: false,
        message: "sourceListId, destListId, and leadIds (array) are all required."
      });
    }

    // Fetch both lists
    const [sourceList, destList] = await Promise.all([
      List.findById(sourceListId).lean(),
      List.findById(destListId)
    ]);

    if (!sourceList || !destList) {
      return res.status(404).json({
        success: false,
        message: "Source or destination list not found."
      });
    }

    // Check source type
    const srcType = (sourceList.source || '').toLowerCase();
    const destType = (destList.source || '').toLowerCase();

    if (!srcType || !destType || !['companies', 'people'].includes(srcType) || srcType !== destType) {
      return res.status(400).json({
        success: false,
        message: `Source and destination lists must both have a valid and matching source ("Companies" or "People").`
      });
    }

    // Select keys
    let sourceIds = [];
    let destKey = '';
    let Model = null;
    let csvFields = [];
    let emailField = '';
    let phoneField = '';
    let viewLeadsKey = '';
    if (srcType === 'companies') {
      sourceIds = (sourceList.company_ids || []).map(x => x.toString());
      destKey = 'company_ids';
      Model = Company;
      csvFields = [
        'company_name', 'company_domain', 'industry', 'year_found', 'linked_URL',
        'facebook_url', 'twitter_url', 'location', 'country', 'size_range',
        'size', 'technologies', 'number_of_retail_locations', 'total_funding',
        'latest_funding_amount', 'last_raised_at', 'annual_revenue', 'phone', 'email'
      ];
      emailField = 'email';
      phoneField = 'phone';
      viewLeadsKey = 'companyLeads';
    } else {
      sourceIds = (sourceList.people_ids || []).map(x => x.toString());
      destKey = 'people_ids';
      Model = People;
      csvFields = [
        'first_name', 'last_name', 'job_title', 'business_email', 'phone_numbers',
        'company_name', 'company_industry', 'company_website', 'company_size',
        'linkedin_url', 'company_linkedin_url', 'company_location_name'
      ];
      emailField = 'business_email';
      phoneField = 'phone_numbers';
      viewLeadsKey = 'peopleLeads';
    }

    // Filter: only add IDs that exist in the source list
    const validLeadIds = leadIds
      .map(id => id.toString())
      .filter(id => sourceIds.includes(id));

    if (!validLeadIds.length) {
      return res.status(400).json({
        success: false,
        message: "None of the requested leads exist in the source list."
      });
    }

    // Get current destination IDs
    const destIds = (destList[destKey] || []).map(x => x.toString());
    // Filter IDs not already present
    const idsToAdd = validLeadIds.filter(id => !destIds.includes(id));
    const skipped = validLeadIds.length - idsToAdd.length;

    // If nothing to add
    if (!idsToAdd.length) {
      return res.status(200).json({
        success: true,
        message: "No new leads to add. All requested leads are already present in the destination list.",
        added: 0,
        skipped,
        updatedList: destList
      });
    }

    // Add IDs (no duplicates)
    await List.findByIdAndUpdate(
      destListId,
      { $addToSet: { [destKey]: { $each: idsToAdd } } }
    );

    // Fetch the updated list
    const updatedList = await List.findById(destListId).lean();

    // --- MASKED CSV GENERATION BASED ON VIEWLEADS ---
    const allLeadIds = (updatedList[destKey] || []).map(x => x.toString());
    const allLeads = await Model.find({ _id: { $in: allLeadIds } }).lean();
    const userViewLeads = await ViewLeads.findOne({ _id: req.user._id }).lean();

    // Helper function
    function isUnlocked(viewLeads, arrayKey, id, field) {
      if (!viewLeads || !viewLeads[arrayKey]) return false;
      const entry = viewLeads[arrayKey].find(l => l.id === id);
      return entry && entry[field] && entry[field].unlocked === true;
    }

    // Prepare CSV data
    const csvRows = [];
    for (const doc of allLeads) {
      const docId = doc._id.toString();
      const row = {};

      for (const field of csvFields) {
        if (field === emailField) {
          const unlocked = isUnlocked(userViewLeads, viewLeadsKey, docId, "email");
          let val = doc[emailField];
          if (
            val === undefined || val === null || val === "" ||
            (Array.isArray(val) && (!val[0] || val[0] === ""))
          ) {
            row[emailField] = "Not Available";
          } else if (unlocked) {
            row[emailField] = Array.isArray(val) ? val[0] : val;
          } else {
            row[emailField] = "private & confidential";
          }
        } else if (field === phoneField) {
          const unlocked = isUnlocked(userViewLeads, viewLeadsKey, docId, "phone");
          let val = doc[phoneField];
          if (
            val === undefined || val === null || val === "" ||
            (Array.isArray(val) && (!val[0] || val[0] === ""))
          ) {
            row[phoneField] = "Not Available";
          } else if (unlocked) {
            row[phoneField] = Array.isArray(val) ? val[0] : val;
          } else {
            row[phoneField] = "private & confidential";
          }
        } else {
          row[field] = doc[field] !== undefined ? doc[field] : '';
        }
      }

      csvRows.push(row);
    }

    let downloadUrl = null;
    if (csvRows.length) {
      const parser = new Parser({ fields: csvFields });
      const csv = parser.parse(csvRows);

      const tmpPath = path.join(os.tmpdir(), `leads-${Date.now()}-${uuidv4()}.csv`);
      fs.writeFileSync(tmpPath, csv, 'utf8');

      const s3Key = `leads-export/${Date.now()}-${destListId}.csv`;
      await s3Client.send(new PutObjectCommand({
        Bucket: process.env.HETZNER_BUCKET,
        Key: s3Key,
        Body: fs.readFileSync(tmpPath),
        ContentType: 'text/csv',
        ACL: 'public-read'
      }));
      fs.unlinkSync(tmpPath);

      downloadUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${s3Key}`;
      // Update fileUrl on list
      await List.findByIdAndUpdate(destListId, { $set: { fileUrl: downloadUrl } });
    }

    // Fetch the final up-to-date list
    const refreshedList = await List.findById(destListId).lean();

    return res.status(200).json({
      success: true,
      message: `Successfully exported ${idsToAdd.length} lead(s) to the destination list.`,
      added: idsToAdd.length,
      skipped,
      fileUrl: downloadUrl,
      updatedList: refreshedList
    });

  } catch (err) {
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "export leads to other list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    console.error("Error in exportLeadsToAnotherList:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};

const removeLeadsFromList = async (req, res) => {
  try {
    const { listId, leadIds } = req.body;

    if (!listId || !Array.isArray(leadIds) || !leadIds.length) {
      return res.status(400).json({
        success: false,
        message: "Both listId and leadIds (non-empty array) are required."
      });
    }

    // Fetch list
    const list = await List.findById(listId);
    if (!list) {
      return res.status(404).json({
        success: false,
        message: "List not found."
      });
    }

    // Determine key based on source
    const sourceType = (list.source || '').toLowerCase();
    let key, Model, emailField, phoneField;
    if (sourceType === "companies") {
      key = "company_ids";
      Model = Company;
      emailField = "email";
      phoneField = "phone";
    } else if (sourceType === "people") {
      key = "people_ids";
      Model = People;
      emailField = "business_email";
      phoneField = "phone_numbers";
    } else {
      return res.status(400).json({
        success: false,
        message: "List source is not valid (should be 'Companies' or 'People')."
      });
    }

    // Remove the leads
    const idsToRemove = leadIds.map(id => id.toString());
    const beforeCount = (list[key] || []).length;
    await List.findByIdAndUpdate(
      listId,
      { $pull: { [key]: { $in: idsToRemove } } }
    );

    // Fetch the updated list
    const updatedList = await List.findById(listId).lean();
    const afterCount = (updatedList[key] || []).length;

    // ========== CSV Export Section ==========
    // 1. Get all current IDs
    const allIds = (updatedList[key] || []).map(x => x.toString());
    // 2. Get the latest docs
    const docs = await Model.find({ _id: { $in: allIds } }).lean();

    // 3. Fetch the user's ViewLeads
    const userLeads = await ViewLeads.findOne({ _id: req.user._id }).lean();

    // 4. Helper to check unlock status
    function isUnlocked(userLeads, leadsKey, id, field) {
      if (!userLeads || !userLeads[leadsKey]) return false;
      const found = userLeads[leadsKey].find(l => l.id === id);
      return found && found[field] && found[field].unlocked === true;
    }

    // 5. Format CSV rows (mask as needed)
    const csvRows = [];
    for (const doc of docs) {
      const docId = doc._id.toString();
      const row = {};

      for (const [k, v] of Object.entries(doc)) {
        if (k === '_id' || k === '__v') continue;
        row[k] = v;
      }

      // Mask email
      let emailVal = doc[emailField];
      if (
        emailVal === undefined || emailVal === null ||
        (Array.isArray(emailVal) && (emailVal.length === 0 || !emailVal[0] || emailVal[0].trim() === "")) ||
        (typeof emailVal === "string" && emailVal.trim() === "")
      ) {
        row[emailField] = "Not Available";
      } else if (isUnlocked(userLeads, key === "company_ids" ? "companyLeads" : "peopleLeads", docId, "email")) {
        row[emailField] = Array.isArray(emailVal) ? emailVal[0] : emailVal;
      } else {
        row[emailField] = "private & confidential";
      }

      // Mask phone
      let phoneVal = doc[phoneField];
      if (
        phoneVal === undefined || phoneVal === null ||
        (Array.isArray(phoneVal) && (phoneVal.length === 0 || !phoneVal[0] || phoneVal[0].trim() === "")) ||
        (typeof phoneVal === "string" && phoneVal.trim() === "")
      ) {
        row[phoneField] = "Not Available";
      } else if (isUnlocked(userLeads, key === "company_ids" ? "companyLeads" : "peopleLeads", docId, "phone")) {
        row[phoneField] = Array.isArray(phoneVal) ? phoneVal[0] : phoneVal;
      } else {
        row[phoneField] = "private & confidential";
      }

      csvRows.push(row);
    }

    // 6. Generate and upload CSV
    let downloadUrl = null;
    if (csvRows.length) {
      const columns = Object.keys(csvRows[0]);
      const parser  = new Parser({ fields: columns });
      const csv     = parser.parse(csvRows);

      const tmpPath = path.join(os.tmpdir(), `leads-${Date.now()}-${uuidv4()}.csv`);
      fs.writeFileSync(tmpPath, csv, 'utf8');

      const s3Key = `leads-export/${Date.now()}-${uuidv4()}.csv`;
      await s3Client.send(new PutObjectCommand({
        Bucket:      process.env.HETZNER_BUCKET,
        Key:         s3Key,
        Body:        fs.readFileSync(tmpPath),
        ContentType: 'text/csv',
        ACL:         'public-read'
      }));
      fs.unlinkSync(tmpPath);

      downloadUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${s3Key}`;
    }

    // 7. Save fileUrl in List
    await List.findByIdAndUpdate(
      listId,
      { $set: { fileUrl: downloadUrl } }
    );

    return res.status(200).json({
      success: true,
      message: `Removed ${beforeCount - afterCount} lead(s) from the list and refreshed the CSV export.`,
      removed: beforeCount - afterCount,
      updatedList: {
        ...updatedList,
        fileUrl: downloadUrl
      }
    });
  } catch (err) {
    console.error("Error in removeLeadsFromList:", err);
    await logException({
         url: req.originalUrl,
         request: req.body,
         func: "remove leads from list",   // hardcoded function name/message
         clientEmail: req.user.email || "",
          adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: err,
       })
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};




const getSpecficList = async (req, res) => {
try {
    const loginUserId = String(req.user?._id || "");
    const role = req.user?.role;

    if (!loginUserId) {
      return res.status(404).json({ success: false, error: "User not found." });
    }
    if (!["admin", "manager", "member"].includes(role)) {
      return res.status(403).json({ success: false, error: "Unsupported role" });
    }

    // ─────────────────────────────────────────────────────────────
    // Source filter (People | Companies). Default to Companies.
    // ─────────────────────────────────────────────────────────────
    let { source } = req.query;
    if (source !== "People" && source !== "Companies") {
      source = "Companies";
    }

    // Helper: fetch lists for given creators, filtered by source, newest first,
    // and include creator + team details
    const findListsByCreators = async (creatorIds) => {
      if (!creatorIds?.length) return [];
      return List.find({ createdBy: { $in: creatorIds }, source })
        .select({ name: 1, _id: 1 })
        .populate("teamId", "name")
        .sort({ createdAt: -1 })
        .lean();
    };

    // ─────────────────────────────────────────────────────────────
    // ADMIN → adminLists + managerLists + memberLists (tenant-wide)
    // ─────────────────────────────────────────────────────────────
    if (role === "admin") {
      const adminId = loginUserId;

      // All managers & members under this admin (across teams)
      const [managers, members] = await Promise.all([
        User.find({ adminId, role: "manager" }, { _id: 1 }).lean(),
        User.find({ adminId, role: "member" }, { _id: 1 }).lean(),
      ]);

      const managerIds = managers.map(u => String(u._id));
      const memberIds  = members.map(u => String(u._id));

      const [adminLists, managerLists, memberLists] = await Promise.all([
        findListsByCreators([adminId]),
        findListsByCreators(managerIds),
        findListsByCreators(memberIds),
      ]);

      return res.status(200).json({
        success: true,
        mode: "admin",
        source,              // echo applied source
        adminId,
        counts: {
          adminLists: adminLists.length,
          managerLists: managerLists.length,
          memberLists: memberLists.length,
          total: adminLists.length + managerLists.length + memberLists.length,
        },
        adminLists,
        managerLists,
        memberLists,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // MANAGER → managerLists (own) + memberLists (all teams they manage)
    // ─────────────────────────────────────────────────────────────
    if (role === "manager") {
      const managerId = loginUserId;

      // Gather all member IDs across teams this manager owns
      const teams = await Teams.find({ managerId }, { _id: 1, members: 1 }).lean();
      const memberIdSet = new Set();
      for (const t of teams) (t.members || []).forEach(m => memberIdSet.add(String(m)));
      const memberIds = [...memberIdSet];

      const [managerLists, memberLists] = await Promise.all([
        findListsByCreators([managerId]),
        findListsByCreators(memberIds),
      ]);

      return res.status(200).json({
        success: true,
        mode: "manager",
        source,
        managerId,
        counts: {
          managerLists: managerLists.length,
          memberLists: memberLists.length,
          total: managerLists.length + memberLists.length,
        },
        managerLists,
        memberLists,
      });
    }

    // ─────────────────────────────────────────────────────────────
    // MEMBER → memberLists (all lists created by this member)
    // ─────────────────────────────────────────────────────────────
    if (role === "member") {
      const memberId = loginUserId;
      const memberLists = await findListsByCreators([memberId]);

      return res.status(200).json({
        success: true,
        mode: "member",
        source,
        memberId,
        counts: {
          memberLists: memberLists.length,
          total: memberLists.length,
        },
        memberLists,
      });
    }

    // Fallback (shouldn’t hit because of guard above)
    return res.status(403).json({ success: false, error: "Unsupported role" });
  } catch (err) {
    console.error("getList error:", err);
    await logException({
      url: req.originalUrl,
       method: req.method,
      request: req.body,
      func: "get lists by source",
      clientEmail: req.user.email || "",
      adminId: req.user?.role === "admin" ? req.user?.id : req.user?.adminId,
      plan: req.user.planName,
      error: err,
    });
    return res.status(500).json({ success: false, error: "Internal server error" });
  }
};











module.exports = { createList, getList, addCompaniesToList, getCompaniesList, updateListName, deleteList, deductCreditsForList, addToDeductForList, exportLeadsToAnotherList, removeLeadsFromList, getSpecficList }
