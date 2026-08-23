// Sales users may only punch expenses directly for the current month and the 2 months
// before it — anything older has to go through the Excel template + Admin bulk-upload path
// instead (see importRoutes.js's /expense-claims/template + /expense-claims/commit).
// ADMIN is exempt everywhere this is checked, since Admin is exactly who processes the
// backdated cases via bulk import.
const MAX_BACKDATE_MONTHS = 2;

function monthsBefore(cycle, referenceDate = new Date()) {
  return (referenceDate.getFullYear() - cycle.year) * 12 + (referenceDate.getMonth() + 1 - cycle.month);
}

// A cycle in the future (monthsBefore < 0) is also out of the direct-entry window — there's
// nothing to backdate-template for, it just isn't open yet.
function isCycleWithinDirectEntryWindow(cycle, referenceDate = new Date()) {
  const diff = monthsBefore(cycle, referenceDate);
  return diff >= 0 && diff <= MAX_BACKDATE_MONTHS;
}

module.exports = { MAX_BACKDATE_MONTHS, monthsBefore, isCycleWithinDirectEntryWindow };
