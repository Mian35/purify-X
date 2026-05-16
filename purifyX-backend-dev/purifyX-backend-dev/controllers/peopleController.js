const People = require('../models/People');
const TotalCredits = require('../models/TotalCredits');
const User = require('../models/User');
const ViewLeads = require('../models/ViewLeads');
const {peopleBuildQuery,findPeopleFilteredRecord} = require("../services/peopleService");
const appError = require("../utils/appError");
const redisClient = require("../utils/redis");
const crypto = require("crypto");
const {logOrUpdateUserCredits} = require('../utils/creditsRecord');
const logException = require('../utils/logException.js');
const logActivity = require('../utils/logActivity.js');

const SECRET_KEY = Buffer.from(process.env.CRYPTO_SECRET_KEY, "hex");
if (SECRET_KEY.length !== 32) {
  throw new Error("SECRET_KEY must be a 32-byte (hex) value.");
}

function encryptData(data) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", SECRET_KEY, iv);
  let encrypted = cipher.update(JSON.stringify(data), "utf8", "base64");
  encrypted += cipher.final("base64");

  return {
    iv: iv.toString("hex"), // Store IV in hex format
    encryptedData: encrypted, // Store encrypted data in base64
  };
}

const updateLeads = async (userId, leadId, type, leadType, hasValidData) => {
  try {
    // Get or create the leads document
    const currentDoc = await ViewLeads.findOneAndUpdate(
      { _id: userId },
      { $setOnInsert: { [leadType]: [] } },
      { upsert: true, new: true }
    );

    // Check if this lead already exists
    const existingLeadIndex = currentDoc[leadType].findIndex(
      lead => lead.id === leadId
    );

    if (existingLeadIndex >= 0) {
      // Lead exists - check if we're accessing this type for the first time
      const existingLead = currentDoc[leadType][existingLeadIndex];
      const update = {};
      let shouldDeduct = false;

      if (type === "email" && !existingLead.email) {
        update[`${leadType}.${existingLeadIndex}.email`] = true;
        shouldDeduct = hasValidData; // Only deduct if data is valid
      } 
      else if (type === "phone" && !existingLead.phone) {
        update[`${leadType}.${existingLeadIndex}.phone`] = true;
        shouldDeduct = hasValidData; // Only deduct if data is valid
      }

      if (Object.keys(update).length > 0) {
        await ViewLeads.findOneAndUpdate(
          { _id: userId },
          { $set: update }
        );
      }

      return { shouldDeduct };
    } else {
      // New lead - create entry with appropriate flags
      const newEntry = {
        id: leadId,
        email: type === "email",
        phone: type === "phone"
      };

      await ViewLeads.findOneAndUpdate(
        { _id: userId },
        { $addToSet: { [leadType]: newEntry } }
      );

      // Deduct credits only if data is valid
      return { shouldDeduct: hasValidData };
    }
  } catch (error) {
    console.error("Error in updateLeads:", error);
    throw error;
  }
};

const creditsUsage = async (
  id,
  name,
  usedCredits,
  totalCredits,
  adminId,
  role,
  totalLeadsRevealed = 0,
  totalLeadsExported = 0,
  emailCredits = 0,
  phoneCredits = 0
) => {
  console.log("function called")
  if (
    !id || !name || typeof totalCredits !== "number" || typeof usedCredits !== "number" ||
    typeof totalLeadsRevealed !== "number" || typeof totalLeadsExported !== "number" ||
    typeof emailCredits !== "number" || typeof phoneCredits !== "number" || !role
  ) {
    return { success: false, error: "Missing or invalid parameters." };
  }

  if ((role === "manager" || role === "member") && !adminId) {
    return { success: false, error: "Admin ID is required for manager or member roles." };
  }

  try {
    const existing = await TotalCredits.findOne({ _id: id });

    if (existing) {
      existing.usedCredits += usedCredits;
      existing.totalLeadsRevealed += totalLeadsRevealed;
      existing.totalLeaadsExported += totalLeadsExported;
      existing.emailCredits += emailCredits;
      existing.phoneCredits += phoneCredits;

      await existing.save();
      return { success: true, message: "Credits updated successfully." };
    } else {
      await TotalCredits.create({
        _id: id,
        name,
        usedCredits,
        totalCredits,
        adminId: (role === "manager" || role === "member") ? adminId : null,
        role,
        totalLeadsRevealed,
        totalLeaadsExported: totalLeadsExported,
        emailCredits,
        phoneCredits,
        totalLeadsEnriched: 0 // since this is irrelevant here, set to 0 or handle elsewhere
      });
      return { success: true, message: "Credit log created successfully." };
    }
  } catch (error) {
    console.error("creditsUsage error:", error);
    return { success: false, error: "Internal server error." };
  }
};




const getAllPeople = async (req, res) => {
  try {
    const { page = 1, ...filters } = req.query;
    const userPlan = req.user.planName; // Assuming the user's plan is stored in req.user.plan
    console.log(userPlan)
    // Define plan-based page limits
    const planLimits = {
      starter: 5,
      basic: 60,
      professional: 100,
      enterprise: Infinity // Unlimited access
    };

    const maxPages = planLimits[userPlan] || 5;
    const LIMIT = 25;
    const currentPage = Math.max(Math.abs(Number(page)), 1);
    if (currentPage > maxPages) {
      return res.status(403).json({
        success: false,
        message: `Your plan allows access up to ${maxPages} pages.`
      });
    }

    const mongoQuery = peopleBuildQuery(filters);
   

    const people = await findPeopleFilteredRecord(mongoQuery, LIMIT, currentPage);
    const total = await People.countDocuments(mongoQuery);
    const totalPages = Math.ceil(total / LIMIT);

    const encryptedPeopleData = encryptData({ 
      people,
      totalPages,
      totalRecords: total,
      currentPage,    
    });

    res.status(200).json({
      success: true,
      people,
      totalPages,
      totalRecords: total,
      currentPage,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching people.",
    });
  }
};
    const getById = async (req,res) => {
      const id = req.params.id;
      const findPerson = await People.findOne({_id: id});
      if(!findPerson){
        appError(res, 404, false, "no document found with this id", null)
      };
      res.send(findPerson)
    };
    const updatePeople = async (req, res) => {
        const { id } = req.params;

  try {
    // Find the document by ID
    const company = await People.findById(id);
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }
    console.log(company,'/////')
    // Convert company_size from string to number
    const companySizeNum = parseInt(company.company_size, 10);
    
    if (isNaN(companySizeNum)) {
      return res.status(400).json({ message: 'Invalid company size value' });
    }

    // Update the company size in the database
    company.company_size = companySizeNum;

    // Save the updated document
    await company.save();

    res.status(200).json({
      message: 'Company size updated successfully',
      company: company,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
    };
    const getPeoplePhone = async (req, res) => {
      try {
        let { peopleIds } = req.body;
    
        if (!peopleIds || (Array.isArray(peopleIds) && peopleIds.length === 0)) {
          return res.status(400).json({ success: false, message: "Invalid or empty peopleIds provided." });
        }
    
        // Ensure peopleIds is always an array
        if (!Array.isArray(peopleIds)) {
          peopleIds = [peopleIds];
        }
    
        // Convert to MongoDB ObjectIds if necessary
        const mongoQuery = { _id: { $in: peopleIds.map(id => id) } };
    
        // Projection to return only `phone_numbers`
        const projection = { phone_numbers: 1, _id: 0 };
    
        // Fetch records from the database
        const people = await People.find(mongoQuery, projection);
    
        res.status(200).json({ success: true, people });
      } catch (error) {
        console.error("Error fetching people:", error);
        res.status(500).json({ success: false, message: "An error occurred while fetching phone numbers." });
      }
    };

    const getPeopleEmail = async (req, res) => {
      try {
        let { peopleIds } = req.body;
    
        if (!peopleIds || (Array.isArray(peopleIds) && peopleIds.length === 0)) {
          return res.status(400).json({ success: false, message: "Invalid or empty peopleIds provided." });
        }
    
        // Ensure peopleIds is always an array
        if (!Array.isArray(peopleIds)) {
          peopleIds = [peopleIds];
        }
    
        // Convert to MongoDB ObjectIds if necessary
        const mongoQuery = { _id: { $in: peopleIds.map(id => id) } };
    
        // Projection to return only `phone_numbers`
        const projection = { emails: 1, _id: 0 };
    
        // Fetch records from the database
        const people = await People.find(mongoQuery, projection);
    
        res.status(200).json({ success: true, people });
      } catch (error) {
        console.error("Error fetching people:", error);
        res.status(500).json({ success: false, message: "An error occurred while fetching phone numbers." });
      }
    };


   // EMAIL
const updateEmailCredits = async (req, res) => {
  try {
    const { id: personId } = req.params;
    const personIdStr = String(personId);

    // 1) Person + email check
    const person = await People.findById(personId).select("business_email").lean();
    if (!person) return appError(res, 404, false, "Person not found", null);
    const hasValidEmail = !!(person.business_email && person.business_email.trim() !== "");

    // 2) Current user (actor)
    const actor = await User.findById(req.user.id).lean();
    if (!actor) return appError(res, 404, false, "User not found", null);

    // 3) Resolve tenant root (admin)
    const adminRootId = actor.role === "admin" ? actor._id : actor.adminId;
    if (!adminRootId) return appError(res, 403, false, "Unauthorized: missing admin scope", null);

    const adminDoc = await User.findById(adminRootId).lean();
    if (!adminDoc) return appError(res, 404, false, "Admin not found", null);

    // 4) All users in org (admin + managers + members)
    const usersInWorkspace = await User.find(
      { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
      { _id: 1, credits: 1 }
    ).lean();
    if (usersInWorkspace.length === 0)
      return appError(res, 404, false, "No users found under this admin", null);

    // 5) Plan-based per-action cost (NOT per-user)
    let perActionCost = 2;
    const pn = (adminDoc.planName || "").toLowerCase();
    if (pn === "professional" || pn === "professional_annual") perActionCost = 1.5;
    else if (pn === "enterprise" || pn === "enterprise_annual") perActionCost = 1;

    // 6) Upsert the single ViewLeads doc for this admin
    await ViewLeads.updateOne(
      { _id: adminRootId },
      {
        $setOnInsert: {
          _id: adminRootId,
          adminId: adminRootId,
          peopleLeads: [],
          companyLeads: []
        }
      },
      { upsert: true }
    );

    // 7) Read current state once
    const adminView = await ViewLeads.findById(adminRootId, { peopleLeads: 1 }).lean();
    if (!adminView) {
      return appError(res, 500, false, "ViewLeads upsert failed unexpectedly", null);
    }

    let leadRow = (adminView.peopleLeads || []).find(e => String(e.id) === personIdStr);

    // Ensure row exists (id + default locks)
    if (!leadRow) {
      await ViewLeads.updateOne(
        { _id: adminRootId },
        {
          $push: {
            peopleLeads: {
              id: personIdStr,
              email: { unlocked: false },
              phone: { unlocked: false }
            }
          }
        }
      );
      leadRow = { id: personIdStr, email: { unlocked: false } };
    }

    const alreadyUnlocked = !!(leadRow.email && leadRow.email.unlocked === true);

    // 8) Atomic unlock transition (locked -> unlocked)
    let transitioned = false;
    if (!alreadyUnlocked && hasValidEmail) {
      // Positional update attempt
      const posUpd = await ViewLeads.updateOne(
        { _id: adminRootId, "peopleLeads.id": personIdStr, "peopleLeads.email.unlocked": { $ne: true } },
        {
          $set: {
            "peopleLeads.$.email.unlocked": true,
            "peopleLeads.$.email.addedAt": new Date()
          }
        }
      );

      if (posUpd.modifiedCount === 0) {
        // Fallback with arrayFilters
        const arrUpd = await ViewLeads.updateOne(
          { _id: adminRootId },
          {
            $set: {
              "peopleLeads.$[row].email.unlocked": true,
              "peopleLeads.$[row].email.addedAt": new Date()
            }
          },
          { arrayFilters: [{ "row.id": personIdStr, "row.email.unlocked": { $ne: true } }] }
        );
        transitioned = arrUpd.modifiedCount > 0;
      } else {
        transitioned = true;
      }
    }

    // 9) Deduct credits only if we transitioned and email exists
    if (transitioned && hasValidEmail) {
      const cost = perActionCost;
      const adminIdStr = String(adminRootId);
      const actorIdStr = String(actor._id);

      // Fresh snapshot of credits
      const usersNow = await User.find(
        { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
        { _id: 1, credits: 1 }
      ).lean();

      if (!usersNow.length) {
        return appError(res, 404, false, "No users found under this admin", null);
      }

      const adminNow = usersNow.find(u => String(u._id) === adminIdStr);
      if (!adminNow) {
        return appError(res, 404, false, "Admin not found in workspace", null);
      }

      if (!usersNow.some(u => String(u._id) === actorIdStr)) {
        return appError(res, 403, false, "Actor not in admin workspace", null);
      }

      // Compute floor = min credits among non-admins; if no non-admins, use admin's credits
      let floor;
      const nonAdmins = usersNow.filter(u => String(u._id) !== adminIdStr);
      if (nonAdmins.length === 0) {
        floor = adminNow.credits ?? 0;
      } else {
        floor = Math.min(...nonAdmins.map(u => u.credits ?? 0));
      }

      // ── ADMIN spends: admin-only until floor, then lockstep remainder
      if (actor.role === "admin") {
        const adminCredits = adminNow.credits || 0;
        const adminAboveFloor = Math.max(0, adminCredits - floor);

        if (cost <= adminAboveFloor) {
          const upd = await User.updateOne(
            { _id: adminRootId, credits: { $gte: cost } },
            { $inc: { credits: -cost } }
          );
          if (!upd.modifiedCount) {
            return appError(res, 400, false, "Insufficient admin credits for this action", null);
          }
        } else {
          const dropToFloor = adminAboveFloor;
          const remainder = cost - dropToFloor;

          // Step A: drop admin to floor (if needed)
          if (dropToFloor > 0) {
            const a = await User.updateOne(
              { _id: adminRootId, credits: { $gte: dropToFloor } },
              { $inc: { credits: -dropToFloor } }
            );
            if (!a.modifiedCount) {
              return appError(res, 400, false, "Insufficient admin credits for this action", null);
            }
          }

          // Step B: lockstep remainder — ensure everyone can afford `remainder`
          const anyInsufficient = usersNow.some(u => (u.credits || 0) < remainder);
          if (anyInsufficient) {
            return appError(res, 400, false, "Insufficient credits for one or more workspace users for lockstep deduction", null);
          }

          // Apply remainder to all (admin + managers + members)
          const allIds = usersNow.map(u => u._id);
          await User.updateMany(
            { _id: { $in: allIds } },
            { $inc: { credits: -remainder } }
          );
        }

        // Attribute usage to the admin (actor)
        await logOrUpdateUserCredits(adminRootId, {
          totalLeadsRevealed: 1,
          emailCredits: cost,
          usedCredits: cost
        });
      }

      // ── MANAGER or MEMBER spends: lockstep from everyone (affects admin too)
      else {
        const anyInsufficient = usersNow.some(u => (u.credits || 0) < cost);
        if (anyInsufficient) {
          return appError(res, 400, false, "Insufficient credits for one or more workspace users", null);
        }

        const allIds = usersNow.map(u => u._id);
        await User.updateMany(
          { _id: { $in: allIds } },
          { $inc: { credits: -cost } }
        );

        await logOrUpdateUserCredits(actor._id, {
          totalLeadsRevealed: 1,
          emailCredits: cost,
          usedCredits: cost
        });
      }
    };
    const creditsDeducted = (transitioned && hasValidEmail) ? perActionCost : 0;
    await logActivity({
  action: "unlock email in people",
  description: {
    leadId: personIdStr,
    email: hasValidEmail && person.business_email ? person.business_email.trim() : "Not Available",
    creditsDeducted,
     unlockDuration:'30 Days'
  },
  clientEmail: actor.email || "",
  plan: actor.planName || "starter",
  adminId: actor.role === "admin" ? actor._id : actor.adminId,
  portal: "Client",
});
    // 10) Response
    return res.status(200).json({
      success: true,
      message: !hasValidEmail
        ? "Person added to workspace leads (no valid email available)"
        : transitioned
          ? "Email unlocked for the workspace and credits deducted"
          : "Email already unlocked (no credits deducted)",
      data: {
        email: person.business_email || "",
        creditsDeducted: Boolean(transitioned && hasValidEmail)
      }
    });
  } catch (error) {
    console.error("Error in updateEmailCredits:", error);
    await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "unlock email in people",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
    return appError(res, 500, false, "Internal server error", error);
  }
};





// PHONE
const updatePhoneCredits = async (req, res) => {
  try {
    const { id: personId } = req.params;
    const personIdStr = String(personId);

    // 1) Person + phone check
    const person = await People.findById(personId).select("phone_numbers").lean();
    if (!person) return appError(res, 404, false, "Person not found", null);

    const hasValidPhone = !!(person.phone_numbers && String(person.phone_numbers).trim() !== "");

    // 2) Current user (actor)
    const actor = await User.findById(req.user.id).lean();
    if (!actor) return appError(res, 404, false, "User not found", null);

    // 3) Resolve tenant root (admin)
    const adminRootId = actor.role === "admin" ? actor._id : actor.adminId;
    if (!adminRootId) return appError(res, 403, false, "Unauthorized: missing admin scope", null);

    const adminDoc = await User.findById(adminRootId).lean();
    if (!adminDoc) return appError(res, 404, false, "Admin not found", null);

    // 4) All users under this admin (admin + managers + members)
    const usersInWorkspace = await User.find(
      { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
      { _id: 1, credits: 1 }
    ).lean();
    if (!usersInWorkspace.length)
      return appError(res, 404, false, "No users found under this admin", null);

    // 5) Plan-based per-action cost (NOT per-user)
    let perActionCost = 10;
    const pn = (adminDoc.planName || "").toLowerCase();
    if (pn === "professional" || pn === "professional_annual") perActionCost = 8;
    else if (pn === "enterprise" || pn === "enterprise_annual") perActionCost = 5;

    // 6) Create/ensure the single ViewLeads doc keyed by the admin's _id
    await ViewLeads.updateOne(
      { _id: adminRootId },
      {
        $setOnInsert: {
          _id: adminRootId,
          adminId: adminRootId,
          peopleLeads: [],
          companyLeads: []
        }
      },
      { upsert: true }
    );

    // 7) Read current state once
    const adminView = await ViewLeads.findById(adminRootId, { peopleLeads: 1 }).lean();
    if (!adminView) {
      return appError(res, 500, false, "ViewLeads upsert failed unexpectedly", null);
    }

    let leadRow = (adminView.peopleLeads || []).find(e => String(e.id) === personIdStr);

    // Ensure row exists
    if (!leadRow) {
      await ViewLeads.updateOne(
        { _id: adminRootId },
        {
          $push: {
            peopleLeads: {
              id: personIdStr,
              email: { unlocked: false },
              phone: { unlocked: false }
            }
          }
        }
      );
      leadRow = { id: personIdStr, phone: { unlocked: false } };
    }

    const alreadyUnlocked = !!(leadRow.phone && leadRow.phone.unlocked === true);

    // 8) Unlock atomically (transition from locked -> unlocked)
    let transitioned = false;
    if (!alreadyUnlocked && hasValidPhone) {
      // Try positional update first
      const posUpd = await ViewLeads.updateOne(
        {
          _id: adminRootId,
          "peopleLeads.id": personIdStr,
          "peopleLeads.phone.unlocked": { $ne: true }
        },
        {
          $set: {
            "peopleLeads.$.phone.unlocked": true,
            "peopleLeads.$.phone.addedAt": new Date()
          }
        }
      );

      if (posUpd.modifiedCount === 0) {
        // Fallback with arrayFilters
        const arrUpd = await ViewLeads.updateOne(
          { _id: adminRootId },
          {
            $set: {
              "peopleLeads.$[row].phone.unlocked": true,
              "peopleLeads.$[row].phone.addedAt": new Date()
            }
          },
          { arrayFilters: [{ "row.id": personIdStr, "row.phone.unlocked": { $ne: true } }] }
        );
        transitioned = arrUpd.modifiedCount > 0;
      } else {
        transitioned = true;
      }
    }

    // 9) Deduct credits only if we transitioned and phone exists
    if (transitioned && hasValidPhone) {
      const cost = perActionCost;
      const adminIdStr = String(adminRootId);
      const actorIdStr = String(actor._id);

      // Fresh snapshot of credits (decide deductions correctly)
      const usersNow = await User.find(
        { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
        { _id: 1, credits: 1 }
      ).lean();

      if (!usersNow.length) {
        return appError(res, 404, false, "No users found under this admin", null);
      }

      // Find admin/current credits
      const adminNow = usersNow.find(u => String(u._id) === adminIdStr);
      if (!adminNow) {
        return appError(res, 404, false, "Admin not found in workspace", null);
      }

      // Actor must be inside workspace
      if (!usersNow.some(u => String(u._id) === actorIdStr)) {
        return appError(res, 403, false, "Actor not in admin workspace", null);
      }

      // Compute floor = min credits among non-admins; if no non-admins, use admin's credits
      let floor;
      const nonAdmins = usersNow.filter(u => String(u._id) !== adminIdStr);
      if (!nonAdmins.length) {
        floor = adminNow.credits ?? 0;
      } else {
        floor = Math.min(...nonAdmins.map(u => u.credits ?? 0));
      }

      // ── ADMIN spends: admin-only until floor, then lockstep remainder
      if (actor.role === "admin") {
        const adminCredits = adminNow.credits || 0;
        const adminAboveFloor = Math.max(0, adminCredits - floor);

        if (cost <= adminAboveFloor) {
          // Only admin decreases
          const upd = await User.updateOne(
            { _id: adminRootId, credits: { $gte: cost } },
            { $inc: { credits: -cost } }
          );
          if (!upd.modifiedCount) {
            return appError(res, 400, false, "Insufficient admin credits for this action", null);
          }
        } else {
          // Bring admin to floor, then lockstep the remainder
          const dropToFloor = adminAboveFloor;
          const remainder = cost - dropToFloor;

          // Step A: drop admin to floor (if needed)
          if (dropToFloor > 0) {
            const a = await User.updateOne(
              { _id: adminRootId, credits: { $gte: dropToFloor } },
              { $inc: { credits: -dropToFloor } }
            );
            if (!a.modifiedCount) {
              return appError(res, 400, false, "Insufficient admin credits for this action", null);
            }
          }

          // Step B: lockstep remainder across all users — ensure affordability
          const anyInsufficient = usersNow.some(u => (u.credits || 0) < remainder);
          if (anyInsufficient) {
            return appError(res, 400, false, "Insufficient credits for one or more workspace users for lockstep deduction", null);
          }

          const allIds = usersNow.map(u => u._id);
          await User.updateMany(
            { _id: { $in: allIds } },
            { $inc: { credits: -remainder } }
          );
        }

        // Attribute usage to the admin (actor)
        await logOrUpdateUserCredits(adminRootId, {
          totalLeadsRevealed: 1,
          phoneCredits: cost,
          usedCredits: cost
        });
      }

      // ── MANAGER or MEMBER spends: lockstep from everyone (affects admin too)
      else {
        const anyInsufficient = usersNow.some(u => (u.credits || 0) < cost);
        if (anyInsufficient) {
          return appError(res, 400, false, "Insufficient credits for one or more workspace users", null);
        }

        const allIds = usersNow.map(u => u._id);
        await User.updateMany(
          { _id: { $in: allIds } },
          { $inc: { credits: -cost } }
        );

        await logOrUpdateUserCredits(actor._id, {
          totalLeadsRevealed: 1,
          phoneCredits: cost,
          usedCredits: cost
        });
      }
    };
    const creditsDeducted = (transitioned && hasValidPhone) ? perActionCost : 0;
    await logActivity({
      action: "unlock phone in people",
      description: {
        leadId: personIdStr,
        phone: hasValidPhone && person.phone_numbers ? person.phone_numbers.trim() : "Not Available",
        creditsDeducted,
         unlockDuration:'30 Days'
      },
      clientEmail: actor.email || "",
      plan: actor.planName || "starter",
      adminId: actor.role === "admin" ? actor._id : actor.adminId,
      portal: "Client",
    });
    // 10) Response
    return res.status(200).json({
      success: true,
      message: !hasValidPhone
        ? "Person added to workspace leads (no valid phone available)"
        : transitioned
          ? "Phone unlocked for the workspace and credits deducted"
          : "Phone already unlocked (no credits deducted)",
      data: {
        phone: person.phone_numbers || "",
        creditsDeducted: Boolean(transitioned && hasValidPhone)
      }
    });
  } catch (error) {
    console.error("Error in updatePhoneCredits (people):", error);
    await logException({
         url: req.originalUrl,
          method: req.method,
         request: req.body,
         func: "unlock phone in people",   // hardcoded function name/message
         clientEmail: req.user.email || "",
         adminId:req.user?.role === "admin"
      ? req.user?.id
      : req.user?.adminId,
         plan: req.user.planName,
         error: error,
       })
    return appError(res, 500, false, "Internal server error", error);
  }
};






    

    module.exports = {getAllPeople, getById, updatePeople, getPeoplePhone, getPeopleEmail, updatePhoneCredits,updateEmailCredits}

