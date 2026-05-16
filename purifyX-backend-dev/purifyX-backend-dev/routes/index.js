const express = require('express');
const router = express.Router();

const userRoutes = require('./userRoutes');
const authRoutes = require('./authRoutes');
const companyRoutes = require('./companyRoutes');
const listRoutes = require('./listRoutes');
const memberRoutes = require('./MemberRoutes');
const peopleRoutes = require('./peopleRoutes');
const billingRoutes = require('./billingRoutes');
const generalRoutes = require('./generalRoutes');
const enrichmentRoutes = require('./enrichmentRoutes');
const savedSearchRoutes = require('./savedsearchRoutes');
const viewLeadsRoutes = require('./viewLeadsRoutes')
const teamRoutes = require('./teamRoutes')

router.use('/user',userRoutes);
router.use('/auth',authRoutes);
router.use('/company', companyRoutes);
router.use('/list', listRoutes);
router.use('/members', memberRoutes);
router.use('/people',peopleRoutes);
router.use('/billing',billingRoutes);
router.use('/general',generalRoutes);
router.use('/enrichment',enrichmentRoutes);
router.use('/saved-search', savedSearchRoutes);
router.use('/leads', viewLeadsRoutes);
router.use('/teams', teamRoutes)
module.exports = router