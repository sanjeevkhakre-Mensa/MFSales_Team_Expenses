// The literal spec lists (section 28) for Tier A/B — anything else defaults to Tier C,
// the spec's own catch-all ("all remaining qualifying towns/locations"). Shared by the
// seed script and any code path that resolves a brand-new city on the fly (e.g. from a
// Google Places search) so both apply the identical, deterministic classification rule
// rather than each guessing independently.
const TIER_A = ['Delhi', 'Mumbai', 'Pune', 'Bangalore', 'Hyderabad', 'Chennai', 'Kolkata', 'Ahmedabad'];
const TIER_B = [
  'Srinagar', 'Jammu', 'Shimla', 'Dehradun', 'Chandigarh', 'Ludhiana', 'Amritsar', 'Jalandhar', 'Jaipur', 'Jodhpur',
  'Udaipur', 'Kota', 'Lucknow', 'Kanpur', 'Agra', 'Varanasi', 'Indore', 'Bhopal', 'Gwalior', 'Raipur', 'Surat',
  'Vadodara', 'Rajkot', 'PCMC', 'Mangalore', 'Mysore', 'Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Visakhapatnam',
  'Vijayawada', 'Warangal', 'Coimbatore', 'Madurai', 'Trichy', 'Salem',
];

const TIER_A_SET = new Set(TIER_A.map((c) => c.toLowerCase()));
const TIER_B_SET = new Set(TIER_B.map((c) => c.toLowerCase()));

// Given a plain city name (not yet normalized), returns the deterministic tier per the
// spec's fixed lists — never a guess, always TIER_3 for anything not explicitly named.
function classifyTier(cityName) {
  const key = cityName.trim().toLowerCase();
  if (TIER_A_SET.has(key)) return 'TIER_1';
  if (TIER_B_SET.has(key)) return 'TIER_2';
  return 'TIER_3';
}

module.exports = { TIER_A, TIER_B, classifyTier };
