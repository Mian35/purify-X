const express = require('express');
const router = express.Router();
const viewLeadsController = require("../controllers/viewLeadsController");
const auth = require('../middleware/auth');
const { restrictTo } = require('../middleware/permissions');



router.post('/bulk', auth,restrictTo('admin','manager'), viewLeadsController.processBulkLeads);
router.post('/bulk-export', auth,restrictTo('admin','manager'), viewLeadsController.processBulkLeadsExport);
router.get('/single/:userId/:leadType/:leadId',viewLeadsController.getSpecficLeadStatus)

module.exports = router