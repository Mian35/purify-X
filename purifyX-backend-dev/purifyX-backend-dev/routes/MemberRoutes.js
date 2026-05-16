const express = require('express');
const router = express.Router();
const MemberController = require("../controllers/memberController");
const auth = require('../middleware/auth');
const { restrictTo } = require('../middleware/permissions');

router.get('/all', auth, restrictTo('admin', 'manager'), MemberController.getMembers);
router.get('/accepted', auth, restrictTo('admin', 'manager'), MemberController.getAcceptedMembers);
router.post('/invite', auth , restrictTo('admin', 'manager'), MemberController.inviteMembers);
router.patch('/change-role', auth , restrictTo('admin', 'manager'), MemberController.updateMemberRole);
router.patch('/rejected', MemberController.rejectInvitedUser)
router.delete('/remove/:id', auth , restrictTo('admin', 'manager'), MemberController.deleteMember);

module.exports = router
