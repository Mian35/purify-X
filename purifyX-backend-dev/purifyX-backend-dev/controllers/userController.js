const User = require('../models/User');
const Member = require('../models/Member.js');
const catchAsync = require('./../utils/catchAsync');
const AppError = require('./../utils/appError');
const mongoose = require("mongoose");
const transporter = require("../utils/mailer.js");
const cron = require('node-cron');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const bcrypt = require("bcryptjs")
const dotenv = require("dotenv");
const TotalCredits = require('../models/TotalCredits.js');
dotenv.config()

const sendPasswordUpdatedEmail = (email, user) => {
    const mailOptions = {
      from: 'no-reply@purifyx.ai', // Replace with your email
      to: email,
      subject: "Password changed",
      html: `
    <!DOCTYPE html>
      <html>
        <body style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.5;">
        <h1 style="font-weight: bold;">
        Attention!
        </h1>
          <p>
            <span style="font-weight: bold;">${user}</span> Your password has been changed.
          </p>
         
        </body>
      </html>
    `,
    };
    return transporter.sendMail(mailOptions);
  };


  const sendEmailUpdatedEmail = (email, user) => {
    const mailOptions = {
      from: 'no-reply@purifyx.ai', // Replace with your email
      to: email,
      subject: "Email changed",
      html: `
    <!DOCTYPE html>
      <html>
        <body style="font-family: Arial, sans-serif; font-size: 14px; line-height: 1.5;">
        <h1 style="font-weight: bold;">
        Attention!
        </h1>
          <p>
            <span style="font-weight: bold;">${user}</span> Your Email has been changed.
          </p>
         
        </body>
      </html>
    `,
    };
    return transporter.sendMail(mailOptions);
  };

// Remove password from output

const s3Client = new S3Client({
  endpoint: process.env.HETZNER_ENDPOINT, // e.g., 'https://purifyx.fsn1.your-objectstorage.com'
  region: 'us-east-1', // Hetzner ignores region, but AWS SDK needs it
  credentials: {
    accessKeyId: process.env.HETZNER_ACCESS_KEY,
    secretAccessKey: process.env.HETZNER_SECRET_KEY,
  },
  forcePathStyle: true, // Required for compatibility
});
const create = catchAsync(async (req, res, next) => {
  const { firstname, lastname, email, password, address } = req.body
  let image = req.file
  if (!firstname, !lastname, !email, password, !address) {
    return AppError(res, 400, false, 'Please provide all values');
  }
  const userAlreadyExists = await User.findOne({ email });
  if (userAlreadyExists) {
    return AppError(res, 400, false, 'User already exist');

  }
  if (image !== undefined) {
    image = req.file.filename
  }
  if (req.user.role !== 'admin') {
    return AppError(res, 400, false, 'Only admin can create user,Please go to register to register as a user');
  }
  const newUser = await User.create({
    firstname: firstname,
    lastname: lastname,
    email: email,
    password: password,
    address: address,
    ProfileImage: image
  });

  // const url = `${req.protocol}://${req.get('host')}/me`;
  // // console.log(url);
  // await new Email(newUser, url).sendWelcome();

  AppError(res, 200, true, 'User created successfully ', newUser);
});
const getUsers = async (req, res) => {
  const data = await User.find();
  if (req.user.role !== 'admin') {
    return AppError(res, 400, false, 'Only admin can get all users');
  }
  AppError(res, 200, true, 'Total Users', data);

};



const updateUser = async (req, res) => {
  const { firstname, lastname, email, address,role } = req.body;
  const image = req.file
  //const image = req.file.filename
  const { userId } = req.params

  if (!firstname, !lastname, !email, !address) {
    return AppError(res, 400, false, 'Please provide all values');
  }
  if (req.user.role !== 'admin') {
    return AppError(res, 400, false, 'Only admin can update users');
  }
  const valid = mongoose.Types.ObjectId.isValid(req.params.id);
  if(! valid)
  {
      return AppError(res, 400, false, 'Not a Valid ID!, Please provide a valid ID');
  }
  const userExist = await User.findById(req.params.id)
  if(! userExist){
    return AppError(res, 400, false, 'No User with this Id');
  }
  const user = await User.findByIdAndUpdate(req.params.id, {
    firstname: firstname,
    lastname: lastname,
    email: email,
    address: address,
    role:role,
    ProfileImage: image
  },
  { new:true} // to reload the data automatically after hitting the api once
  )



   AppError(res, 200, true, 'user updated successfully ', user);
}
const updateProfile = async (req, res) => {
  try {
    const { name } = req.body;
    const image = req.file;
    const userId = req.params.id;

    // Validate ID
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return AppError(res, 400, false, "Invalid ID format");
    }

    // Load user
    const user = await User.findById(userId);
    if (!user) {
      return AppError(res, 404, false, "User not found");
    }

    // If image is NOT included -> set profileImage to NULL
    // If image is included -> upload, set URL
    let profileImageUrl = null;

    if (image) {
      try {
        const ext = (image.originalname.split(".").pop() || "png").toLowerCase();
        const key = `profile-images/${userId}-${Date.now()}.${ext}`;

        await s3Client.send(new PutObjectCommand({
          Bucket: process.env.HETZNER_BUCKET,
          Key: key,
          Body: image.buffer,
          ContentType: image.mimetype,
          ACL: "public-read",
        }));

        profileImageUrl = `${process.env.HETZNER_ENDPOINT}/${process.env.HETZNER_BUCKET}/${key}`;
      } catch (uploadError) {
        console.error("S3 Upload Error:", uploadError);
        return AppError(res, 500, false, "Failed to upload image");
      }
    }

    // Build update doc (don’t set undefined)
    const updateDoc = {};
    if (typeof name === "string" && name.trim() !== "") {
      updateDoc.name = name.trim();
    }
    updateDoc.profileImage = profileImageUrl; // URL or null per requirement

    // Update user
    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: updateDoc },
      { new: true, runValidators: true }
    ).select("_id name email role profileImage");

    // Sync Member document (prefer matching by userId)
    await Member.findOneAndUpdate(
      { userId: user._id }, // or: { email: updatedUser.email, adminId: user.adminId }
      { $set: updateDoc },
      { new: true }
    );

    return AppError(res, 200, true, "Profile updated successfully", updatedUser);
  } catch (error) {
    console.error("Update Profile Error:", error);
    return AppError(res, 500, false, "Internal server error");
  }
};


const deleteProfile = async (req, res) => {


  if (req.user.id !== req.params.id) {
    return AppError(res, 400, false, 'You cannot delete other users');
  }
  var valid = mongoose.Types.ObjectId.isValid(req.params.id);
  if(! valid)
  {
      return AppError(res, 400, false, 'Not a Valid ID!, Please provide a valid ID');
  }
  let userExist = await User.findById(req.params.id)
  if(! userExist){
    return AppError(res, 400, false, 'No User with this Id');
  }
  let user = await User.findByIdAndDelete(req.params.id)



  AppError(res, 200, true, 'user profile deleted successfully ', null);

}

const deleteUser = async (req, res) => {
  try {
    const user = await User.findByIdAndDelete
    (req.params.id);

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({ 
      message: 'User removed!',
      deletedAt: user.deletedAt
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

const recoverAccount = async (req,res) => {
  try {
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!user.isDeleted) {
      return res.status(400).json({ message: 'Account is not deleted' });
    }

    // Check if within recovery window (2 days)
    const twoDaysInMs = 2 * 24 * 60 * 60 * 1000;
    const deletionTime = new Date(user.deletedAt).getTime();
    const currentTime = new Date().getTime();

    if (currentTime - deletionTime > twoDaysInMs) {
      return res.status(400).json({ message: 'Recovery window has expired' });
    }

    // Restore the user
    const restoredUser = await User.findByIdAndUpdate(
      req.params.id,
      {
        isDeleted: false,
        deletedAt: null,
        scheduledForPermanentDeletion: false
      },
      { new: true }
    );

    res.json({ 
      message: 'Account recovered successfully',
      user: restoredUser
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

cron.schedule('0 * * * *', async () => {
  try {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

    const result = await User.deleteMany({
      isDeleted: true,
      deletedAt: { $lte: twoDaysAgo }
    });

    console.log(`Deleted ${result.deletedCount} users marked for deletion over 2 days ago.`);
  } catch (error) {
    console.error('Error in cleanup cron job:', error);
  }
});

const updateUserPassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;

    // Validation checks (same as before)
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ 
        success: false,
        error: 'Both current and new passwords are required' 
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Password must be at least 8 characters long'
      });
    }

    // Find user (including password)
    const user = await User.findById(userId).select('+password');
    if (!user) {
      return res.status(404).json({ 
        success: false,
        error: 'User not found' 
      });
    }

    // Verify current password
    const isMatch = await bcrypt.compare(currentPassword, user.password);
   
    if (!isMatch) {
      return res.status(401).json({ 
        success: false,
        error: 'Current password is incorrect' 
      });
    }
    sendPasswordUpdatedEmail(user.email,user.name)
    // Hash the new password with 12 salt rounds (MATCHING THE SCHEMA)
     // 🚨 Changed from 10 to 12

    // Update password (will trigger pre-save hook again, but isModified check prevents double hashing)
    user.password = newPassword;
    await user.save();

    return res.status(200).json({ 
      success: true,
      message: 'Password updated successfully' 
    });

  } catch (error) {
    console.error('Password update error:', error);
    return res.status(500).json({ 
      success: false,
      error: 'Internal server error',
      message: error.message 
    });
  }
};

const updateUserEmail = async (req, res) => {
  const userId = req.user.id;
  const { newEmail, password } = req.body;

  try {
    // 1. Check if new email is already taken
    const existingUser = await User.findOne({ email: newEmail });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        error: 'Email already in use by another user',
      });
    }

    // 2. Fetch user with password
    const findUserToCheckPassword = await User.findById(userId).select('+password');
    if (!findUserToCheckPassword) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
      });
    }

    // 3. Compare password
    const isMatch = await bcrypt.compare(password, findUserToCheckPassword.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        error: 'Current password is incorrect',
      });
    }

    const oldEmail = findUserToCheckPassword.email;

    // 4. Update User email
    await User.findByIdAndUpdate(userId, { email: newEmail });

    // 5. Update Member email using old email
    await Member.findOneAndUpdate(
      { email: oldEmail },
      { email: newEmail }
    );
    sendPasswordUpdatedEmail(newEmail,findUserToCheckPassword.name)
    return res.status(200).json({
      success: true,
      message: 'Email updated successfully',
    });
  } catch (err) {
    console.error('Email update error:', err);
    return res.status(500).json({
      success: false,
      error: 'Internal server error',
    });
  }
};


const getTotalCreditsCount = async (req,res) => {
  const getCount = await TotalCredits.find({_id: req.user.id});
  res.send(getCount)
}
module.exports = { create, getUsers, updateUser, updateProfile, deleteProfile, deleteUser, updateUserPassword,updateUserEmail, recoverAccount, getTotalCreditsCount };