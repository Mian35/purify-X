const ExceptionLogs = require("../models/ExceptionLogs");

/**
 * Logs an exception into DB
 * @param {Object} params
 * @param {String} params.url           - API endpoint (e.g. req.originalUrl)
 * @param {String} [params.method]      - HTTP method (e.g. req.method)
 * @param {Object} params.request       - Request body (or the full req if you prefer)
 * @param {String} params.func          - Function/message
 * @param {String} [params.clientEmail] - Client email (optional)
 * @param {String|ObjectId} [params.adminId]
 * @param {String} [params.plan]
 * @param {Error|String} params.error   - Exception/Error object
 */
async function logException({
  url,
  method,
  request,
  func,
  clientEmail = "",
  adminId,
  plan,
  error
}) {
  try {
    // Try to infer the HTTP method if not explicitly provided
    const httpMethod =
      (method && String(method).toUpperCase()) ||
      (request && request.method && String(request.method).toUpperCase()) ||
      "UNKNOWN";

    await ExceptionLogs.create({
      url,
      method: httpMethod,
      request,
      func,
      clientEmail,
      adminId,
      plan,
      error: error?.stack || error?.message || String(error),
      // createdAt will be auto if you have timestamps on the schema; otherwise you can add:
      // createdAt: new Date()
    });
  } catch (dbError) {
    console.error("❌ Failed to log exception:", dbError);
  }
}

module.exports = logException;
