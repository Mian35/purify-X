
const Company = require("../models/Cpmpany");
const TotalCredits = require("../models/TotalCredits");
const User = require("../models/User");
const ViewLeads = require("../models/ViewLeads");
const {companyBuildQuery, findCompaniesFilteredRecord} = require('../services/companyService');
const appError = require("../utils/appError");
const crypto = require("crypto");
const {logOrUpdateUserCredits} = require('../utils/creditsRecord');
const logException = require("../utils/logException.js");
const logActivity = require("../utils/logActivity.js")

const SECRET_KEY = Buffer.from(process.env.CRYPTO_SECRET_KEY, "hex");
if (SECRET_KEY.length !== 32) {
  throw new Error("SECRET_KEY must be a 32-byte (hex) value.");
}

function encryptData(data) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-cbc", SECRET_KEY, iv);
  let encrypted = cipher.update(JSON.stringify(data,), "utf8", "base64");
  encrypted += cipher.final("base64");

  return {
    iv: iv.toString("hex"), // Store IV in hex format
    encryptedData: encrypted, // Store encrypted data in base64
  };
};

const updateLeads = async (userId, leadId, type, leadType) => {
  try {
    // 1. Find the lead doc
    let viewLeadsDoc = await ViewLeads.findOne({ _id: userId });

    // 2. See if this lead exists in the correct array
    let leadArr = (viewLeadsDoc && viewLeadsDoc[leadType]) || [];
    let existing = leadArr.find(lead => lead.id === leadId);

    // 3. Decide on fields to update
    let updateFields = {
      email: type === "email" || type === "both",
      phone: type === "phone" || type === "both",
    };

    // 4. If not present, add it
    if (!existing) {
      await ViewLeads.findOneAndUpdate(
        { _id: userId },
        {
          $addToSet: {
            [leadType]: {
              id: leadId,
              email: updateFields.email || false,
              phone: updateFields.phone || false,
            },
          },
        },
        { upsert: true, new: true }
      );
      return { shouldDeduct: true }; // This is a fresh unlock!
    } else {
      // If already present, check if already unlocked for this type
      let alreadyUnlocked = false;
      if (type === "email") {
        alreadyUnlocked = existing.email;
      } else if (type === "phone") {
        alreadyUnlocked = existing.phone;
      } else if (type === "both") {
        alreadyUnlocked = existing.email && existing.phone;
      }
      // If not yet unlocked for this type, update and allow deduction
      if (!alreadyUnlocked) {
        // Only update if missing
        await ViewLeads.findOneAndUpdate(
          {
            _id: userId,
            [`${leadType}.id`]: leadId,
          },
          {
            $set: {
              ...(updateFields.email !== undefined && { [`${leadType}.$.email`]: updateFields.email }),
              ...(updateFields.phone !== undefined && { [`${leadType}.$.phone`]: updateFields.phone }),
            },
          },
          { new: true }
        );
        return { shouldDeduct: true }; // New unlock for this field!
      }
      // Otherwise, nothing new to reveal
      return { shouldDeduct: false };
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




const getAllCompanies = async (req, res) => {
  try {
    const {
      page = 1, // Default to page 1 if not provided
      ...filters
    } = req.query;

    const userId = req.user._id; // Get the logged-in user's ID
    const userPlan = req.user.planName;
    
    // Define plan-based page limits
    const planLimits = {
      starter: 5,
      basic: 60,
      professional: 100,
      enterprise: Infinity // Unlimited access
    };

    const maxPages = planLimits[userPlan] || 5; // Default to starter if plan is unknown

    const LIMIT = 25; // Number of companies per page
    const currentPage = Math.max(Math.abs(Number(page)), 1);

    if (currentPage > maxPages) {
      return res.status(403).json({
        success: false,
        message: `Your plan allows access up to ${maxPages} pages.`
      });
    }

    const mongoQuery = await companyBuildQuery(filters);
    // Fetch the filtered companies with sorting and pagination
    const companies = await findCompaniesFilteredRecord(
      mongoQuery,
      LIMIT,
      currentPage,
    );
    

    // Get the user's leads data
    const userLeads = await ViewLeads.findOne({ _id: userId });
    
    // Process companies to include exposure status
    const processedCompanies = companies.map(company => {
      // Check if this company is in the user's leads
      const companyLead = userLeads?.companyLeads?.find(lead => lead.id === company._id.toString());
      
      // If company is in leads, return with actual data based on what's exposed
      if (companyLead) {
        return {
          ...company.toObject(),
          phone: companyLead.phone ? company.phone : null,
          emails: companyLead.email ? company.emails : null
        };
      }
      
      // If company is not in leads, return with null contact info
      return {
        ...company.toObject(),
        phone: 'private & confidential',
        emails: null
      };
    });

    // Only encrypt if you actually need to
    const encryptedCompanyData = encryptData({
      companies: processedCompanies,
      currentPage,
    });

    res.status(200).json({
      success: true,
      companies: encryptedCompanyData.companies || processedCompanies, // Fallback to unencrypted if needed
      currentPage: encryptedCompanyData.currentPage || currentPage
    });
    
  } catch (error) {
    console.error(error);
    res.status(500).json({
      success: false,
      message: "An error occurred while fetching companies.",
      error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getCompanyById = async (req, res) => {
  const { id } = req.params;
  const company = await Company.findOne({ _id: id }).select('phone');
  appError(res, 200, true, "company phone found", company);
};

const deleteCompanyById = async (req, res) => {
  const {id} = req.params;
  try {
    const deletedCompany = await Company.findByIdAndDelete(id);
    if (!deletedCompany) {
      return appError(res, 404, false, "Company not found", null);
    }
    appError(res, 200, true, "Company deleted successfully", deletedCompany);
  } catch (error) {
    appError(res, 500, false, "Error deleting company", error.message);
  }
};

const resetCompanyFunding = async (req, res) => {
  const { id } = req.params;

  try {
    // Find and update the specific fields
    const updatedCompany = await Company.findByIdAndUpdate(
      id,
      {
        $set: {
          latest_funding_amount: null,
          total_funding: null
        }
      },
      { new: true } // Return the updated document
    );

    if (!updatedCompany) {
      return appError(res, 404, false, "Company not found", null);
    }

    appError(res, 200, true, "Company funding data reset successfully", {
      _id: updatedCompany._id,
      name: updatedCompany.name,
      fundingReset: true
    });
    
  } catch (error) {
    appError(res, 500, false, "Error resetting funding data", error.message);
  }
};

const updateEmailCredits = async (req, res) => {
  try {
    const { id: companyId } = req.params;

    // Check if the company exists and has emails
    const company = await Company.findOne({ _id: companyId }).select('emails');
    console.log(company)
    if (!company) {
      return appError(res, 404, false, "Company not found", null);
    }

    // emails is always an array in the DB, but fallback for legacy support:
    let emailArr = [];
    if (Array.isArray(company.emails)) {
      emailArr = company.emails.map(e => (e || '').trim()).filter(Boolean);
    } else if (typeof company.emails === 'string') {
      emailArr = [company.emails.trim()];
    }
    const hasValidEmail = emailArr.length > 0;

    if (!hasValidEmail) {
      return appError(res, 400, false, "Company email is not available", null);
    }

    // Auth
    const getUserToUpdate = await User.findById(req.user.id);
    if (!getUserToUpdate) {
      return appError(res, 404, false, "User not found", null);
    }
    if (!["admin", "manager"].includes(getUserToUpdate.role?.toLowerCase())) {
      return appError(res, 403, false, "Unauthorized: Only admins or managers can update credits", null);
    }

    // Use updateLeads to check if deduction is needed (race-safe)
    const { shouldDeduct = false } = await updateLeads(
      req.user.id,
      companyId,
      "email",
      "companyLeads",
      hasValidEmail
    ) || {};

    // Only proceed with deduction if email is valid and not already unlocked
    if (shouldDeduct && hasValidEmail) {
      if (getUserToUpdate.credits < 2) {
        return appError(res, 400, false, "Insufficient email credits", null);
      }

      let adminId;
      let adminToUpdate = getUserToUpdate;

      if (getUserToUpdate.role === "admin") {
        adminId = getUserToUpdate._id;
      } else if (getUserToUpdate.role === "manager") {
        if (!getUserToUpdate.adminId) {
          return appError(res, 403, false, "Unauthorized: Manager does not have an assigned admin", null);
        }
        adminId = getUserToUpdate.adminId;
        adminToUpdate = await User.findById(adminId);
        if (!adminToUpdate) {
          return appError(res, 404, false, "Admin not found", null);
        }
      }

      const usersToUpdate = await User.find({
        $or: [{ _id: adminId }, { adminId }]
      });

      if (usersToUpdate.length === 0) {
        return appError(res, 404, false, "No users found under this admin", null);
      }

      // Determine deduction based on plan
      let deduction = 2;
      if (adminToUpdate.planName === "professional") {
        deduction = 1.5;
      } else if (adminToUpdate.planName === "enterprise") {
        deduction = 1;
      }

      await Promise.all(
        usersToUpdate.map(async(user) => {
          user.credits -= deduction;
          await user.save();
        })
      );

      creditsUsage(
        req.user.id,
        req.user.name,
        deduction,
        req.user.credits,
        req.user.adminId,
        req.user.role
      );
    }

    res.status(200).json({
      success: true,
      message: shouldDeduct
        ? "Email credits updated and company data retrieved"
        : "Company already in leads (no credits deducted)",
      data: {
        emails: emailArr, // <-- always an array
        first_email: emailArr[0] || null, // <-- optional: the first one
        creditsDeducted: shouldDeduct
      }
    });
  } catch (error) {
    console.log(error);
    appError(res, 500, false, "Internal server error", error);
  }
};



const updatePhoneCredits = async (req, res) => {
  try {
    const { id: companyId } = req.params;
    const companyIdStr = String(companyId);

    // 1) Company + phone check
    const company = await Company.findById(companyId).select("phone");
    if (!company) return appError(res, 404, false, "Company not found", null);
    const hasValidPhone = !!(company.phone && company.phone.trim() !== "");

    // 2) Current user (actor)
    const actor = await User.findById(req.user.id).lean();
    if (!actor) return appError(res, 404, false, "User not found", null);

    // 3) Resolve admin (tenant root)
    const adminRootId = actor.role === "admin" ? actor._id : actor.adminId;
    if (!adminRootId) {
      return appError(res, 403, false, "Unauthorized: missing admin scope", null);
    }

    // 4) Load admin doc and all workspace users (admin + managers + members)
    const adminDoc = await User.findById(adminRootId).lean();
    if (!adminDoc) return appError(res, 404, false, "Admin not found", null);

    const usersInWorkspace = await User.find(
      { $or: [{ _id: adminRootId }, { adminId: adminRootId }] },
      { _id: 1, credits: 1 }
    ).lean();

    if (usersInWorkspace.length === 0) {
      return appError(res, 404, false, "No users found under this admin", null);
    }

    // 5) Per-action cost by plan (NOT per-user)
    let perActionCost = 10;
    const pn = (adminDoc.planName || "").toLowerCase();
    if (pn === "professional" || pn === "professional_annual") perActionCost = 8;
    else if (pn === "enterprise" || pn === "enterprise_annual") perActionCost = 5;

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

    // 7) Read current state ONCE (atomic decision point)
    const adminView = await ViewLeads.findById(adminRootId, { companyLeads: 1 }).lean();
    if (!adminView) {
      return appError(res, 500, false, "ViewLeads upsert failed unexpectedly", null);
    }

    let leadRow = (adminView.companyLeads || []).find(e => String(e.id) === companyIdStr);

    // Ensure row exists
    if (!leadRow) {
      await ViewLeads.updateOne(
        { _id: adminRootId },
        {
          $push: {
            companyLeads: {
              id: companyIdStr,
              email: { unlocked: false },
              phone: { unlocked: false }
            }
          }
        }
      );
      leadRow = { id: companyIdStr, phone: { unlocked: false } };
    }

    const alreadyUnlocked = !!(leadRow.phone && leadRow.phone.unlocked === true);

    // 8) If not unlocked and phone exists -> unlock atomically (positional first, then arrayFilters)
    let transitioned = false;
    if (!alreadyUnlocked && hasValidPhone) {
      const posUpd = await ViewLeads.updateOne(
        { _id: adminRootId, "companyLeads.id": companyIdStr, "companyLeads.phone.unlocked": { $ne: true } },
        {
          $set: {
            "companyLeads.$.phone.unlocked": true,
            "companyLeads.$.phone.addedAt": new Date()
          }
        }
      );

      if (posUpd.modifiedCount === 0) {
        const arrUpd = await ViewLeads.updateOne(
          { _id: adminRootId },
          {
            $set: {
              "companyLeads.$[row].phone.unlocked": true,
              "companyLeads.$[row].phone.addedAt": new Date()
            }
          },
          { arrayFilters: [{ "row.id": companyIdStr, "row.phone.unlocked": { $ne: true } }] }
        );
        transitioned = arrUpd.modifiedCount > 0;
      } else {
        transitioned = true;
      }
    }

    // 9) Deduct credits only if we **transitioned** from locked -> unlocked and phone exists
    if (transitioned && hasValidPhone) {
      const cost = perActionCost;
      const adminIdStr = String(adminRootId);
      const actorIdStr = String(actor._id);

      // Fresh snapshot of credits to decide deductions correctly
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
          // Only admin decreases
          const upd = await User.updateOne(
            { _id: adminRootId, credits: { $gte: cost } },
            { $inc: { credits: -cost } }
          );
          if (!upd.modifiedCount) {
            return appError(res, 400, false, "Insufficient admin credits for this action", null);
          }
        } else {
          // Bring admin down to floor, then lockstep remainder across *all* users
          const dropToFloor = adminAboveFloor;     // what admin can pay alone
          const remainder = cost - dropToFloor;    // the part everyone must pay equally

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
          phoneCredits: cost,
          usedCredits: cost
        });
      }

      // ── MANAGER or MEMBER spends: lockstep from everyone (affects admin too)
      else {
        // Ensure everyone can afford the cost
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
  action: "unlock phone in company",
  description: {
    leadId: companyIdStr,
    phone: hasValidPhone && company.phone ? company.phone.trim() : "Not Available",
    creditsDeducted,
    unlockDuration:'30 Days'
  },
  clientEmail: actor.email || "",
  plan: actor.planName || "starter",
  adminId: actor.role === "admin" ? actor._id : actor.adminId,
  portal: "Client",
});

    // 10) Response tailored for the caller
    return res.status(200).json({
      success: true,
      message: !hasValidPhone
        ? "Company added to workspace leads (no phone available)"
        : transitioned
          ? "Phone unlocked for the workspace and credits deducted"
          : "Phone already unlocked (no credits deducted)",
      data: {
        phone: company.phone || "",
        creditsDeducted: Boolean(transitioned && hasValidPhone)
      }
    });
  } catch (error) {
    console.error("Error in updatePhoneCredits:", error);
    await logException({
             url: req.originalUrl,
             method: req.method,
             request: req.body,
             func: "unlock phone in company",   // hardcoded function name/message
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














  
  module.exports = {getAllCompanies, getCompanyById, deleteCompanyById, resetCompanyFunding, updateEmailCredits, updatePhoneCredits}