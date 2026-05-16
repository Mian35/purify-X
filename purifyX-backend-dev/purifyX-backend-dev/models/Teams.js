const mongoose = require('mongoose');

const teamSchema = new mongoose.Schema({
 name: {
  type: String,
  required: [true, 'please provide your team name']
 },
  adminId: {
          type: mongoose.Schema.Types.ObjectId,
               ref: 'Users', // Reference to the User model
              
     },
     managerId: {
            type: mongoose.Schema.Types.ObjectId,
               ref: 'Users',
              default: null
     },
    members: [
  {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Users'   // <-- change to 'User' if your actual model is singular
  }
]

}, {timestamps: true})


module.exports = mongoose.model('Teams', teamSchema)