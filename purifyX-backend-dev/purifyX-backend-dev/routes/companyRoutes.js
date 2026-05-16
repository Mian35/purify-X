const express = require('express');
const router = express.Router();
const companyController = require ('../controllers/companyController');
const companyService = require('../services/companyService')
const auth = require('../middleware/auth');

router.get('/getAllCompanies', auth, companyService.getAllCompanies);
 router.get('/:id',auth, companyController.getCompanyById)
 router.delete('/:id',auth, companyController.deleteCompanyById)
 router.patch('/:id',auth, companyController.resetCompanyFunding);
 router.patch('/email-credits/:id', auth, companyController.updateEmailCredits)
 router.patch('/phone-credits/:id', auth, companyController.updatePhoneCredits)
module.exports = router;
