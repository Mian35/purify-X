const express = require('express');
const router = express.Router();

const savedSearchController = require("../controllers/savedSearchController");
const auth = require('../middleware/auth');


router.post('/new',auth, savedSearchController.create);
router.get('/all/:source',auth, savedSearchController.get);
router.patch('/update/:parentId/:searchId',auth, savedSearchController.update);
router.delete('/delete/:parentId/:searchId',auth, savedSearchController.remove);
router.delete('/delete/:parentId',auth, savedSearchController.deleteParentSavedSearch);
router.patch('/update/:parentId',auth, savedSearchController.updateParentSavedSearchName)

module.exports = router