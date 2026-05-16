const mongoose = require('mongoose');

const paymentMethodSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Users',
    required: [true, 'User ID is required'],
    index: true
  },
  paymentMethodId: {
    type: String,
    required: [true, 'Payment method ID is required'],
    unique: true,
    match: [/^pm_/, 'Payment method ID must start with pm_']
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  brand: {
    type: String,
    required: [true, 'Card brand is required'],
    enum: ['visa', 'mastercard', 'amex', 'discover', 'diners', 'jcb', 'unionpay', 'unknown'],
    lowercase: true
  },
  expMonth: {
    type: Number,
    required: [true, 'Expiration month is required'],
    min: [1, 'Month must be between 1 and 12'],
    max: [12, 'Month must be between 1 and 12']
  },
  expYear: {
    type: Number,
    required: [true, 'Expiration year is required'],
    min: [new Date().getFullYear(), 'Card cannot be expired']
  },
  last4: {
    type: String,
    required: [true, 'Last 4 digits are required'],
    match: [/^\d{4}$/, 'Last 4 must be exactly 4 digits']
  }
}, {
  timestamps: true
});

paymentMethodSchema.index({ userId: 1, isDefault: -1 });
paymentMethodSchema.index({ userId: 1, createdAt: -1 });

paymentMethodSchema.pre('save', async function(next) {
  if (this.isDefault && this.isNew) {
    await this.constructor.updateMany(
      { userId: this.userId, _id: { $ne: this._id } },
      { isDefault: false }
    );
  }
  next();
});

paymentMethodSchema.methods.isExpired = function() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  
  return this.expYear < currentYear || 
    (this.expYear === currentYear && this.expMonth < currentMonth);
};

paymentMethodSchema.statics.getDefault = async function(userId) {
  return await this.findOne({ userId, isDefault: true });
};

paymentMethodSchema.statics.setAsDefault = async function(paymentMethodId, userId) {
  await this.updateMany(
    { userId, _id: { $ne: paymentMethodId } },
    { isDefault: false }
  );
  
  return await this.findByIdAndUpdate(
    paymentMethodId,
    { isDefault: true },
    { new: true }
  );
};

paymentMethodSchema.virtual('expiryDate').get(function() {
  return `${String(this.expMonth).padStart(2, '0')}/${this.expYear}`;
});

paymentMethodSchema.set('toJSON', {
  virtuals: true,
  transform: function(doc, ret) {
    delete ret.__v;
    return ret;
  }
});

module.exports = mongoose.model('PaymentMethod', paymentMethodSchema);