// models/ActivityLogs.js
const mongoose = require("mongoose");

const ActivityLogSchema = new mongoose.Schema({
  portal: { type: String, default: "Client" },
  description: { type: Object, default: {} },
  action: { type: String, required: true },
  clientEmail: { type: String, default: "" },
  plan: { type: String, default: "starter" },
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Users",
    required: true,
  },
  timestamp: { type: Date, default: Date.now },
});

// ⚠️ Use the 3rd arg to force the collection name you expect.
// If you really want the typo name, change "activity_logs" to "activty_logs".
module.exports = mongoose.model("ActivityLog", ActivityLogSchema, "activity_logs");
