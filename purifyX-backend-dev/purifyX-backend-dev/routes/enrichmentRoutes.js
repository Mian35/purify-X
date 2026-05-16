const express = require('express');
const router = express.Router();
const multer = require("multer");
const auth = require("../middleware/auth")
const enrichmentController = require("../controllers/enrichmentController");
const {restrictTo} = require('../middleware/permissions')
const path = require("path");
const fs = require("fs");

const uploadDir = path.join(__dirname, "..", "uploads");
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
      cb(null, uploadDir); // Save in "uploads" folder
    },
    filename: (req, file, cb) => {
      cb(null, `${Date.now()}_${file.originalname}`); // Unique filename
    },
  });
  
  const upload = multer({ storage });
  

router.post('/file', auth,restrictTo('admin','manager'), upload.single('file'),enrichmentController.addFile);
router.patch('/list-name/:id', auth, enrichmentController.updateEnrichmentListName);
router.get('/data', auth,restrictTo('admin','manager'), enrichmentController.getContacts);
router.get('/hubspot/contacts', restrictTo('admin','manager'),enrichmentController.getContacts);
router.get('/sales-force/contacts', restrictTo('admin','manager'),enrichmentController.getContactsFromSalesforce);
router.get('/sales-force/companies', auth, restrictTo('admin','manager'),enrichmentController.getCompaniesFromSalesforce);
router.get('/hubspot/companies', restrictTo('admin','manager'),enrichmentController.getCompanies);
router.get('/history', auth, enrichmentController.getEnrichmentHistory)
router.post('/enrich-companies', auth,upload.single('file'),restrictTo('admin','manager'), enrichmentController.enrichmentCompanyApi)
router.post('/enrich-people', auth,upload.single('file'),restrictTo('admin','manager'), enrichmentController.enrichmentPeopleApi);
router.post('/hubspot', upload.single('file'),restrictTo('admin','manager'), enrichmentController.pushDataToHubspot)
router.post('/hubspot/companies', upload.single('file'),restrictTo('admin','manager'), enrichmentController.pushCompaniesToHubspot);
router.post('/sales-force/companies', auth,restrictTo('admin','manager'), enrichmentController.createCompaniesFromSalesforce);
router.delete('/remove',auth, enrichmentController.deleteEnrichmentHistory);

module.exports = router