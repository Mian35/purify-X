
const catchAsync = require('../utils/catchAsync');
const jwt = require('jsonwebtoken');
const AppError = require('../utils/appError');
const User = require('../models/User.js');
const Member = require('../models/Member.js')
const transporter = require('../utils/mailer.js');
const crypto = require('crypto');
const bcrypt = require("bcryptjs");
const appError = require('../utils/appError');
const { OAuth2Client } = require("google-auth-library");
const { ObjectId } = require('mongoose').Types;
const axios = require("axios")
const dotenv = require("dotenv");
const jsforce = require('jsforce');
const Company = require('../models/Cpmpany.js');
const ViewLeads = require('../models/ViewLeads.js');
const List = require('../models/List.js');
const TotalCredits = require('../models/TotalCredits.js');
const logException = require('../utils/logException.js');
const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
dotenv.config()

const client = new OAuth2Client(
  process.env.CLIENT_ID,
  process.env.CLIENT_SECRET
);
const oauth2 = {
  clientId: process.env.SALES_FORCE_CONSUMER_KEY, // From Connected App
  clientSecret: process.env.SALES_FORCE_CONSUMER_SECRET, // From Connected App
  redirectUri: process.env.SALES_FORCE_REDIRECT_URI // Must match Connected App
};

const conn = new jsforce.Connection({ oauth2 });

// Step 1: Redirect user to Salesforce login
const authUrl = conn.oauth2.getAuthorizationUrl({ scope: 'api web refresh_token' });
console.log('Authorize here:', authUrl);
const signToken = (id, role, plan, credits) => {
  return jwt.sign({ id, role, plan, credits }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN
  });
};
const createSendToken = (user, statusCode, req, res, additionalData = {}, rememberMe = false) => {
  
  // Cookie options
const expiresIn = rememberMe ? process.env.REMEMBER_ME_JWT_EXPIRES_IN : process.env.JWT_EXPIRES_IN;
  const cookieMaxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000
;
  const token = jwt.sign(
    {
      id: user._id,
      role: user.role,
      planName: user.planName,
      credits: user.credits
    },
    process.env.JWT_SECRET,
    { expiresIn }
  );

  // Set token as an HTTP-only cookie
  res.cookie("accessToken", token, {
    httpOnly: true,
    secure: true,
    maxAge: cookieMaxAge,
    sameSite: "Lax", // Try "Lax" first, as discussed
    domain: '.purifyx.ai',
    path: "/",
  });
  // Remove password from output
  user.password = undefined;

  res.status(statusCode).json({
    status: 'success',
    token, // (Optional: You can remove this if you want to rely only on cookies)
    data: {
      user,
      ...additionalData
    }
  });
};
const createSendTokenRegister = (user, statusCode, req, res, additionalData = {}) => {
  const token = signToken(user._id, user.role, user.planName, user.credits);

  // Set token as an HTTP-only cookie
  res.cookie("accessToken", token, {
    httpOnly: true,
    secure: true,
    maxAge: 24 * 60 * 60 * 1000,
    sameSite: "Lax",
    domain: '.purifyx.ai',
    path: "/",
  });

  // Convert user to plain object and sanitize
  const userObj = user.toObject ? user.toObject() : { ...user };
  delete userObj.password;
  delete userObj.verificationCode;
  delete userObj.verificationCodeExpiresAt // ❌ REMOVE this
  delete userObj.token;            // ❌ REMOVE if exists in user model

  res.status(statusCode).json({
    status: 'success',
    // ❌ token removed from response body
    data: {
      user: userObj,
      ...additionalData // ✅ includes verificationToken if you passed it
    }
  });
};


const sendVerificationEmail = (email, code) => {
  const mailOptions = {
    from: 'no-reply@purifyx.ai', // Replace with your email
    to: email,
    subject: 'Verify Your Account',
    html: `<!DOCTYPE html>
<html>
  <head>
    <title>Email Verification</title>
  </head>
  <body
    style="
      font-family: Arial, sans-serif;
      background-color: #f9fafb;
      padding: 20px 0px;
      margin: 0;
    "
  >
    <!-- Email Container -->
    <div
      style="
        max-width: 600px;
        margin: 20px auto;
        background: white;
        padding: 40px 20px;
        border-radius: 8px;
        box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
        text-align: center;
      "
    >
      <!-- Logo -->
      <div
        style="
        display: flex;
        align-items: center;
        justify-content: center;
        padding-bottom: 30px;
        " 
      >
      <img 
        src="https://app.purifyx.ai/Logo.svg" 
        alt="PurifyX Logo" 
        width="131" 
        height="37" 
        style="display: block;"
      />
</div>

      <!-- Main Content -->
      <h2
        style="
          color: #333;
          font-size: 32px;
          font-weight: 500;
          margin: 0 0 20px 0;
          font-family: Arial, sans-serif;
        "
      >
        You're almost there!
      </h2>

      <p
        style="
          font-size: 16px;
          color: #666;
          font-weight: 400;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
        "
      >
        Here is your verification code
      </p>

      <!-- Verification Code -->
      <div
        style="
          background-color: #f5f5f5;
          padding: 20px;
          border-radius: 8px;
          margin: 30px 0;
          display: inline-block;
        "
      >
        <span
          style="
            font-size: 18px;
            font-weight: 600;
            color: #333;
            letter-spacing: 8px;
            font-family: 'Courier New', monospace;
          "
        >
          ${code}
        </span>
      </div>

      <!-- Terms Notice -->
      <p
        style="
          font-size: 12px;
          color: #999;
          line-height: 1.6;
          margin: 30px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >
        Please note that by completing your sign-up you are agreeing to our
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Terms of Service
        </a>
        and
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Privacy Policy
        </a>
      </p>
      <p 
      style="
          font-size: 12px;
          color: #666;
          line-height: 1.6;
          margin: 10px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >@ 2025 PurifyX</p>
    </div>
  </body>
</html>
`
  };
  return transporter.sendMail(mailOptions);
};

function sendResetEmail(email, token) {
  const resetLink = `${process.env.CLIENT_URL}/reset-password?token=${token}`;

  return transporter.sendMail({
    from: "no-reply Blogist",
    to: email,
    subject: "Password Reset Request",
    html: `<!DOCTYPE html>
<html>
  <head>
    <title>Password Reset Request</title>
  </head>
  <body
    style="
      font-family: Arial, sans-serif;
      background-color: #f9fafb;
      padding: 20px 0px;
      margin: 0;
    "
  >
    <!-- Email Container -->
    <div
      style="
        max-width: 600px;
        margin: 20px auto;
        background: white;
        padding: 40px 20px;
        border-radius: 8px;
        box-shadow: 0 0 10px rgba(0, 0, 0, 0.1);
        text-align: center;
      "
    >
      <!-- Logo -->
<div
        style="
        display: flex;
        align-items: center;
        justify-content: center;
        padding-bottom: 30px;
        " 
      >
      <img 
        src="https://app.purifyx.ai/Logo.svg" 
        alt="PurifyX Logo" 
        width="131" 
        height="37" 
        style="display: block;"
      />
</div>

      <!-- Main Content -->
      <h2
        style="
          color: #333;
          font-size: 32px;
          font-weight: 500;
          margin: 0 0 30px 0;
          font-family: Arial, sans-serif;
        "
      >
        Reset Your Password
      </h2>

      <p
        style="
          font-size: 16px;
          color: #666;
          margin: 0 0 30px 0;
          font-weight: 400;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        We received a request to reset your password for your PurifyX account.<br>
        Click the button below to create a new password.
      </p>

      <!-- Action Button -->
      <div style="margin: 30px 0 10px 0;">
        <a
          href="${resetLink}"
          style="
            display: inline-block;
            background-color: #3A27C9;
            color: white;
            padding: 12px 40px;
            text-decoration: none;
            font-size: 14px;
            border-radius: 6px;
            font-weight: 500;
            margin-bottom: 15px;
            font-family: Arial, sans-serif;
            width: 100%;
            max-width: 300px;
          "
        >
          Reset Password
        </a>
      </div>

      <p
        style="
          font-size: 14px;
          color: #666;
          margin: 20px 0 0 0;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        If you didn't request this password reset, you can safely ignore this email.<br>
        Your password will remain unchanged.
      </p>

      <p
        style="
          font-size: 12px;
          color: #999;
          margin: 20px 0 0 0;
          font-family: Arial, sans-serif;
          line-height: 1.6;
        "
      >
        This link will expire in 24 hours for security reasons.
      </p>

      <!-- Terms Notice -->
      <p
        style="
          font-size: 12px;
          color: #999;
          line-height: 1.6;
          margin: 40px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >
        Please note that by completing your sign-up you are agreeing to our
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Terms of Service
        </a>
        and
        <a
          href="#"
          style="color: #333; text-decoration: underline;"
        >
          Privacy Policy
        </a>
      </p>
      <p 
      style="
          font-size: 12px;
          color: #666;
          line-height: 1.6;
          margin: 10px 0 0 0;
          font-family: Arial, sans-serif;
        "
      >© 2025 PurifyX</p>
    </div>
  </body>
</html>
`,
  });
};
async function hashPassword(password) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
}



const register = catchAsync(async (req, res, next) => {

  const { name, email, password, role } = req.body

  if (!email || !password) {
    return AppError(res, 400, false, 'Please provide email and password!');
  }
  const userExist = await User.findOne({ email: email });

  if (userExist) {
    return AppError(res, 400, false, 'User already exist');
  };
  
  if (req.query.token) {
    const receivedToken = req.query.token;
   
    const decoded = jwt.verify(receivedToken, process.env.JWT_SECRET);
    const verificationCode = crypto.randomInt(100000, 999999);
    
    
    let stripeCustomerId = null;
    try {
      const stripeCustomer = await stripe.customers.create({
        email: decoded.email,
        name: name,
        metadata: {
          userId: 'pending',
          role: decoded.role,
          adminId: decoded.admin.toString()
        }
      });
      stripeCustomerId = stripeCustomer.id;
    } catch (stripeError) {
      console.error('Stripe customer creation error:', stripeError);
    }

    const newUser = await User.create({
      name: name,
      email: decoded.email,
      password: password,
      adminId: decoded.admin,
      role: decoded.role,
      credits: decoded.credits,
      planName: decoded.plan,
      verificationCode: verificationCode,
      verificationCodeExpiresAt:  Date.now() + 24 * 60 * 60 * 1000,
      stripeCustomerId: stripeCustomerId
    })
    
    if (stripeCustomerId) {
      try {
        await stripe.customers.update(stripeCustomerId, {
          metadata: {
            userId: newUser._id.toString()
          }
        });
      } catch (updateError) {
        console.error('Error updating Stripe customer metadata:', updateError);
      }
    }
    
    const member = await Member.findOne({ _id:decoded.member});
    member.name = name
    member.accepted = 'accepted';
    await member.save()
    await User.updateOne({ _id: newUser._id }, { $set: { ismember: false } });

    const adminViewLeads = await ViewLeads.findOne({ _id: decoded.admin }).lean();

    await ViewLeads.create({
      _id: newUser._id,
      adminId: decoded.admin,
      peopleLeads: adminViewLeads?.peopleLeads ? [...adminViewLeads.peopleLeads] : [],
      companyLeads: adminViewLeads?.companyLeads ? [...adminViewLeads.companyLeads] : [],
    });

   
    const token = jwt.sign({ email: email }, process.env.JWT_SECRET, {
    });
    console.log(token)
    const emailSent = await sendVerificationEmail(email, verificationCode);
    if (!emailSent) {
      return res.status(400).json({ message: "error sending email!" })
    }
    createSendTokenRegister(newUser, 201, req, res, { verificationToken: token })
  } else {
    const verificationCode = crypto.randomInt(100000, 999999);
    const token = jwt.sign({ email: email }, process.env.JWT_SECRET, {
    });
    console.log(token)
    const emailSent = await sendVerificationEmail(email, verificationCode);
    if (!emailSent) {
      return res.status(400).json({ message: "error sending email!" })
    }

    console.log("hello from the api")
    
    let stripeCustomerId = null;
    try {
      const stripeCustomer = await stripe.customers.create({
        email: email,
        name: name,
        metadata: {
          userId: 'pending',
          role: role || 'admin'
        }
      });
      stripeCustomerId = stripeCustomer.id;
    } catch (stripeError) {
      console.error('Stripe customer creation error:', stripeError);
    }

    const newUser = await User.create({
      name: name,
      email: email,
      password: password,
      role: role,
      verificationCode: verificationCode,
      verificationCodeExpiresAt:  Date.now() + 24 * 60 * 60 * 1000,
      stripeCustomerId: stripeCustomerId
    });
    
    if (stripeCustomerId) {
      try {
        await stripe.customers.update(stripeCustomerId, {
          metadata: {
            userId: newUser._id.toString()
          }
        });
      } catch (updateError) {
        console.error('Error updating Stripe customer metadata:', updateError);
      }
    }
    
    createSendTokenRegister(newUser, 201, req, res, { verificationToken: token })
  }

});




const addressInvitedUser = async (req, res) => {
  try {
    const receivedToken = req.query.token;
    if (!receivedToken) {
      return res.status(400).json({ success: false, message: "Token missing" });
    }

    const decoded = jwt.verify(receivedToken, process.env.JWT_SECRET);
    const {
      email,
      role,
      credits,
      plan,
      admin: adminIdFromToken,
      manager: managerIdFromToken, // may be undefined/null for admin->member or admin->manager
      oldId,
    } = decoded || {};
    console.log(decoded,'/////////')

    if (!email || !adminIdFromToken || !role) {
      return res.status(400).json({ success: false, message: "Invalid token payload" });
    }

    // 1) Find the latest pending invite for this email + adminId + managerId|null
    const inviteQuery = {
      email,
      adminId: adminIdFromToken,
      managerId: managerIdFromToken ?? null,
      accepted: { $in: [null, "pending"] },
    };
    const invite = await Member.findOne(inviteQuery).sort({ createdAt: -1 });

    if (!invite) {
      return res.status(404).json({ success: false, message: "Invitation not found!" });
    }
    if (invite.accepted === "rejected") {
      return res.status(400).json({ success: false, message: "Invitation already rejected!" });
    }
    if (invite.accepted === "accepted") {
      return res.status(400).json({
        success: false,
        message: "Invitation already accepted. Cannot accept the same invitation again!",
      });
    }

    // 2) If there was an existing account to replace, delete it silently
    if (oldId) {
      await User.findOneAndDelete({ _id: oldId, email }).catch(() => {});
    }

    // 3) Create the new user (attach adminId; attach managerId only if provided)
    const newUserPayload = {
      name: "no name",
      email,
      role,
      credits,
      adminId: adminIdFromToken,
      planName: plan,
      ...(role === "member" && managerIdFromToken ? { managerId: managerIdFromToken } : {}),
    };

    const newUser = await User.create(newUserPayload);

    // 4) Seed ViewLeads for the new user
    // Manager gets admin's leads; member gets manager's leads (if present) else admin's leads.
    let sourceOwnerId;
    if (role === "manager") {
      sourceOwnerId = adminIdFromToken;
    } else if (role === "member") {
      sourceOwnerId = managerIdFromToken || adminIdFromToken;
    } else {
      sourceOwnerId = adminIdFromToken;
    }

    //const sourceView = await ViewLeads.findOne({ _id: sourceOwnerId }).lean();

    // const newViewLeadsDoc = {
    //   _id: newUser._id,
    //   adminId: adminIdFromToken,
    //   peopleLeads: sourceView?.peopleLeads ? [...sourceView.peopleLeads] : [],
    //   companyLeads: sourceView?.companyLeads ? [...sourceView.companyLeads] : [],
    //   ...(role === "member" && managerIdFromToken ? { managerId: managerIdFromToken } : {}),
    // };

    // // Create (or upsert if you want idempotency)
    // await ViewLeads.create(newViewLeadsDoc);
    // Alternative:
    // await ViewLeads.updateOne({ _id: newUser._id }, { $set: newViewLeadsDoc }, { upsert: true });

    // 5) Mark invite accepted
    await Member.findByIdAndUpdate(invite._id, { accepted: "accepted" }, { new: true });

    return res.status(200).json({
      success: true,
      message: "user created!",
      userId: newUser._id,
      memberId: invite._id,
      ...(managerIdFromToken ? { managerId: managerIdFromToken } : {}),
    });
  } catch (error) {
    console.error("Error in addressInvitedUser:", error);
    return res.status(500).json({ success: false, message: "Server error", error: error.message });
  }
};







const verifyUser = catchAsync(async (req, res, next) => {
  const { token } = req.params; // Extract the token from the query params
  const { code } = req.body; // User submits the verification code

  if (!token || !code) {
    return AppError(res, 400, false, 'Token and code are required!');
  }

  let decoded;
  try {
    // Decode the token
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch (err) {
    return AppError(res, 400, false, 'Invalid or expired token!');
  }
console.log(decoded)
 const user = await User.findOne({ email: decoded.email });
  if (!user) {
    return AppError(res, 404, false, 'User not found!');
  }
  // Validate the code from the token
  if (user.verificationCode !== parseInt(code, 10)) {
    return AppError(res, 400, false, 'Invalid verification code!');
  }

  // Find the user by email and mark them as verified
 



  if (user.isVerified) {
    return AppError(res, 400, false, 'User is already verified!');
  }
  const now = Date.now();

  if (user.verificationCodeExpiresAt < now) {
     return AppError(res, 400, false, 'This code has been expired!');
  }
  user.isVerified = true;
  user.verificationCode = undefined
  user.verificationCodeExpiresAt = undefined

  await user.save();
 const existing = await TotalCredits.findOne({ _id: user._id });
if (!existing) {
  await TotalCredits.create({
    _id: user._id,
    adminId: user.adminId || null,
    role: user.role,
    name: user.name || "Unnamed User",   // Add this if 'name' is required in schema
    totalCredits: user.credits,
    usedCredits: 0,
    totalLeaadsExported: 0,
    totalLeadsEnriched: 0,
    totalLeadsRevealed: 0,
    emailCredits: 0,
    phoneCredits: 0
  });
}
createSendToken(user, 200, req, res);
 
})

const setInvitedUserPassword = async (req, res) => {
  try {
    const { id, memberId } = req.params;
    const { password, username } = req.body;

    if (!password || !username || !memberId) {
      return AppError(res, 400, false, "password or id or member one of them is missing");
    }

    const user = await User.findById(id);
    if (!user) {
      return AppError(res, 404, false, "User not found");
    }
    const verificationCode = crypto.randomInt(100000, 999999);
    user.verificationCode = verificationCode
   user.password = password
    user.name = username;
    await user.save(); // this triggers hooks, validations, etc.

    await Member.findByIdAndUpdate(
      { _id: memberId },
      { name: username },
      { new: true }
    );

    if (!user.isVerified) {
      
      sendVerificationEmail(user.email, verificationCode);

      const token = jwt.sign(
        { email: user.email, verificationCode },
        process.env.JWT_SECRET,
        { expiresIn: '15m' }
      );
      return AppError(res, 400, false, 'please verify yourself to continue', token);
    }

    
    return AppError(res, 200, true, "Password reset successfully", user);
  } catch (error) {
    console.error("Error resetting password:", error);
    return AppError(res, 500, false, "Internal server error");
  }
};







const login = catchAsync(async (req, res, next) => {
  try {
    const { email, password, rememberMe} = req.body;

  // 1) Check if email and password exist
  if (!email || !password) {
    return AppError(res, 400, false, 'Please provide email and password!');
  }

  // 2) Check if user exists
  const user = await User.findOne({ email }).select('+password');

  if (!user) {
    return AppError(res, 400, false, 'No user with this email exists!');
  }
  if(user.isDeleted){
    return AppError(res, 404, false, 'this user has been blocked, please contact support');
  }
if(user.googleId){
  return AppError(res, 400, false, 'this user is registered with google.Go to settings to delink account');
}
  // Debugging logs
  

  // 3) Verify password
  const isMatch = await bcrypt.compare(password, user.password);
  console.log('Password match result:', isMatch);

  if (!isMatch) {
    return AppError(res, 400, false, 'Invalid password!');
  }

 let token; // Declare the token first

if (user.isVerified === false) {
  const now = Date.now();

  if (user.verificationCodeExpiresAt < now) {
    const verificationCode = crypto.randomInt(100000, 999999);

    // Update user
    user.verificationCode = verificationCode;
    user.verificationCodeExpiresAt = now + 24 * 60 * 60 * 1000; // 24 hours
    await user.save();

    // Send new email
    sendVerificationEmail(user.email, verificationCode);

    // Generate token
    token = jwt.sign({ email: user.email }, process.env.JWT_SECRET, {
      expiresIn: '15m',
    });

    return AppError(res, 400, false, "Verification code has expired. A new code has been sent. Please verify to continue.", token);
  } else {
    // Generate token with existing code
    token = jwt.sign({ email: user.email }, process.env.JWT_SECRET, {
      expiresIn: '15m',
    });

    return AppError(res, 400, false, "Please check your email and verify your account to continue.", token);
  }
}

user.lastLoggedIn = new Date(); // or Date.now()
    await user.save({ validateBeforeSave: false });
  // 4) If everything ok, send token to client
  createSendToken(user, 200, req, res, {}, rememberMe);
  } catch (error) {
   return await logException({
      url: req.originalUrl,
      request: req.body,
      func: "login",   // hardcoded function name/message
      clientEmail: req.body.email || "",
      error: error,
    })
  }
});


// Express route: Logout (clear cookie)
const logout = (req, res) => {
  // 'token' is the cookie name; set path and domain if needed for your app
  res.clearCookie('accessToken', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production', // or true if always HTTPS
    sameSite: 'lax', // or 'strict' depending on your needs
    path: '/',
    domain: '.purifyx.ai'
  });
  res.status(200).json({ success: true, message: "Logged out successfully." });
};

// Example usage in your routes:

const forgetPassword = async (req, res) => {
  const { email } = req.body;
  if (!email) {
    return res.status(400).send({ message: "Email is required" });
  }

  try {
    // Step 1: Check if user exists
    const user = await User.findOne({ email }).select("+password");
    if (!user) {
      return res.status(404).send({ message: "User not found" });
    }
   if(user.googleId != undefined){
     return res.status(404).send({ message: "password login isn’t set up for this account. " });
   }
    // Step 2: Generate token using schema method
    const resetToken = user.createPasswordResetToken();

    // Step 3: Save token fields to DB (skip validations)
    await user.save({ validateBeforeSave: false });

    // Step 4: Send the reset email
    await sendResetEmail(email, resetToken);

    return res.status(200).send({
      message: "Password reset link has been sent to your email.",
    });
  } catch (error) {
    console.error("Forget Password Error:", error);
    return res.status(500).send({ message: "Internal server error" });
  }
};





const resetPassword = async (req, res) => {
  const { token, newPassword } = req.body;

  try {
    if (!token || !newPassword) {
      return res.status(400).send({ message: "Token and new password are required." });
    }

    // 1. Hash the token to match stored hash
    const hashedToken = crypto.createHash("sha256").update(token).digest("hex");

    // 2. Find user with valid token and unexpired window
    const user = await User.findOne({
      passwordResetToken: hashedToken,
      passwordResetExpires: { $gt: Date.now() },
    }).select("+password"); // get password for comparison

    if (!user) {
      return res.status(400).send({ message: "Token is invalid or has expired." });
    }
   console.log(user.password)
    // 3. Check if new password is same as old password
    const isSamePassword = await bcrypt.compare(newPassword, user.password);
    if (isSamePassword) {
      return res.status(400).send({
        message: "You cannot use your current password. Please choose a new one.",
      });
    }
    user.password = newPassword;
    // 5. Clear reset fields
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;

    await user.save();

    return res.status(200).send({ message: "Password reset successful." });
  } catch (error) {
    console.error("Reset Password Error:", error);
    return res.status(500).send({ message: "Internal server error." });
  }
};




const googleAuth = async (req, res) => {
  try {
    console.log("inside the google auth api");
    const tokenId = req.headers.authorization?.split(" ")[1];
    if (!tokenId) return res.status(400).send("No token provided");

    // Verify Google ID token
    const ticket = await client.verifyIdToken({
      idToken: tokenId,
      audience: process.env.CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload || payload.aud !== process.env.CLIENT_ID) {
      return res.status(401).send("Unauthorized");
    }

    const { email, name, picture, sub } = payload;
    if (!email) return res.status(400).send("Google account has no email");
    if (!payload.email_verified) return res.status(400).send("Google email not verified");

    // Find any existing user with same email
    // Include password to detect “email/password” accounts
    let user = await User.findOne({ email }).select("+password +googleId +isDeleted");

    // ❗ Block if this email already belongs to a password login (no googleId linked)
    if (user && user.password && !user.googleId) {
      return res.status(409).json({
        message:
          "This email is registered with email & password. Please sign in with your password, or link Google from your account settings.",
      });
    }
      if(user && user.isDeleted){
    return AppError(res, 404, false, 'this user has been blocked, please contact support');
  }
    // If user exists and already linked to Google, proceed (or ensure same sub)
    if (user && user.googleId) {
      if (user.googleId !== sub) {
        return res.status(409).json({
          message: "Google account mismatch for this email.",
        });
      }
    }

    // If user exists but had no googleId (and you WANT to auto-link instead of blocking),
    // you could link here. But per your requirement, we block above. So only create new user if none.
    if (!user) {
      user = await User.create({
        name,
        email,
        planName: "starter",
        role: "admin",
        credits: 150,
        profileImage: picture,
        googleId: sub,
        isVerified: true,
      });

      const existing = await TotalCredits.findOne({ _id: user._id });
      if (!existing) {
        await TotalCredits.create({
          _id: user._id,
          adminId: user.adminId || null,
          role: user.role,
          name: user.name || "Unnamed User",
          totalCredits: user.credits,
          usedCredits: 0,
          totalLeaadsExported: 0,
          totalLeadsEnriched: 0,
          totalLeadsRevealed: 0,
          emailCredits: 0,
          phoneCredits: 0,
        });
      }
    } else {
      // Ensure verified flag is set for existing Google user
      user.isVerified = true;
      await user.save();
    }

    // Issue JWT and cookie
    const authToken = signToken(user._id, user.role, user.planName, user.credits);
    res.setHeader("Access-Control-Allow-Origin", "https://app.purifyx.ai");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.cookie("accessToken", authToken, {
      httpOnly: true,
      secure: true,
      maxAge: 24 * 60 * 60 * 1000,
      sameSite: "Lax",
      domain: ".purifyx.ai",
      path: "/",
    });

    return res.status(200).json({ token: authToken, user });
  } catch (error) {
    console.error("Error during Google authentication:", error.message);
    return res.status(500).send("Internal server error");
  }
};


const getme = async (req, res, next) => {
  const user = await User.findOne(req.params.id = req.user)
  next();
  AppError(res, 200, true, 'Your Information', user);
  
};


const hubspotConnect = async (req, res) => {
  const code = req.query.code;

  try {
    const tokenRes = await axios.post('https://api.hubapi.com/oauth/v1/token', null, {
      params: {
        grant_type: 'authorization_code',
        client_id: process.env.HUBSPOT_CLIENT_ID,
        client_secret: process.env.HUBSPOT_CLIENT_SECRET,
        redirect_uri: process.env.HUBSPOT_REDIRECT_URI,
        code,
      },
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
    });

    const { access_token, refresh_token, expires_in } = tokenRes.data;

    // Save these tokens securely (e.g., DB)
    console.log('Access Token:', access_token);
    console.log('Refresh Token:', refresh_token);

    res.json({
      message: 'HubSpot connection successful',
      access_token,
      refresh_token,
      expires_in,
    });
  } catch (error) {
    console.error('Error exchanging code for token:', error.response?.data || error.message);
    res.status(500).json({ error: 'Failed to authenticate with HubSpot' });
  }
};

const resendVerificationCode = async (req, res) => {
  const { email } = req.body;
  const now = Date.now();

  if (!email) {
    return res.status(400).json({ message: "Please provide an email address" });
  }

  const verificationCode = crypto.randomInt(100000, 999999);

  // Send email first
  sendVerificationEmail(email, verificationCode);

  const findUserToUpdateCode = await User.findOneAndUpdate(
    { email: email },
    {
      verificationCode: verificationCode,
      verificationCodeExpiresAt: now + 24 * 60 * 60 * 1000 // store expiry
    },
    { new: true } // return updated document
  );

  return res.status(200).json({
    message: "Verification code sent!",
    findUserToUpdateCode
  });
};








module.exports = { register, verifyUser, forgetPassword, resetPassword, login, logout, googleAuth, getme, hubspotConnect, addressInvitedUser, setInvitedUserPassword, resendVerificationCode };