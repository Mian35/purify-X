const mongoose = require("mongoose");

const enrichmentHistorySchema = new mongoose.Schema({
    name: {
        type: String
    },
    type: {
        type: String
    },
    status:{
        type: String
    },
    totalLeads: {
        type: Number
    },
    enrichedLeads: {
        type: Number
    },
    fileUrl: {
        type: String
    },
    selected: {
        type: String
    },
    userId: {
            type: mongoose.Schema.Types.ObjectId,
                  ref: 'Users', // Reference to the User model
                  required: true,
        },
        adminId: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
             
            },
             managerId: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
             
            },
             teamId: {
              type: mongoose.Schema.Types.ObjectId,
              ref: 'Teams', // Reference to the User model
             
            },
}, 
{timestamps: true}
);
const EnrichmentHistory = mongoose.model('enrichmenthistory', enrichmentHistorySchema);

module.exports = EnrichmentHistory