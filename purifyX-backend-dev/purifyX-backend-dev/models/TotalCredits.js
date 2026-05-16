const mongoose = require('mongoose');

const totalCreditsSchema = new mongoose.Schema({
  _id: {
    type: String,
    required: true,
    alias: 'userId' // This allows you to use 'userId' in your code while storing as '_id'
  },
  name: {
    type: String,
    required: true
  },
 totalCredits:{
    type: Number,
    required: true
 },
 usedCredits:{
    type: Number,
    required: true
 },
 role: {
        type: String,
        enum: ['member', 'manager', 'admin'],
       default: 'admin'
    },
    totalLeaadsExported: {
       type: Number,
    required: true
    },
    totalLeadsEnriched: {
       type: Number,
    required: true
    },
    totalLeadsRevealed: {
       type: Number,
    required: true
    },
    emailCredits: {
      type: Number,
    required: true
    },
    phoneCredits: {
       type: Number,
    required: true
    },
  adminId: {
          type: mongoose.Schema.Types.ObjectId,
               ref: 'Users', // Reference to the User model
              
     },
}, {
  _id: false, // Disable auto _id generation
  versionKey: false // Disable the version key (__v)
});

const TotalCredits = mongoose.model('totalcredits', totalCreditsSchema);

module.exports = TotalCredits;