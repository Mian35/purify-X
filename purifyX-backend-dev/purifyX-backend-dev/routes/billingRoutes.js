const express = require('express');
const router = express.Router();
const {stripeCheckout, stripeCustomerPortal, setupIntent, getPaymentMethods, setDefaultPaymentMethod, deletePaymentMethod} = require('../controllers/billingController');
const {getBillingHistory} = require('../controllers/billingController');
const auth = require('../middleware/auth');


router.post('/create-checkout-session', auth,stripeCheckout );
router.get('/history', auth, getBillingHistory);
router.post('/change',auth, stripeCustomerPortal);
router.post('/setup-intent', auth, setupIntent);
router.get('/', auth, getPaymentMethods);

router.put('/:id/set-default', auth, setDefaultPaymentMethod);
router.delete('/:id', auth, deletePaymentMethod);
module.exports = router