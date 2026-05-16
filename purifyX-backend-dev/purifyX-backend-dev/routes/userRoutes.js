const express = require('express');
const multer = require("multer")
const router = express.Router()
const userController = require('../controllers/userController');
const auth = require('../middleware/auth')

const storage = multer.memoryStorage();

// Image filter with debugging
const isImage = (req, file, callback) => {
  console.log("File mimetype:", file.mimetype); // Log the mimetype for debugging
  if (file.mimetype && file.mimetype.startsWith("image")) {
    callback(null, true); // Accept the file
  } else {
    callback(new Error("Only image files are allowed"), false); // Reject the file
  }
};

const upload = multer({
  storage: storage,
  fileFilter: isImage,
});

router.post('/create', auth, userController.create)

router.get('/all', auth, userController.getUsers);
router.get('/credits', auth, userController.getTotalCreditsCount)

router.patch('/update/:id', auth, userController.updateUser)
router.patch('/update-password', auth, userController.updateUserPassword)
router.patch('/update-email', auth, userController.updateUserEmail)
router.patch('/recover/:id', auth, userController.recoverAccount)
router.patch('/update-user/:id', auth,upload.single("image"), userController.updateProfile)
router.delete('/delete-user/:id', auth, userController.deleteProfile)
router.delete('/delete/:id', auth, userController.deleteUser)

module.exports = router