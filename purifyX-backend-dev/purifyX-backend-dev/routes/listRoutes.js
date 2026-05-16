const express = require('express');
const router = express.Router();
const listController = require("../controllers/listController");
const auth = require('../middleware/auth');
const { restrictTo } = require('../middleware/permissions');

router.post('/newlist', auth, listController.createList);
router.get('/lists', auth, listController.getList);
router.get('/specfic', auth, listController.getSpecficList);
router.post('/addCompanyToList/:listId', auth, listController.addCompaniesToList);
router.get('/getlist/:id', auth, listController.getCompaniesList );
router.delete('/remove', auth,  listController.deleteList);
router.delete('/remove-leads', auth, listController.removeLeadsFromList)
router.post('/export-leads',auth,  listController.exportLeadsToAnotherList);
router.patch('/update/:id', auth,  listController.updateListName)
//router.patch('/credits/:id', auth, restrictTo('admin','manager'), listController.deductCreditsForList)
router.patch('/credits/:listId', auth, listController.addToDeductForList)

module.exports = router;