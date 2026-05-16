const mongoose = require('mongoose');

const unlockFieldSchema = new mongoose.Schema({
  unlocked: { type: Boolean, default: false },
  addedAt: { type: Date } // Set only when unlocked
}, { _id: false });

const leadSchema = new mongoose.Schema({
  id: { type: String, required: true },
  email: { type: unlockFieldSchema, default: () => ({ unlocked: false }) },
  phone: { type: unlockFieldSchema, default: () => ({ unlocked: false }) }
}, { _id: false });

const viewLeadsSchema = new mongoose.Schema({
  _id: { type: String, required: true, alias: 'userId' },
  companyLeads: [leadSchema],
  peopleLeads: [leadSchema],
  adminId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Users'
  },
   teamId: {
              type: mongoose.Schema.Types.ObjectId,
                   ref: 'Teams', // Reference to the User model
                  default: null
         },
}, {
  _id: false,
  versionKey: false
});

const ViewLeads = mongoose.model('ViewLeads', viewLeadsSchema);

module.exports = ViewLeads;
