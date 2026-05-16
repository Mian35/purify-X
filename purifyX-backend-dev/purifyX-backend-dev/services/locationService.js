const { default: axios } = require("axios");

const getLocation = async (req, res) => {
    const { input } = req.query;

  if (!input) {
    return res.status(400).json({ error: 'Missing input parameter' });
  }

  try {
    const response = await axios.get('https://maps.googleapis.com/maps/api/place/autocomplete/json', {
      params: {
        input,
        types: '(cities)',
        key: process.env.GOOGLE_PLACES_API_KEY, // Store your API key in .env
      },
    });
    res.json(response.data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

module.exports = getLocation