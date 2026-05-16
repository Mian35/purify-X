const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');
const auth = require('../middleware/auth');
const rateLimiter = require('../middleware/rateLimit');
const getLocation = require('../services/locationService');
require('dotenv').config();
const crypto = require("crypto");
const { default: axios } = require('axios');

const oauth_base_url = process.env.SALES_FORCE_LOGIN_URL + '/services/oauth2'
function generateCodeVerifier() {
  return crypto.randomBytes(32).toString("hex");
}

const currCodeVerifier = generateCodeVerifier();
console.log("currCodeVerifier====================>>>>>", currCodeVerifier);

const generateCodeChallenge = (codeVerifier) => {
      const hash = crypto
        .createHash("sha256")
        .update(codeVerifier)
        .digest("base64");
    
      const base64 = hash
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=+$/, "");
      console.log("codeChallenge====================>>>>>", base64);
      return base64;
    };

    const currCodeChallenge = generateCodeChallenge(currCodeVerifier);
    const query_params_with_credentials = {
      client_id: process.env.SALES_FORCE_CONSUMER_KEY,
      client_secret: process.env.SALES_FORCE_CONSUMER_SECRET,
      redirect_uri: process.env.SALES_FORCE_REDIRECT_URI
  };

router.post('/register', authController.register);
router.patch('/verify/:token', authController.verifyUser)
router.patch('/resend-code',authController.resendVerificationCode)
router.post('/login', authController.login);
router.post('/invited', authController.addressInvitedUser)
router.post('/set-password/:id/:memberId', authController.setInvitedUserPassword)
router.post('/logout',authController.logout)
router.post('/forget-password',rateLimiter, authController.forgetPassword);
router.post('/reset-password', authController.resetPassword)
router.get('/me', auth, authController.getme);
router.get("/location", getLocation);
router.post('/google-auth', authController.googleAuth);
router.get('/connect/hubspot', (req, res) => {
  console.log(process.env.HUBSPOT_REDIRECT_URI)
  const authUrl = `https://app-na2.hubspot.com/oauth/authorize?client_id=d4551b39-3f1d-4b5a-855c-2369b5284acd&redirect_uri=https://api.purifyx.ai/api/v1/auth/callback&scope=crm.import%20oauth%20crm.export%20crm.objects.contacts.write%20crm.objects.companies.write%20crm.lists.write%20crm.objects.companies.read%20crm.lists.read%20crm.objects.contacts.read`;

  res.redirect(authUrl);
});

router.get('/callback', authController.hubspotConnect);

router.get('/connect/sales-force',(req, res) => {
  const query_params  = {
    client_id: process.env.SALES_FORCE_CONSUMER_KEY ,
    redirect_uri: process.env.SALES_FORCE_REDIRECT_URI,
    response_type: 'code',
    scope: 'full',
    code_challenge: currCodeChallenge,
}
const authorization_url = oauth_base_url + "/authorize?" + new URLSearchParams(query_params).toString();
console.log("Authorization Url: ", authorization_url)
res.redirect(authorization_url)
});


router.get('/callback/sales-force',async (req, res) => {
  const {code} = req.query
  if(!code){
      res.status(400).json({
          success: false,
          message: "Missing required query parameter: 'code'.",
      });
      return;
  }

  const query_params = {
      ...query_params_with_credentials,
      code: code,
      code_verifier: currCodeVerifier,
      grant_type: 'authorization_code'
  }

  const token_url = oauth_base_url + '/token?' + new URLSearchParams(query_params).toString();

  try {  
        
      const response = await axios.post(token_url)
      
      console.log("Response Data: ", response.data)

      res.status(200).json({
          success: true,
          data: response?.data
      })
  } catch (error) {
      console.log(error)
      res.status(400).json({
          success: false,
          error,
      });
      return;
  }

})




module.exports = router