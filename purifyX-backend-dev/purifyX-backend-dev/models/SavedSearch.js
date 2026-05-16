const mongoose = require('mongoose');

const searchItemSchema = new mongoose.Schema({}, {
    _id: true,           // each item still has its own _id (important for updates)
    strict: false         // allow any keys inside
  });
  
  const savedSearchSchema = new mongoose.Schema({
    name: {
      type: String,
      required: true
    },
    source: {
      type: String,
      required: true
    },
    searches: [searchItemSchema],  // using the flexible sub-schema
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users',
      required: true
    }
  }, { timestamps: true });
  
  const savedSearches = mongoose.model('savedsearches', savedSearchSchema);
  module.exports = savedSearches;