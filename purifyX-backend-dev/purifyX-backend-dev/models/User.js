const mongoose = require('mongoose');
const validator = require('validator')
const jwt = require('jsonwebtoken');
const bcrypt = require("bcryptjs")
const crypto = require("crypto");

const userSchema = new mongoose.Schema({
 name: {
  type: String,
  required: [true, 'please provide your name']
 },
  email: {
    type: String,
    required: [true, 'please provide your email'],
    validate: [validator.isEmail, 'Please provide a valid email']
  },

  password: {
    type: String,
    select: false
  },
  passwordResetToken: String,         
  passwordResetExpires: Date, 
  credits: {
    type: Number,
    default: 150
  },
  assignedCredits: {
     type: Number,
    default: null
  },
  role: {
    type: String,
    enum: ['member', 'manager', 'admin'],
    default: 'admin'
  },
   planMode: {
    type: String,
    enum: ['monthly', 'yearly'],
    default: 'monthly'
  },
  planPrice: {
     type: Number,
    default: 0
  },
  planCredits: {
    type: Number,
    default: 0
  },
  stripePlanDueDate: {
     type: Date
  },
  stripeWebhookProcessed: {
  type: Boolean,
  default: false
},
  googleId:{
    type: String,
    default: null
  },
  profileImage: {
    type: String,
    default: null
  },
  verificationCode: {
    type: Number,
    default: null
  },
  verificationCodeExpiresAt: {
    type: Date,
  },
isVerified: {
  type : Boolean,
  default: false
},
ismember: {
  type : Boolean,
  default: false
},
planName:{
  type: String,
  default:'starter'
},
stripeCustomerId: {
    type: String,
    default: null,
   
  },
   managerId: {
         type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
              default: null
    },
 adminId: {
         type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
             
    },
  


    isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date },
  scheduledForPermanentDeletion: { type: Boolean, default: false },

  lastLoggedIn:{
    type: Date
}
},
   

  { timestamps: true }

)

userSchema.pre('save', async function (next) {
  // Only run this function if password was actually modified
  if (!this.isModified('password')) return next();

  // Hash the password with cost of 12
  this.password = await bcrypt.hash(this.password, 12);

  // Delete passwordConfirm field
  this.passwordConfirm = undefined;
  next();
});

userSchema.pre('save', function (next) {
  if (!this.isModified('password') || this.isNew) return next();

  this.passwordChangedAt = Date.now() - 1000;
  next();
});

userSchema.pre(/^find/, function (next) {
  // this points to the current query
  this.find({ active: { $ne: false } });
  next();
});

userSchema.methods.correctPassword = async function (
  candidatePassword,
  userPassword
) {
  console.log(candidatePassword)
  return await bcrypt.compare(candidatePassword, userPassword);
};

userSchema.methods.changedPasswordAfter = function (JWTTimestamp) {
  if (this.passwordChangedAt) {
    const changedTimestamp = parseInt(
      this.passwordChangedAt.getTime() / 1000,
      10
    );

    return JWTTimestamp < changedTimestamp;
  }

  // False means NOT changed
  return false;
};

userSchema.methods.createPasswordResetToken = function () {
  const resetToken = crypto.randomBytes(32).toString('hex');

  this.passwordResetToken = crypto
    .createHash('sha256')
    .update(resetToken)
    .digest('hex');

  // console.log({ resetToken }, this.passwordResetToken);

  this.passwordResetExpires = Date.now() + 30 * 60 * 1000; // 30 minutes


  return resetToken;
};
module.exports = mongoose.model('Users', userSchema)