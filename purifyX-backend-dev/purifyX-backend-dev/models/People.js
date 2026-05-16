const mongoose = require("mongoose");

const PeopleSchema = new mongoose.Schema({
    first_name: { type: String, required: true },
    last_name: { type: String, required: true },
    full_name: {type: String, required: true},
    job_title: { type: String },
    business_email: { type: String }, // Storing emails as an array
    phone_numbers: { type: String }, // Storing phone numbers as an array
    company_name: { type: String },
    company_industry: { type: String },
    company_website: { type: String },
    company_size: {
      min: { type: Number },
      max: { type: Number },
    },
    company_founded: { type: Number },
    region: { type: String },
    linkedin_url: { type: String },
    company_linkedin_url: { type: String },
    company_location_name: { type: String },
    company_location_region: { type: String },
    company_postal_code: {type: String},
    technologies:{type: String},
     annual_revenue: {
      type: Number,
      required: true
    },
     company_founded: {
      type: Number,
      required: true,
    },
    number_of_employees: {
      type: Number
    },
    total_funding: {
      type: Number,
      required: true
    },
    latest_funding_amount: {
      type: Number,
      required: true
    },
     latest_funding: {
      type: String,
      required: true
    },
    last_raised_at: {
       type: Number,
      required: true
    },
    number_of_retail_locations: {
       type: Number,
      required: true
    }
    
  }, { timestamps: true });
  
  const People = mongoose.model("People", PeopleSchema);
  module.exports = People;