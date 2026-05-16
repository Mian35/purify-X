const mongoose = require("mongoose");
const validator = require('validator')

const memberSchema = new mongoose.Schema({
    name: {
      type: String,
         required: [true, 'please provide your username']
    },
    email: {
        type: String,
         required: [true, 'please provide your email'],
            validate: [validator.isEmail, 'Please provide a valid email']
    },
    role: {
        type: String,
        enum: ['member', 'manager', 'admin'],
       default: 'member'
    },
     profileImage: {
    type: String,
    default: null
  },
    adminId: {
         type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
              required: true,
    },
     managerId: {
         type: mongoose.Schema.Types.ObjectId,
              ref: 'Users', // Reference to the User model
              default: null
    },
     teamIds: [
       {
         type: mongoose.Schema.Types.ObjectId,
         ref: 'Teams',   // <-- change to 'User' if your actual model is singular
          default: null
       }
     ],
    isInvited: {
        type: Boolean,
        default: false  
    },
    accepted: {
        type: String,
    enum: ['pending', 'accepted', 'rejected'],
    default: 'pending'
    },
   changed: {
        type: Boolean,
        default: false  
    },
    roleChangedAt: {
  type: Date,
  default: null
}

}, 


{timestamps: true}
);

const Member = mongoose.model('Members', memberSchema);
module.exports = Member
