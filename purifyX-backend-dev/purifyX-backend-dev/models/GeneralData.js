const mongoose = require("mongoose");

const generalSchema = new mongoose.Schema({
  country: {
    name: { type: [String], required: true, unique: true }, // Ensure country names are unique
    states: { type: [String], default: [] },
    industries: {
      people: { industries: { type: [String], default: [] } },
      company: { industries: { type: [String], default: [] } },
    },
  },
});

const GeneralData = mongoose.model("GeneralData", generalSchema);
module.exports = GeneralData;
