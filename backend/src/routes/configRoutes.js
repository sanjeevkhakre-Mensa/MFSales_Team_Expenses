const express = require('express');
const { authenticate } = require('../middleware/auth');

const router = express.Router();
router.use(authenticate);

// Google Maps JS API keys are meant to run in the browser (restricted server-side by
// HTTP referrer / API restrictions in Google Cloud Console, not by hiding the key) — this
// just tells the frontend whether Places search is available at all. No key configured
// means the feature quietly stays off and the plain city dropdown keeps working, same
// pattern as the distance/email/WhatsApp providers elsewhere in this app.
router.get('/', (req, res) => {
  res.json({
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || null,
  });
});

module.exports = router;
