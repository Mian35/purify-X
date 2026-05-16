const express = require('express');
const router = express.Router();
const teamController = require('../controllers/teamController'); 
const auth = require('../middleware/auth');

router.post('/create', auth,  teamController.createTeam);
router.get('/', auth, teamController.getTeam)
router.patch('/assign-manager/:id/:managerId', auth, teamController.assignTeamToManager)
router.patch('/add-member/:teamId', auth, teamController.addMembersToTeam)
router.patch('/remove-member/:teamId', auth, teamController.removeMemberFromTeam);
router.patch('/remove-manager/:teamId', auth, teamController.removeManagerFromTeam);
router.patch('/admin-assign-credits', auth, teamController.adminAssignCredits);
router.patch('/name/:id', auth, teamController.remaneTeam);
router.delete('/remove', auth, teamController.deleteTeam);
router.get('/specfic', auth, teamController.getMyTeams)




module.exports = router