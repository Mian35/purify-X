const mongoose = require("mongoose");

const billingHistorySchema = new mongoose.Schema({
    planId: {
        type: String
    },
    amount: {
        type: Number
    },
    invoiceId: {
        type: String
    },
    invoiceUrl: {
         type: String,
         default: null
    },

    dueDate: {
        type: Date
    },
    status: {
        type: String,
        enum: ['paid', 'pending', 'failed'],
       default: 'paid'
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
              required: true,
    }, 
    type: {
        type: String
    },
},
{timestamps: true}
);

const BillingHistory = mongoose.model('billinghistory',billingHistorySchema);
module.exports = BillingHistory