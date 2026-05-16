const mongoose = require( "mongoose");

const listSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users', // Reference to the User model
      required: true,
    },
    
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users', // Reference to the User model
     
    },
     managerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Users', // Reference to the User model
     
    },
    teamId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Teams',
      default: null // Reference to the User model
     
    },
    
    company_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'companies', // Reference to the List model
      }
    ],
    people_ids: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'People', // Reference to the List model
      }
    ],
    source: {
      type: String,
      default: null
    },
    fileUrl:  {
      type: String,
      default: null
    }
  },
  { timestamps: true }
);

const List = mongoose.model('lists', listSchema);

 module.exports =  List;
