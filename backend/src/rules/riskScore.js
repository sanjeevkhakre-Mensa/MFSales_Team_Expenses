// Composite 0-100 risk score from validation/exception signals already computed for a claim.
// Weights are deliberately simple and centralized here so they can be tuned in one place
// (spec section 57 lists the inputs but not exact weights — this is the working default
// until Admin configures otherwise via System Settings).
function computeRiskScore({ redCount, orangeCount, yellowCount, duplicateFlag, overrideCount, distanceCriticalFlag }) {
  let score = 0;
  score += redCount * 25;
  score += orangeCount * 10;
  score += yellowCount * 3;
  score += duplicateFlag ? 30 : 0;
  score += overrideCount * 8;
  score += distanceCriticalFlag ? 15 : 0;

  score = Math.min(100, score);

  let band;
  if (score <= 20) band = 'LOW';
  else if (score <= 50) band = 'MEDIUM';
  else if (score <= 80) band = 'HIGH';
  else band = 'CRITICAL';

  return { score, band };
}

module.exports = { computeRiskScore };
