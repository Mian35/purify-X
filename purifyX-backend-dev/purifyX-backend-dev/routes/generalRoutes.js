const express = require('express');
const router = express.Router();
const generalController = require('../controllers/generalController')
router.get('/cities', generalController.getCitiesAndStates)
router.post('/country', generalController.addCountry);
router.get('/jobs', generalController.getJobTitles)
router.get('/data', generalController.getCountry);






module.exports = router