const jwt = require('jsonwebtoken');
const catchAsync = require('./../utils/catchAsync');
const User = require('../models/User')
const { promisify } = require('util');
const AppError = require('../utils/appError');
const mongoose = require('mongoose');

const auth = catchAsync(async (req, res, next) => {
  // 1) Getting token and check of it's there
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer')
  ) {
    token = req.headers.authorization.split(' ')[1];
   // console.log(token)
   
  } else if (req.cookies) {
    const {accessToken} = req.cookies
    token = accessToken;
    
  }

  if (!token) {
    return  AppError(res,401, false,'Please loginn to continue');
  }

  // 2) Verification token
  const decoded =  await promisify(jwt.verify)(token, process.env.JWT_SECRET);

// Validate the ID before querying


  // 3) Check if user still exists
  const currentUser = await User.findById(decoded.id);

  if (!currentUser) {
    return  AppError(res,400, false,'No user with this token');
  }
  if(currentUser.isDeleted){
    return AppError(res, 404, false, 'this user has been blocked, please contact support');
  }

  // 4) Check if user changed password after the token was issued
  if (currentUser.changedPasswordAfter(decoded.iat)) {
    return next(
      new AppError('User recently changed password! Please log in again.', 401)
    );
  }
if(currentUser.isVerified == false){
  return next(
      new AppError('Please verify yourself to continue.', 401)
    );
}
  // GRANT ACCESS TO PROTECTED ROUTE
  req.user = currentUser;
  res.locals.user = currentUser;
  next();
});
  
module.exports = auth;