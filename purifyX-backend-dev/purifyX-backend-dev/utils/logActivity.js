// utils/logActivity.js
const ActivityLog = require("../models/ActivityLogs");

/**
 * Logs an activity into DB (activity_logs collection)
 *
 * @param {Object} params
 * @param {String} params.action               - required
 * @param {Object} [params.description={}]     - details to record
 * @param {String} [params.clientEmail=""]     - optional
 * @param {String} [params.plan="starter"]     - optional
 * @param {String|ObjectId} params.adminId     - required
 * @param {String} [params.portal="Client"]    - optional
 */
async function logActivity({
  action,
  description = {},
  clientEmail = "",
  plan = "starter",
  adminId,
  portal = "Client",
}) {
  try {
    await ActivityLog.create({
      portal,
      description,
      action,
      clientEmail,
      plan,
      adminId,
      // timestamp auto
    });
  } catch (dbError) {
    console.error("❌ Failed to log activity:", dbError?.message || dbError);
  }
}

module.exports = logActivity;
