const TotalCredits = require('../models/TotalCredits');

async function logOrUpdateUserCredits(userId, {
  usedCredits = 0,
  totalLeadsRevealed = 0,
  totalLeadsEnriched = 0,
  totalLeaadsExported = 0,
  phoneCredits = 0,
  emailCredits = 0
} = {}) {
  if (!userId) {
    return { success: false, error: "Missing userId." };
  }

  try {
    const existing = await TotalCredits.findOne({ _id: userId });

    if (!existing) {
      return { success: false, error: "User credit record not found." };
    }

    await TotalCredits.updateOne(
      { _id: userId },
      {
        $inc: {
          usedCredits,
          totalLeadsRevealed,
          totalLeadsEnriched,
          totalLeaadsExported,
          phoneCredits,
          emailCredits
        }
      }
    );

    return { success: true, message: "Credits updated." };
  } catch (err) {
    console.error("logOrUpdateUserCredits error:", err);
    return { success: false, error: "Server error during credit update." };
  }
}

module.exports = { logOrUpdateUserCredits };
