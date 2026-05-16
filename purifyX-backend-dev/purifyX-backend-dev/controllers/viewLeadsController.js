const People = require('../models/People');
const Company = require("../models/Cpmpany");
const ViewLeads = require('../models/ViewLeads');
const User = require('../models/User');
const TotalCredits = require('../models/TotalCredits');
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const mongoose = require("mongoose")
const { v4: uuidv4 } = require('uuid');
const { Parser } = require('json2csv');
const fs = require('fs');
const path = require('path');
const os = require('os');
const cron = require('node-cron');
const { logOrUpdateUserCredits } = require('../utils/creditsRecord');
const logException = require('../utils/logException.js');
const logActivity = require('../utils/logActivity.js');



const s3Client = new S3Client({
  endpoint: process.env.HETZNER_ENDPOINT, // e.g., 'https://purifyx.fsn1.your-objectstorage.com'
  region: 'us-east-1', // Hetzner ignores region, but AWS SDK needs it
  credentials: {
    accessKeyId: process.env.HETZNER_ACCESS_KEY,
    secretAccessKey: process.env.HETZNER_SECRET_KEY,
  },
  forcePathStyle: true, // Required for compatibility
});
const creditRates = {
  starter:      { email: 2,    phone: 10 },
  basic:        { email: 2,  phone: 10  },
  professional: { email: 1.5,    phone: 8  },
  enterprise:   { email: 1,  phone: 5  }
};
const tempDir = path.join(os.tmpdir(), 'lead_exports');

// Ensure directory exists (create if it doesn't)
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}




// const processBulkLeads = async (req, res) => {
//   try {
//     const { ids, source, fields = [] } = req.body;
//     const userId = req.user._id;
//     const userPlan = req.user.planName;

//     if (!ids || !Array.isArray(ids) || ids.length === 0) {
//       return res.status(400).json({ success: false, message: "Please provide an array of valid IDs" });
//     }

//     if (!source || !['people', 'companies'].includes(source)) {
//       return res.status(400).json({ success: false, message: "Please specify a valid source (either 'people' or 'companies')" });
//     }

//     if (!fields.length || !fields.every(f => ['email', 'phone'].includes(f))) {
//       return res.status(400).json({ success: false, message: "Fields must be a non-empty array containing 'email' and/or 'phone'" });
//     }

//     const Model = source === 'people' ? People : Company;
//     const leadsField = source === 'people' ? 'peopleLeads' : 'companyLeads';
//     const phoneField = source === 'people' ? 'phone_numbers' : 'phone';
//     const emailField = 'business_email';

//     const creditRates = {
//       starter: { email: 2, phone: 10 },
//       basic: { email: 1.5, phone: 8 },
//       professional: { email: 1, phone: 6 },
//       enterprise: { email: 0.5, phone: 4 }
//     };
//     const rates = creditRates[userPlan] || creditRates.starter;

//     const leads = await Model.find({ _id: { $in: ids } }).lean();

//     let userLeads = await ViewLeads.findById(userId);
//     if (!userLeads) {
//       userLeads = new ViewLeads({
//         _id: userId,
//         peopleLeads: [],
//         companyLeads: [],
//         credits: req.user.credits || 0
//       });
//     }

//     const responseData = [];
//     let totalEmailCreditsToDeduct = 0;
//     let totalPhoneCreditsToDeduct = 0;

//     // Use a local copy of the array and reassign after mutation
//     let leadsArray = [...userLeads[leadsField]];

//     for (const id of ids) {
//       const idStr = id.toString();
//       const leadDoc = leads.find(doc => doc._id.toString() === idStr);
//       let existingLead = leadsArray.find(lead => lead.id === idStr);

//       const responseItem = {
//         id,
//         exists: !!leadDoc,
//         alreadyInLeads: !!existingLead,
//         data: null
//       };

//       if (leadDoc) {
//         const hasEmailData = typeof leadDoc[emailField] === 'string' && leadDoc[emailField].trim() !== '';
//         const hasPhoneData = typeof leadDoc[phoneField] === 'string' && leadDoc[phoneField].trim() !== '';

//         let email = existingLead?.email || false;
//         let phone = existingLead?.phone || false;

//         // If lead doesn't exist, create it
//         if (!existingLead) {
//           existingLead = {
//             id: idStr,
//             email: fields.includes("email"),
//             phone: fields.includes("phone")
//           };
//           leadsArray.push(existingLead);

//           if (existingLead.email && hasEmailData) totalEmailCreditsToDeduct += rates.email;
//           if (existingLead.phone && hasPhoneData) totalPhoneCreditsToDeduct += rates.phone;
//         } else {
//           // Update only the requested fields
//           if (fields.includes("email") && !existingLead.email) {
//             email = true;
//             existingLead.email = true;
//             if (hasEmailData) totalEmailCreditsToDeduct += rates.email;
//           }

//           if (fields.includes("phone") && !existingLead.phone) {
//             phone = true;
//             existingLead.phone = true;
//             if (hasPhoneData) totalPhoneCreditsToDeduct += rates.phone;
//           }
//         }

//         const revealEmail = existingLead.email;
//         const revealPhone = existingLead.phone;

//         responseItem.data = {
//           ...leadDoc,
//           [emailField]: revealEmail ? leadDoc[emailField] : "private & confidential",
//           [phoneField]: revealPhone ? leadDoc[phoneField] : "private & confidential"
//         };
//       }

//       responseData.push(responseItem);
//     }

//     const totalCreditsToDeduct = totalEmailCreditsToDeduct + totalPhoneCreditsToDeduct;

//     if (userLeads.credits < totalCreditsToDeduct) {
//       return res.status(403).json({
//         success: false,
//         message: `Insufficient credits. Needed: ${totalCreditsToDeduct}, Available: ${userLeads.credits}`,
//         requiredCredits: totalCreditsToDeduct,
//         availableCredits: userLeads.credits
//       });
//     }

//     // Save updated array and mark it modified
//     userLeads[leadsField] = leadsArray;
//     userLeads.credits -= totalCreditsToDeduct;
//     userLeads.markModified(leadsField);

//     creditsUsage(req.user.id, req.user.name, totalCreditsToDeduct, req.user.credits, req.user.adminId, req.user.role);
//     await userLeads.save();

//     if (totalCreditsToDeduct > 0) {
//       await User.findByIdAndUpdate(userId, {
//         $inc: { credits: -totalCreditsToDeduct }
//       });
//     }

//     const creditBreakdown = {
//       email: {
//         count: leadsArray.filter(lead => {
//           const doc = leads.find(d => d._id.toString() === lead.id);
//           return lead.email && doc && typeof doc[emailField] === 'string' && doc[emailField].trim() !== '';
//         }).length,
//         rate: rates.email,
//         total: totalEmailCreditsToDeduct
//       },
//       phone: {
//         count: leadsArray.filter(lead => {
//           const doc = leads.find(d => d._id.toString() === lead.id);
//           return lead.phone && doc && typeof doc[phoneField] === 'string' && doc[phoneField].trim() !== '';
//         }).length,
//         rate: rates.phone,
//         total: totalPhoneCreditsToDeduct
//       },
//       grandTotal: totalCreditsToDeduct,
//       remainingCredits: userLeads.credits
//     };

//     res.status(200).json({
//       success: true,
//       message: `Bulk ${source} leads processed`,
//       data: responseData,
//       stats: {
//         totalRequested: ids.length,
//         foundInDatabase: responseData.filter(item => item.exists).length,
//         newlyAddedToLeads: responseData.filter(item => !item.alreadyInLeads).length,
//         alreadyInLeads: responseData.filter(item => item.alreadyInLeads).length
//       },
//       credits: creditBreakdown
//     });

//   } catch (error) {
//     console.error("Error in processBulkLeads:", error);
//     res.status(500).json({
//       success: false,
//       message: "An error occurred while processing bulk leads",
//       error: process.env.NODE_ENV === 'development' ? error.message : undefined
//     });
//   }
// };

 const processBulkLeads = async (req, res) => {
  try {
    const { source, fields = [], ids = [] } = req.body;

    if (!Array.isArray(ids) || !ids.length)
      return res.status(400).json({ success: false, message: "Invalid or empty ids array" });
    if (!['people', 'company'].includes(source))
      return res.status(400).json({ success: false, message: "Invalid source; must be 'people' or 'company'" });
    if (!fields.length || !fields.every(f => ['email', 'phone'].includes(f)))
      return res.status(400).json({ success: false, message: "fields must include 'email' and/or 'phone'" });

    const Model         = source === 'people' ? People : Company;
    const leadsKey      = source === 'people' ? 'peopleLeads' : 'companyLeads';
    const emailField    = source === 'people' ? 'business_email' : 'emails';
    const phoneField    = source === 'people' ? 'phone_numbers'  : 'phone';

    const uniqueIds = Array.from(new Set(ids.map(x => x.toString())));
    const getUserToUpdate = await User.findById(req.user._id);
    if (!getUserToUpdate)
      return res.status(404).json({ success: false, message: "User not found" });

    let adminId, adminToUpdate = getUserToUpdate;
    if (getUserToUpdate.role === "admin") {
      adminId = getUserToUpdate._id;
    } else {
      if (!getUserToUpdate.adminId)
        return res.status(403).json({ success: false, message: "Unauthorized: Manager does not have an assigned admin" });

      adminId = getUserToUpdate.adminId;
      adminToUpdate = await User.findById(adminId);
      if (!adminToUpdate) return res.status(404).json({ success: false, message: "Admin not found" });
    }

    const usersToUpdate = await User.find({ $or: [{ _id: adminId }, { adminId }] });
    if (!usersToUpdate.length)
      return res.status(404).json({ success: false, message: "No users found under this admin" });

    const rates = creditRates[adminToUpdate.planName] || creditRates.starter;
    const docs = await Model.find({ _id: { $in: uniqueIds } }).lean();

    const unlockedData = [];
    const failures     = [];
    let totalDeducted  = 0;
    let totalEmailCredits = 0;
    let totalPhoneCredits = 0;

    const wantsEmail = fields.includes('email');
    const wantsPhone = fields.includes('phone');

    const creditStats = {};
for (const user of usersToUpdate) {
  creditStats[user._id] = {
    usedCredits: 0,
    emailCredits: 0,
    phoneCredits: 0
  };
}

    for (const doc of docs) {
      const idStr = doc._id.toString();
      const data = {};

      for (const [k, v] of Object.entries(doc)) {
        if (['_id', '__v', emailField, phoneField].includes(k)) continue;
        data[k] = v;
      }

      await Promise.all(usersToUpdate.map(async (user) => {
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

        const exists = viewLeads[leadsKey].some(lead => lead.id === idStr);
        if (!exists) {
          await ViewLeads.updateOne(
            { _id: user._id },
            { $push: { [leadsKey]: { id: idStr, email: { unlocked: false }, phone: { unlocked: false } } } }
          );
        }
      }));

      const userViewLeads = await ViewLeads.findOne({ _id: usersToUpdate[0]._id }).lean();
      let status = userViewLeads[leadsKey].find(l => l.id === idStr)
        || { email: { unlocked: false }, phone: { unlocked: false } };

      // -------- EMAIL --------
      const rawEmailVal = doc[emailField];
      const emailResult = source === 'company'
        ? Array.isArray(rawEmailVal)
          ? rawEmailVal.map(e => (e || '').trim()).filter(Boolean)
          : typeof rawEmailVal === 'string'
            ? [rawEmailVal.trim()]
            : []
        : typeof rawEmailVal === 'string'
          ? rawEmailVal.trim()
          : '';

      const hasEmail = source === 'company' ? emailResult.length > 0 : !!emailResult;

      if (wantsEmail) {
        if (!status.email?.unlocked) {
          if (!hasEmail) {
            // Unlock but don’t deduct
            await Promise.all(usersToUpdate.map(user =>
              ViewLeads.updateOne(
                { _id: user._id },
                { $set: { [`${leadsKey}.$[elem].email`]: { unlocked: true, addedAt: new Date() } } },
                { arrayFilters: [{ "elem.id": idStr }] }
              )
            ));
            data[emailField] = 'Not Available';
          } else {
            const canDeduct = usersToUpdate.every(user => user.credits >= rates.email);
            if (canDeduct) {
              for (const user of usersToUpdate) {
                user.credits -= rates.email;
                creditStats[user._id].usedCredits += rates.email;
                creditStats[user._id].emailCredits += 1;
                await user.save();
                
              }
              totalEmailCredits += rates.email * usersToUpdate.length;
              totalDeducted += rates.email * usersToUpdate.length;

              await Promise.all(usersToUpdate.map(user =>
                ViewLeads.updateOne(
                  { _id: user._id },
                  { $set: { [`${leadsKey}.$[elem].email`]: { unlocked: true, addedAt: new Date() } } },
                  { arrayFilters: [{ "elem.id": idStr }] }
                )
              ));
              data[emailField] = emailResult;
            } else {
              data[emailField] = 'Insufficient credits';
              failures.push({ id: idStr, field: 'email', message: 'Insufficient credits for email' });
            }
          }
        } else {
          data[emailField] = hasEmail ? emailResult : 'Not Available';
        }
      } else {
        data[emailField] = hasEmail ? "private & confidential" : "Not Available";
      }

      // -------- PHONE --------
      const rawPhoneVal = doc[phoneField];
      const phoneResult = Array.isArray(rawPhoneVal)
        ? rawPhoneVal.find(e => (e || '').trim())?.trim() || ''
        : typeof rawPhoneVal === 'string'
          ? rawPhoneVal.trim()
          : '';

      if (wantsPhone) {
        if (!status.phone?.unlocked) {
          if (!phoneResult) {
            // Unlock but don’t deduct
            await Promise.all(usersToUpdate.map(user =>
              ViewLeads.updateOne(
                { _id: user._id },
                { $set: { [`${leadsKey}.$[elem].phone`]: { unlocked: true, addedAt: new Date() } } },
                { arrayFilters: [{ "elem.id": idStr }] }
              )
            ));
            data[phoneField] = 'Not Available';
          } else {
            const canDeduct = usersToUpdate.every(user => user.credits >= rates.phone);
            if (canDeduct) {
              for (const user of usersToUpdate) {
                user.credits -= rates.phone;
                await user.save();
                creditStats[user._id].usedCredits += rates.phone;
                creditStats[user._id].phoneCredits += 1;
              }
              totalPhoneCredits += rates.phone * usersToUpdate.length;
              totalDeducted += rates.phone * usersToUpdate.length;

              await Promise.all(usersToUpdate.map(user =>
                ViewLeads.updateOne(
                  { _id: user._id },
                  { $set: { [`${leadsKey}.$[elem].phone`]: { unlocked: true, addedAt: new Date() } } },
                  { arrayFilters: [{ "elem.id": idStr }] }
                )
              ));
              data[phoneField] = phoneResult;
            } else {
              data[phoneField] = 'Insufficient credits';
              failures.push({ id: idStr, field: 'phone', message: 'Insufficient credits for phone' });
            }
          }
        } else {
          data[phoneField] = phoneResult ? phoneResult : 'Not Available';
        }
      } else {
        data[phoneField] = phoneResult ? "private & confidential" : "Not Available";
      }

      data._id = idStr;
      unlockedData.push(data);
    }
    console.log(rates.email, rates.phone)
    console.log(usersToUpdate.length)
    for (const user of usersToUpdate) {
  const stats = creditStats[user._id];
  await logOrUpdateUserCredits(user._id, {
    totalLeadsRevealed: ids.length,
    usedCredits: totalDeducted,
    emailCredits: totalEmailCredits,
    phoneCredits: totalPhoneCredits
  });
}
await logActivity({
  action:"unlock bulk leads",
 description: {
    source, // "people" or "company"
    leads: unlockedData.map(ld => ({
      id: ld._id,
      creditsDeducted: {
        email: (ld[emailField] && ld[emailField] !== 'private & confidential' && ld[emailField] !== 'Not Available')
          ? rates.email   // e.g. 1.5 in professional plan
          : 0,
        phone: (ld[phoneField] && ld[phoneField] !== 'private & confidential' && ld[phoneField] !== 'Not Available')
          ? rates.phone   // e.g. 8 in professional plan
          : 0
      },
      unlocked: {
        email: ld[emailField],
        phone: ld[phoneField]
      }
    }))
  },
  clientEmail: req.user.email,
  plan: req.user.planName || "starter",
  adminId: req.user.role === "admin" ? req.user._id : req.user.adminId,
  portal: "Client",
})

    return res.status(200).json({
      success: true,
      data: unlockedData,
      stats: {
        rowsReturned: unlockedData.length,
        failures,
        creditsDeducted: totalDeducted,
        remainingCredits: getUserToUpdate.credits
      }
    });
  } catch (err) {
    await logException({
             url: req.originalUrl,
              method: req.method,
             request: req.body,
             func: "unlock bulk leads",   // hardcoded function name/message
             clientEmail: req.user.email || "",
             adminId:req.user?.role === "admin"
          ? req.user?.id
          : req.user?.adminId,
             plan: req.user.planName,
             error: err,
           })
    console.error("Error in processBulkLeads:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};






























// const processBulkLeadsExport = async (req, res) => {
//   try {
//     const { ids, source, fields = [] } = req.body;
//     const userId = req.user._id;
//     const userPlan = req.user.planName;

//     if (!ids || !Array.isArray(ids) || ids.length === 0) {
//       return res.status(400).json({ success: false, message: "Invalid IDs array" });
//     }

//     if (!source || !['people', 'company'].includes(source)) {
//       return res.status(400).json({ success: false, message: "Invalid source" });
//     }

//     if (!fields.length || !fields.every(f => ['email', 'phone'].includes(f))) {
//       return res.status(400).json({ success: false, message: "Specify at least one valid field (email/phone)" });
//     }

//     const Model = source === 'people' ? People : Company;
//     const leadsField = `${source}Leads`;
//     const phoneField = source === 'people' ? 'phone_numbers' : 'phone';
//     const emailField = source === 'people' ? 'business_email' : 'emails';

//     const creditRates = {
//       starter: { email: 2, phone: 10 },
//       basic: { email: 1.5, phone: 8 },
//       professional: { email: 1, phone: 6 },
//       enterprise: { email: 0.5, phone: 4 }
//     };
//     const rates = creditRates[userPlan] || creditRates.starter;

//     const leads = await Model.find({ _id: { $in: ids } }).lean();

//     let userLeads = await ViewLeads.findById(userId);
//     if (!userLeads) {
//       userLeads = new ViewLeads({
//         _id: userId,
//         peopleLeads: [],
//         companyLeads: [],
//         credits: req.user.credits || 0
//       });
//     }

//     const processedData = [];
//     let creditsToDeduct = 0;

//     for (const id of ids) {
//       const idStr = id.toString();
//       const leadDoc = leads.find(doc => doc._id.toString() === idStr);
//       if (!leadDoc) continue;

//       let existingLeadIndex = userLeads[leadsField].findIndex(lead => lead.id === idStr);

//       if (existingLeadIndex === -1) {
//         userLeads[leadsField].push({ id: idStr, email: false, phone: false });
//         existingLeadIndex = userLeads[leadsField].length - 1;
//       }

//       const record = {};
//       const leadStatus = userLeads[leadsField][existingLeadIndex];

//       for (const [fieldName, fieldValue] of Object.entries(leadDoc)) {
//         if (fieldName === '_id') continue;

//         const isEmail = fieldName === emailField;
//         const isPhone = fieldName === phoneField;
//         const hasEmailData = isEmail && typeof fieldValue === 'string' && fieldValue.trim() !== '';
//         const hasPhoneData = isPhone && fieldValue !== null && fieldValue !== '';

//         if (isEmail && fields.includes('email')) {
//           if (leadStatus.email) {
//             record[fieldName] = hasEmailData ? fieldValue : 'Not Available';
//           } else {
//             if (hasEmailData) {
//               creditsToDeduct += rates.email;
//               record[fieldName] = fieldValue;
//             } else {
//               record[fieldName] = 'Not Available';
//             }
//             leadStatus.email = true;
//           }
//         } else if (isPhone && fields.includes('phone')) {
//           if (leadStatus.phone) {
//             record[fieldName] = hasPhoneData ? fieldValue : 'Not Available';
//           } else {
//             if (hasPhoneData) {
//               creditsToDeduct += rates.phone;
//               record[fieldName] = fieldValue;
//             } else {
//               record[fieldName] = 'Not Available';
//             }
//             leadStatus.phone = true;
//           }
//         } else if (!isEmail && !isPhone) {
//           record[fieldName] = fieldValue;
//         }
//       }

//       processedData.push(record);
//     }

//     if (userLeads.credits < creditsToDeduct) {
//       return res.status(403).json({
//         success: false,
//         message: `Insufficient credits. Needed: ${creditsToDeduct}, Available: ${userLeads.credits}`,
//         requiredCredits: creditsToDeduct,
//         availableCredits: userLeads.credits
//       });
//     }

//     if (creditsToDeduct > 0) {
//       userLeads.credits -= creditsToDeduct;
//       creditsUsage(req.user.id, req.user.name, creditsToDeduct, req.user.credits, req.user.adminId, req.user.role);
//     }

//     // ✅ Save ViewLeads (handles new or updated)
//     await userLeads.save();

//     // ✅ Update User credits only if needed
//     if (creditsToDeduct > 0) {
//       await User.findByIdAndUpdate(userId, { $inc: { credits: -creditsToDeduct } });
//     }

//     // ✅ Filter fields based on selected ones
//     const filteredFields = Object.keys(processedData[0] || {}).filter(field => {
//       if (field === emailField) return fields.includes('email');
//       if (field === phoneField) return fields.includes('phone');
//       return true;
//     });

//     const json2csvParser = new Parser({ fields: filteredFields });
//     const csvData = json2csvParser.parse(processedData);

//     const tempFilePath = path.join(os.tmpdir(), `leads-export-${uuidv4()}.csv`);
//     fs.writeFileSync(tempFilePath, csvData, 'utf8');

//     const key = `leads-export/${Date.now()}-${uuidv4()}.csv`;
//     await s3Client.send(new PutObjectCommand({
//       Bucket: process.env.HETZNER_BUCKET,
//       Key: key,
//       Body: fs.readFileSync(tempFilePath),
//       ContentType: 'text/csv',
//       ACL: 'public-read'
//     }));

//     const fileUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${key}`;
//     fs.unlinkSync(tempFilePath);

//     res.status(200).json({
//       success: true,
//       message: `Bulk ${source} leads exported successfully`,
//       downloadUrl: fileUrl,
//       stats: {
//         totalRequested: ids.length,
//         processed: processedData.length,
//         creditsDeducted: creditsToDeduct,
//         remainingCredits: userLeads.credits,
//         fieldsIncluded: filteredFields
//       }
//     });
//   } catch (error) {
//     console.error("Error in processBulkLeadsExport:", error);
//     res.status(500).json({
//       success: false,
//       message: "An error occurred during export",
//       error: process.env.NODE_ENV === 'development' ? error.message : undefined
//     });
//   }
// };



const processBulkLeadsExport = async (req, res) => {
  try {
    const { source, fields = [], ids = [], columns } = req.body;

    if (!Array.isArray(ids) || !ids.length)
      return res.status(400).json({ success: false, message: "Invalid or empty ids array" });
    if (!['people', 'company'].includes(source))
      return res.status(400).json({ success: false, message: "Invalid source; must be 'people' or 'company'" });
    if (!fields.length || !fields.every(f => ['email', 'phone'].includes(f)))
      return res.status(400).json({ success: false, message: "fields must include 'email' and/or 'phone'" });

    const Model      = source === 'people' ? People : Company;
    const leadsKey   = source === 'people' ? 'peopleLeads' : 'companyLeads';
    const emailField = source === 'people' ? 'business_email' : 'email';
    const phoneField = source === 'people' ? 'phone_numbers' : 'phone';
    const uniqueIds  = Array.from(new Set(ids.map(x => x.toString())));

    const getUserToUpdate = await User.findById(req.user._id);
    if (!getUserToUpdate)
      return res.status(404).json({ success: false, message: "User not found" });

    let adminId = getUserToUpdate._id;
    let adminToUpdate = getUserToUpdate;

    if (getUserToUpdate.role !== "admin") {
      if (!getUserToUpdate.adminId)
        return res.status(403).json({ success: false, message: "Unauthorized: Manager has no admin" });

      adminId = getUserToUpdate.adminId;
      adminToUpdate = await User.findById(adminId);
      if (!adminToUpdate)
        return res.status(404).json({ success: false, message: "Admin not found" });
    }

    const usersToUpdate = await User.find({ $or: [{ _id: adminId }, { adminId }] });
    if (!usersToUpdate.length)
      return res.status(404).json({ success: false, message: "No team users found" });

    const rates = creditRates[adminToUpdate.planName] || creditRates.starter;
    const docs  = await Model.find({ _id: { $in: uniqueIds } }).lean();

    // Track per-user credit usage stats
    const creditStats = {};
    for (const user of usersToUpdate) {
      creditStats[user._id] = {
        usedCredits: 0,
        emailCredits: 0,
        phoneCredits: 0
      };
    }

    let requestedColumns = Array.isArray(columns) && columns.length
      ? columns.filter(col => typeof col === 'string')
      : null;

    if (!requestedColumns) {
      const sampleDoc = docs[0] || {};
      requestedColumns = Object.keys(sampleDoc)
        .filter(k => !['_id', '__v', emailField, phoneField].includes(k))
        .concat([emailField, phoneField]);
    } else {
      if (fields.includes('email') && !requestedColumns.includes(emailField)) requestedColumns.push(emailField);
      if (fields.includes('phone') && !requestedColumns.includes(phoneField)) requestedColumns.push(phoneField);
    }

    const csvRows = [];
    const failures = [];
    let totalDeducted = 0;
    let totalEmailCredits = 0;
    let totalPhoneCredits = 0;

    for (const doc of docs) {
      const idStr = doc._id.toString();

      await Promise.all(usersToUpdate.map(async (user) => {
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

        const exists = viewLeads[leadsKey].some(l => l.id === idStr);
        if (!exists) {
          await ViewLeads.updateOne(
            { _id: user._id },
            { $push: { [leadsKey]: { id: idStr, email: { unlocked: false }, phone: { unlocked: false } } } }
          );
        }
      }));

      const userViewLeads = await ViewLeads.findOne({ _id: usersToUpdate[0]._id }).lean();
      const status = userViewLeads[leadsKey].find(l => l.id === idStr)
        || { email: { unlocked: false }, phone: { unlocked: false } };

      const row = {};

      for (const col of requestedColumns) {
        // -------- PHONE --------
        if (col === phoneField) {
          let val = Array.isArray(doc[phoneField]) ? (doc[phoneField][0] || '').trim() : (doc[phoneField] || '').trim();

          if (fields.includes('phone')) {
            if (!status.phone?.unlocked) {
              if (!val) {
                await Promise.all(usersToUpdate.map(user =>
                  ViewLeads.updateOne(
                    { _id: user._id },
                    { $set: { [`${leadsKey}.$[elem].phone`]: { unlocked: true, addedAt: new Date() } } },
                    { arrayFilters: [{ "elem.id": idStr }] }
                  )
                ));
                row[phoneField] = "Not Available";
              } else {
                const canDeduct = usersToUpdate.every(user => user.credits >= rates.phone);
                if (canDeduct) {
                  for (const user of usersToUpdate) {
                    user.credits -= rates.phone;
                    await user.save();
                    creditStats[user._id].usedCredits += rates.phone;
                    creditStats[user._id].phoneCredits += 1;
                  }
                  totalDeducted += rates.phone * usersToUpdate.length;
                  totalPhoneCredits += rates.phone * usersToUpdate.length
                  await Promise.all(usersToUpdate.map(user =>
                    ViewLeads.updateOne(
                      { _id: user._id },
                      { $set: { [`${leadsKey}.$[elem].phone`]: { unlocked: true, addedAt: new Date() } } },
                      { arrayFilters: [{ "elem.id": idStr }] }
                    )
                  ));
                  row[phoneField] = val;
                } else {
                  row[phoneField] = "Insufficient credits";
                  failures.push({ id: idStr, field: 'phone', message: 'Insufficient credits for phone' });
                }
              }
            } else {
              row[phoneField] = val || "Not Available";
            }
          } else {
            row[phoneField] = val ? "private & confidential" : "Not Available";
          }
        }

        // -------- EMAIL --------
        else if (col === emailField) {
          let val = Array.isArray(doc[emailField]) ? (doc[emailField][0] || '').trim() : (doc[emailField] || '').trim();

          if (fields.includes('email')) {
            if (!status.email?.unlocked) {
              if (!val) {
                await Promise.all(usersToUpdate.map(user =>
                  ViewLeads.updateOne(
                    { _id: user._id },
                    { $set: { [`${leadsKey}.$[elem].email`]: { unlocked: true, addedAt: new Date() } } },
                    { arrayFilters: [{ "elem.id": idStr }] }
                  )
                ));
                row[emailField] = "Not Available";
              } else {
                const canDeduct = usersToUpdate.every(user => user.credits >= rates.email);
                if (canDeduct) {
                  for (const user of usersToUpdate) {
                    user.credits -= rates.email;
                    await user.save();
                    creditStats[user._id].usedCredits += rates.email;
                    creditStats[user._id].emailCredits += 1;
                  }
                  totalDeducted += rates.email * usersToUpdate.length;
                  totalEmailCredits += rates.email * usersToUpdate.length;
                  await Promise.all(usersToUpdate.map(user =>
                    ViewLeads.updateOne(
                      { _id: user._id },
                      { $set: { [`${leadsKey}.$[elem].email`]: { unlocked: true, addedAt: new Date() } } },
                      { arrayFilters: [{ "elem.id": idStr }] }
                    )
                  ));
                  row[emailField] = val;
                } else {
                  row[emailField] = "Insufficient credits";
                  failures.push({ id: idStr, field: 'email', message: 'Insufficient credits for email' });
                }
              }
            } else {
              row[emailField] = val || "Not Available";
            }
          } else {
            row[emailField] = val ? "private & confidential" : "Not Available";
          }
        }

        // -------- OTHER FIELDS --------
        else {
          row[col] = doc[col] !== undefined ? doc[col] : '';
        }
      }

      csvRows.push(row);
    }

    // ❗ Call creditsUsage ONCE per user
    const totalLeads = uniqueIds.length;
    for (const user of usersToUpdate) {
      

        await logOrUpdateUserCredits(user._id,{
                totalLeadsRevealed: totalLeads,
                emailCredits: totalEmailCredits,
                phoneCredits: totalPhoneCredits,
                usedCredits: totalDeducted,
                totalLeaadsExported: csvRows.length
              })
    }

    // Export CSV to S3
    let downloadUrl = null;
    if (csvRows.length) {
      const parser = new Parser({ fields: requestedColumns });
      const csv = parser.parse(csvRows);

      const tmpPath = path.join(os.tmpdir(), `leads-${Date.now()}-${uuidv4()}.csv`);
      fs.writeFileSync(tmpPath, csv, 'utf8');

      const s3Key = `leads-export/${Date.now()}-${uuidv4()}.csv`;
      await s3Client.send(new PutObjectCommand({
        Bucket: process.env.HETZNER_BUCKET,
        Key: s3Key,
        Body: fs.readFileSync(tmpPath),
        ContentType: 'text/csv',
        ACL: 'public-read'
      }));
      fs.unlinkSync(tmpPath);

      downloadUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${s3Key}`;
    }
    await logActivity({
  action: "export bulk leads",
  description: {
    source,
    totalLeadsExported: csvRows.length,   // 👈 number of leads exported
    leads: csvRows.map((row, idx) => {
      const docId = uniqueIds[idx]; // keep consistent order
      return {
        id: docId,
        creditsDeducted: {
          email: (row[emailField] && row[emailField] !== 'private & confidential' && row[emailField] !== 'Not Available' && row[emailField] !== 'Insufficient credits')
            ? rates.email
            : 0,
          phone: (row[phoneField] && row[phoneField] !== 'private & confidential' && row[phoneField] !== 'Not Available' && row[phoneField] !== 'Insufficient credits')
            ? rates.phone
            : 0,
        },
        unlocked: {
          email: row[emailField],
          phone: row[phoneField]
        }
      };
    })
  },
  clientEmail: req.user.email,
  plan: req.user.planName || "starter",
  adminId: req.user.role === "admin" ? req.user._id : req.user.adminId,
  portal: "Client",
});

    return res.status(200).json({
      success: true,
      message: "Leads exported successfully",
      downloadUrl,
      stats: {
        rowsExported: csvRows.length,
        failures,
        creditsDeducted: totalDeducted,
        remainingCredits: getUserToUpdate.credits
      }
    });
  } catch (err) {
    await logException({
             url: req.originalUrl,
              method: req.method,
             request: req.body,
             func: "export bulk leads",   // hardcoded function name/message
             clientEmail: req.user.email || "",
             adminId:req.user?.role === "admin"
          ? req.user?.id
          : req.user?.adminId,
             plan: req.user.planName,
             error: err,
           })
    console.error("Error in processBulkLeadsExport:", err);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: process.env.NODE_ENV === 'development' ? err.message : undefined
    });
  }
};


const getSpecficLeadStatus = async (req, res) => {
  try {
    const { userId, leadType, leadId } = req.params;
    console.log(userId)
    if (!['companyLeads', 'peopleLeads'].includes(leadType)) {
      return res.status(400).json({ success: false, message: "Invalid leadType. Use 'companyLeads' or 'peopleLeads'." });
    }
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ success: false, message: "Invalid userId" });
    }

    // Fetch the document
    const doc = await ViewLeads.findOne({ _id: userId }).lean();
    if (!doc || !Array.isArray(doc[leadType])) {
      return res.status(404).json({ success: false, message: "ViewLeads document or array not found" });
    }

    // Try both string and ObjectId comparison
    const match = doc[leadType].find(obj => {
      if (!obj.id) return false;
      return (
        obj.id === leadId ||
        (typeof obj.id === "string" && obj.id === leadId) ||
        (typeof obj.id === "object" && obj.id.toString && obj.id.toString() === leadId)
      );
    });

    if (!match) {
      return res.status(404).json({ success: false, message: "Lead not found" });
    }

    return res.json({ success: true, lead: match });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Internal server error" });
  }
}




// Cron runs every day at midnight (change as you wish, e.g., '0 * * * *' for hourly)



// Every 30 seconds
cron.schedule('0 * * * *', async () => {
  const THIRTY_SECONDS =  30 * 24 * 60 * 60 * 1000; // 30 seconds for testing
  const now = Date.now();

  try {
    const allDocs = await ViewLeads.find({});

    for (const doc of allDocs) {
      let changed = false;

      // Update peopleLeads in-place
      for (let i = 0; i < (doc.peopleLeads || []).length; i++) {
        let lead = doc.peopleLeads[i];

        // Email unlock expiry
        if (lead.email?.unlocked && lead.email?.addedAt) {
          if (now - new Date(lead.email.addedAt).getTime() >= THIRTY_SECONDS) {
            doc.peopleLeads[i].email.unlocked = false;
            changed = true;
          }
        }

        // Phone unlock expiry
        if (lead.phone?.unlocked && lead.phone?.addedAt) {
          if (now - new Date(lead.phone.addedAt).getTime() >= THIRTY_SECONDS) {
            doc.peopleLeads[i].phone.unlocked = false;
            changed = true;
          }
        }
      }

      // Update companyLeads in-place
      for (let i = 0; i < (doc.companyLeads || []).length; i++) {
        let lead = doc.companyLeads[i];

        // Email unlock expiry
        if (lead.email?.unlocked && lead.email?.addedAt) {
          if (now - new Date(lead.email.addedAt).getTime() >= THIRTY_SECONDS) {
            doc.companyLeads[i].email.unlocked = false;
            changed = true;
          }
        }

        // Phone unlock expiry
        if (lead.phone?.unlocked && lead.phone?.addedAt) {
          if (now - new Date(lead.phone.addedAt).getTime() >= THIRTY_SECONDS) {
            doc.companyLeads[i].phone.unlocked = false;
            changed = true;
          }
        }
      }

      // Save only if anything was changed
      if (changed) {
        doc.markModified('peopleLeads');
        doc.markModified('companyLeads');
        await doc.save();
        console.log(`Expired unlocks updated for user ${doc._id} at ${new Date().toISOString()}`);
      }
    }
    console.log('✅ [TEST] Unlock expiry cron ran at', new Date().toISOString());
  } catch (error) {
    console.error('❌ Error in unlock expiry cron:', error);
  }
});






module.exports = {processBulkLeads, processBulkLeadsExport, getSpecficLeadStatus}