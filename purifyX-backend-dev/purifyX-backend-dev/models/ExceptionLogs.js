const mongoose = require("mongoose");

const exceptionLogSchema = new mongoose.Schema({
  portal: { type: String, 
    default: "Client" 
},

  url: { type: String, required: true }, 
  method: {
      type: String,
      enum: ["GET","POST","PUT","PATCH","DELETE","OPTIONS","HEAD","TRACE","CONNECT","UNKNOWN"],
      default: "UNKNOWN",
      set: v => String(v || "UNKNOWN").toUpperCase()
    },
  request: { type: Object, default: {} },
  func: { type: String, required: true },        // Function/message
  clientEmail: { type: String, default: "" }, 
  plan: { type: String, default: "starter" },
  error: { type: String, required: true },       // Exception message
  adminId: {
      type: mongoose.Schema.Types.ObjectId,
                   ref: 'Users', // Reference to the User model
                   required: true
  },
  timestamp: { type: Date, default: Date.now },
    // UTC timestamp
});

module.exports =  mongoose.model("exception_logs", exceptionLogSchema);