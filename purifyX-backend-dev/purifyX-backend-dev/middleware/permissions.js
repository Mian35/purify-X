const AppError = require('./../utils/appError');

const restrictTo = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return AppError(res, 403, false, 'anauthorized: Only admins or managers can update credits');
    }
    next();
  };
};
module.exports = { restrictTo }