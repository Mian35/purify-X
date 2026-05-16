const mongoose = require ("mongoose");
const { Schema, model } = mongoose;

const companySchema = new Schema(
  {
    company_name: {
      type: String,
      required: true,
    },
    company_domain: {
      type: String,
      required: true,
      unique: true,
    },
    industry: {
      type: String,
      required: true,
    },
    location: {
      type: String,
      required: true,
    },
    country: {
      type: String,
      required: true,
    },
    year_found: {
      type: Number,
      required: true,
    },
    size_range: {
      type: String,
      required: true,
    },
    linked_URL: {
      type: String,
      required: true,
    },
    size: {
      type: Object,
      required: true,
    },
    phone: {
      type: String,
      required: true,
    },
    address_filter: {
      type: String,
      required: true,
    },
    size_range: {
      min: { type: Number },
      max: { type: Number },
    },
    technologies: {
      type: String,
      required: true,
    },

    postal_code: {
      type: String,
      required: true,
    },
    industry: {
      type: String,
      required: true,
    },
    annual_revenue: {
      type: Number,
      required: true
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
    
  },
  { 
    timestamps: true, 
    
  }
);

const Company = mongoose.model("companies", companySchema);

module.exports = Company;
