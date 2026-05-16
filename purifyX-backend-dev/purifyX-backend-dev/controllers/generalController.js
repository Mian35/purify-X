const GeneralData = require("../models/GeneralData");
const appError = require("../utils/appError");
const People = require("../models/People");
const fs = require("fs");
const Company = require("../models/Cpmpany");

const addCountry = async (req, res) => {
    try {
      const countryData = {
        name: [
          'Albania', 'Algeria', 'Andorra', 'Argentina', 'Armenia', 
'Australia', 'Austria', 'Azerbaijan', 'Bangladesh', 'Belarus', 
'Belgium', 'Bosnia and Herzegovina', 'Brazil', 'Bulgaria', 
'Canada', 'Cayman Islands', 'China', 'Colombia', 'Croatia', 
'Cyprus', 'Czech Republic', 'Czechia', 'Denmark', 'Egypt', 
'El Salvador', 'Estonia', 'Ethiopia', 'Finland', 'France', 
'Germany', 'Greece', 'Guadeloupe', 'Hong Kong', 'Hungary', 
'Iceland', 'India', 'Indonesia', 'Ireland', 'Israel', 'Italy', 
'Jersey', 'Kazakhstan', 'Kosovo', 'Latvia', 'Liechtenstein', 
'Lithuania', 'Luxembourg', 'Macedonia (FYROM)', 'Malta', 
'Mayotte', 'Mexico', 'Moldova', 'Monaco', 'Montenegro', 
'Netherlands', 'New Caledonia', 'New Zealand', 'Nigeria', 
'North Macedonia', 'Norway', 'Pakistan', 'Papua New Guinea', 
'Philippines', 'Poland', 'Portugal', 'Reunion', 'Romania', 
'Russia', 'San Marino', 'Serbia', 'Singapore', 'Slovakia', 
'Slovenia', 'Solomon Islands', 'South Africa', 'Spain', 
'Sweden', 'Switzerland', 'Tuerkiye', 'Turkey', 'Türkiye', 
'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 
'United States', 'Vatican City', 'Venezuela'
        ],
        states: [
          "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado",
          "Connecticut", "Delaware", "Florida", "Georgia", "Hawaii", "Idaho",
          "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana",
          "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
          "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada",
          "New Hampshire", "New Jersey", "New Mexico", "New York",
          "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon",
          "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
          "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
          "West Virginia", "Wisconsin", "Wyoming"
        ],
        industries: {
          people: {
            industries: [
             "executive office",
  "libraries",
  "research",
  "broadcast media",
  "management consulting",
  "gambling & casinos",
  "professional training & coaching",
  "investment banking",
  "business supplies and equipment",
  "publishing",
  "civil engineering",
  "shipbuilding",
  "government administration",
  "logistics and supply chain",
  "railroad manufacture",
  "music",
  "defense & space",
  "mining & metals",
  "consumer goods",
  "primary/secondary education",
  "computer games",
  "legal services",
  "animation",
  "farming",
  "health, wellness and fitness",
  "real estate",
  "construction",
  "apparel & fashion",
  "religious institutions",
  "computer networking",
  "printing",
  "hospital & health care",
  "venture capital & private equity",
  "political organization",
  "fishery",
  "transportation/trucking/railroad",
  "supermarkets",
  "textiles",
  "wireless",
  "nanotechnology",
  "building materials",
  "capital markets",
  "market research",
  "medical practice",
  "law enforcement",
  "ranching",
  "graphic design",
  "writing and editing",
  "events services",
  "consumer services",
  "international trade and development",
  "chemicals",
  "law practice",
  "telecommunications",
  "entertainment",
  "outsourcing/offshoring",
  "semiconductors",
  "wine and spirits",
  "furniture",
  "maritime",
  "online media",
  "education management",
  "legislative office",
  "civic & social organization",
  "glass, ceramics & concrete",
  "marketing and advertising",
  "accounting",
  "museums and institutions",
  "judiciary",
  "wholesale",
  "renewables & environment",
  "fine art",
  "motion pictures and film",
  "non-profit organization management",
  "utilities",
  "sports",
  "import and export",
  "facilities services",
  "consumer electronics",
  "airlines/aviation",
  "machinery",
  "electrical/electronic manufacturing",
  "architecture & planning",
  "fund-raising",
  "individual & family services",
  "banking",
  "food & beverages",
  "industrial automation",
  "security and investigations",
  "leisure, travel & tourism",
  "philanthropy",
  "commercial real estate",
  "computer software",
  "automotive",
  "think tanks",
  "veterinary",
  "investment management",
  "information technology and services",
  "paper & forest products",
  "environmental services",
  "retail",
  "performing arts",
  "recreational facilities and services",
  "pharmaceuticals",
  "design",
  "international affairs",
  "plastics",
  "tobacco",
  "translation and localization",
  "government relations",
  "military",
  "hospitality",
  "media production",
  "mental health care",
  "computer hardware",
  "medical devices",
  "food production",
  "oil & energy",
  "e-learning",
  "computer & network security",
  "sporting goods",
  "program development",
  "financial services",
  "insurance",
  "arts and crafts",
  "photography",
  "cosmetics",
  "alternative medicine",
  "mechanical or industrial engineering",
  "dairy",
  "public policy",
  "human resources",
  "higher education",
  "public relations and communications",
  "packaging and containers",
  "internet",
  "information services",
  "biotechnology",
  "newspapers",
  "alternative dispute resolution",
  "aviation & aerospace",
  "staffing and recruiting",
  "public safety",
  "restaurants",
  "luxury goods & jewelry",
  "package/freight delivery",
  "warehousing"
            ],
          
          },
          company: {
            industries:[
                "alternative medicine",
                "real estate",
                "farming",
                "financial services",
                "health, wellness and fitness",
                "construction",
                "program development",
                "translation & localization",
                "apparel & fashion",
                "environmental services & clean energy",
                "venture capital & private equity",
                "computer networking",
                "religious institutions",
                "agriculture",
                "political organization",
                "hospital & health care",
                "printing",
                "fishery",
                "marketing & advertising",
                "finance",
                "textiles",
                "supermarkets",
                "import & export",
                "libraries",
                "transportation/trucking/railroad",
                "research",
                "professional training & coaching",
                "management consulting",
                "gambling & casinos",
                "investment banking",
                "museums & institutions",
                "publishing",
                "broadcast media",
                "business supplies and equipment",
                "government administration",
                "writing & editing",
                "civil engineering",
                "shipbuilding",
                "defense & space",
                "music",
                "manufacturing",
                "mining & metals",
                "consumer goods",
                "computer games",
                "legal services",
                "transportation",
                "animation",
                "primary/secondary education",
                "logistics and supply chain",
                "packaging & containers",
                "railroad manufacture",
                "semiconductors",
                "outsourcing/offshoring",
                "wine and spirits",
                "maritime",
                "furniture",
                "online media",
                "education management",
                "wine & spirits",
                "accounting",
                "glass, ceramics & concrete",
                "civic & social organization",
                "legislative office",
                "wholesale",
                "marketing and advertising",
                "judiciary",
                "museums and institutions",
                "renewables & environment",
                "business supplies & equipment",
                "fine art",
                "motion pictures and film",
                "recreational facilities & services",
                "arts & crafts",
                "nanotechnology",
                "wireless",
                "building materials",
                "capital markets",
                "international trade & development",
                "market research",
                "ranching",
                "medical practice",
                "law enforcement",
                "graphic design",
                "writing and editing",
                "consumer services",
                "events services",
                "international trade and development",
                "chemicals",
                "entertainment",
                "law practice",
                "telecommunications",
                "commercial real estate",
                "",
                "leisure, travel & tourism",
                "philanthropy",
                "automotive",
                "think tanks",
                "computer software",
                "information technology and services",
                "veterinary",
                "non-profits & non-profit services",
                "investment management",
                "environmental services",
                "paper & forest products",
                "performing arts",
                "retail",
                "recreational facilities and services",
                "pharmaceuticals",
                "design",
                "international affairs",
                "plastics",
                "translation and localization",
                "government relations",
                "military",
                "tobacco",
                "sports",
                "utilities",
                "facilities services",
                "import and export",
                "non-profit organization management",
                "staffing & recruiting",
                "machinery",
                "airlines/aviation",
                "consumer electronics",
                "nonprofit organization management",
                "individual & family services",
                "architecture & planning",
                "fund-raising",
                "food & beverages",
                "electrical/electronic manufacturing",
                "banking",
                "consulting",
                "industrial automation",
                "security and investigations",
                "health, wellness & fitness",
                "logistics & supply chain",
                "security & investigations",
                "photography",
                "mechanical or industrial engineering",
                "public policy",
                "human resources",
                "public relations and communications",
                "higher education",
                "motion pictures & film",
                "internet",
                "information services",
                "packaging and containers",
                "biotechnology",
                "newspapers",
                "alternative dispute resolution",
                "luxury goods & jewelry",
                "aviation & aerospace",
                "facilities & services",
                "public safety",
                "package/freight delivery",
                "information technology & services",
                "staffing and recruiting",
                "restaurants",
                "warehousing",
                "executive office",
                "media production",
                "hospitality",
                "medical devices",
                "food production",
                "computer hardware",
                "mental health care",
                "public relations & communications",
                "e-learning",
                "oil & energy",
                "computer & network security",
                "sporting goods",
                "dairy",
                "insurance",
                "cosmetics",
                "arts and crafts"
              ]
          }
        }
      };
  
      // Use upsert: If the country exists, update it; otherwise, create a new one
      const updatedCountry = await GeneralData.findOneAndUpdate(
        { "country.name": "United States" },
        { country: countryData },
        { new: true, upsert: true }
      );
  
      res.status(201).json({
        message: "United States added/updated successfully",
        country: updatedCountry,
      });
    } catch (error) {
      res.status(500).json({ error: "Error adding United States", details: error.message });
    }
  };
  


const getCountry = async (req, res) => {
  try {
      

      const countryData = await GeneralData.findOne({ _id:'67b453c360fbcd8b7b129fdc' });

      if (!countryData) {
          return appError(res, 404, false, "No country found!", null);
      }

      appError(res, 200, true, "Country found", countryData);
  } catch (error) {
      appError(res, 500, false, "Internal server error", error.message);
  }
};
const getJobTitles = async (req, res) =>  {
    try {
        console.log("Fetching unique job titles...");
        
        const jobTitles = await Company.aggregate([
          { $group: { _id: "$industry" } },
          { $project: { _id: 0, job_title: "$_id" } },
        ]);
    
        const jobTitleArray = jobTitles.map((item) => item.job_title);
    
        // Save to a JSON file
        fs.writeFileSync("job_titles.json", JSON.stringify(jobTitleArray, null, 2));
    
        console.log("✅ Job titles saved to job_titles.json");
        process.exit();
      } catch (error) {
        console.error("❌ Error fetching job titles:", error);
        process.exit(1);
      }
};

const getCitiesAndStates = async (req, res) => {
  try {
    const getData = await GeneralData.findOne({ _id: '68076c356dfaf43c96bbeca2' }).lean(); 
    // .lean() gives a plain JS object (faster + easy to manipulate)

    if (!getData) {
      return res.status(404).send({ message: 'Data not found' });
    }

    const { search, country } = req.query;
    const selectedCountry = country || 'United States';

    const countryData = getData[selectedCountry];

    if (!countryData) {
      return res.status(404).send({ message: `Country '${selectedCountry}' not found.` });
    }

    // Perform filtering
    let results;
    if (search) {
      const lowerSearch = search.toLowerCase();
      results = countryData.filter(item => item.toLowerCase().includes(lowerSearch));
    } else {
      results = countryData;
    }

    // Return only the results array (no 'country' field, nothing extra)
    res.send({ results });

  } catch (error) {
    console.error(error);
    res.status(500).send({ message: 'Server Error' });
  }
};




module.exports = {addCountry, getCountry, getJobTitles, getCitiesAndStates}