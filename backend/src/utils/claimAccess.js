// SM and RSM are individually-assigned relationships (employee.smId/rsmId point at one
// specific person) — seeing a claim under those roles requires actually being that
// employee's assigned SM/RSM, mirroring the rule workflowService.assertAuthorizedReviewer
// already enforces for taking action on a claim. FINAL_APPROVER/CENTRAL_TEAM/HRBP_PAYROLL/
// MANAGEMENT are pool-based by design (spec: any holder can act at that stage, no 1:1
// assignment exists in the data model) — those, and ADMIN, intentionally see everything.
const POOL_ROLES = ['FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT'];

function isPoolReviewer(user) {
  return user.roles.includes('ADMIN') || user.roles.some((r) => POOL_ROLES.includes(r));
}

// Can this user see claim/document data belonging to `employee`? Read-only access check —
// separate from (and looser than) assertAuthorizedReviewer, which additionally requires a
// specific stage match before allowing an ACTION.
function canViewEmployeeData(user, employee) {
  if (user.employeeId && user.employeeId === employee.id) return true;
  if (isPoolReviewer(user)) return true;
  if (user.roles.includes('SM') && user.employeeId === employee.smId) return true;
  if (user.roles.includes('RSM') && user.employeeId === employee.rsmId) return true;
  if (user.roles.includes('NSM') && user.employeeId === employee.nsmId) return true;
  return false;
}

module.exports = { isPoolReviewer, canViewEmployeeData };
