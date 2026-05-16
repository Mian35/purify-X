const express = require('express');
const router = express.Router();
const peopleController =require('../controllers/peopleController');
const auth = require('../middleware/auth');
const peopleService = require('../services/peopleService')

router.get('/all',auth, peopleService.getAllPeople);
// router.get('/:id', peopleController.getById);
// router.patch('/:id',peopleController.updatePeople)
router.get('/phones',auth, peopleController.getPeoplePhone)
router.get('/emails',auth, peopleController.getPeopleEmail);
router.patch('/email-credits/:id', auth, peopleController.updateEmailCredits);
router.patch('/phone-credits/:id', auth, peopleController.updatePhoneCredits);

module.exports = router;