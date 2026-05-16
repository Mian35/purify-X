const nodemailer = require('nodemailer');

// Create a transporter object with SMTP configuration
const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: 'no-reply@purifyx.ai',      // Replace with your email
        pass: 'bayk hqfi npyi mihd'        // Replace with your email password
    }
});

module.exports = transporter;