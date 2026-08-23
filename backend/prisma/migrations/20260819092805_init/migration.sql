-- CreateEnum
CREATE TYPE "RoleName" AS ENUM ('SALES_USER', 'SM', 'RSM', 'FINAL_APPROVER', 'CENTRAL_TEAM', 'HRBP_PAYROLL', 'MANAGEMENT', 'ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'LOCKED');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'RESIGNED', 'ON_LEAVE');

-- CreateEnum
CREATE TYPE "CityStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "CityTier" AS ENUM ('TIER_1', 'TIER_2', 'TIER_3', 'UNMAPPED');

-- CreateEnum
CREATE TYPE "TravelType" AS ENUM ('LOCAL', 'OUTSTATION', 'NONE');

-- CreateEnum
CREATE TYPE "DayType" AS ENUM ('WORK_DAY', 'WEEKLY_OFF', 'LEAVE', 'ADMIN_DAY', 'HOLIDAY');

-- CreateEnum
CREATE TYPE "VisitType" AS ENUM ('DAY_VISIT', 'OVERNIGHT', 'NA');

-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('TRAVEL_DESK', 'SELF_BOOKED', 'NA');

-- CreateEnum
CREATE TYPE "PolicyStatus" AS ENUM ('DRAFT', 'ACTIVE', 'SUPERSEDED', 'CONFIGURATION_REQUIRED');

-- CreateEnum
CREATE TYPE "CycleStatus" AS ENUM ('OPEN', 'SUBMISSION_CLOSED', 'SM_REVIEW', 'RSM_REVIEW', 'FINAL_APPROVAL', 'CENTRAL_VALIDATION', 'FINALIZED', 'DISBURSEMENT', 'CLOSED');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'SYSTEM_VALIDATION', 'SM_REVIEW', 'RSM_REVIEW', 'FINAL_APPROVAL', 'CENTRAL_VALIDATION', 'CORRECTION_REQUIRED', 'REJECTED', 'FINALIZED', 'READY_FOR_DISBURSEMENT', 'PAID', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkflowStage" AS ENUM ('SYSTEM', 'SM', 'RSM', 'FINAL_APPROVAL', 'CENTRAL', 'HRBP');

-- CreateEnum
CREATE TYPE "WorkflowActionType" AS ENUM ('APPROVE', 'DEDUCT', 'SEND_BACK', 'REJECT', 'FINALIZE', 'MARK_PAID', 'REOPEN');

-- CreateEnum
CREATE TYPE "ValidationSeverity" AS ENUM ('GREEN', 'YELLOW', 'ORANGE', 'RED');

-- CreateEnum
CREATE TYPE "ExceptionCategory" AS ENUM ('EMPLOYEE', 'POLICY', 'DISTANCE', 'DUPLICATE', 'DOCUMENT', 'TC', 'JOURNEY_PLAN', 'FINANCIAL', 'TRAVEL_DESK', 'MANUAL_OVERRIDE');

-- CreateEnum
CREATE TYPE "ExceptionSeverity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "ExceptionStatus" AS ENUM ('OPEN', 'REVIEWED', 'RESOLVED', 'OVERRIDDEN');

-- CreateEnum
CREATE TYPE "DistanceStatus" AS ENUM ('PASS', 'WARNING', 'DEDUCTION_REVIEW', 'CRITICAL', 'NOT_VERIFIED');

-- CreateEnum
CREATE TYPE "DocumentCategory" AS ENUM ('BILL', 'RECEIPT', 'TRAVEL_PROOF', 'OTHER');

-- CreateEnum
CREATE TYPE "NotificationType" AS ENUM ('CLAIM_SUBMITTED', 'CLAIM_ASSIGNED', 'CLAIM_RETURNED', 'DEDUCTION_MADE', 'CLAIM_APPROVED', 'CLAIM_REJECTED', 'CENTRAL_REVIEW', 'FINALIZED', 'MONTH_CLOSING', 'FILE_GENERATED', 'OVERDUE');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "employeeId" TEXT,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserRole" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "RoleName" NOT NULL,

    CONSTRAINT "UserRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "id" TEXT NOT NULL,
    "role" "RoleName" NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Designation" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "normalizedCode" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "Designation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Employee" (
    "id" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designationId" TEXT NOT NULL,
    "smId" TEXT,
    "rsmId" TEXT,
    "baseCityId" TEXT NOT NULL,
    "state" TEXT,
    "territory" TEXT,
    "joiningDate" TIMESTAMP(3),
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,

    CONSTRAINT "Employee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "City" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "state" TEXT,
    "region" TEXT,
    "tier" "CityTier" NOT NULL DEFAULT 'UNMAPPED',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "status" "CityStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyVersion" (
    "id" TEXT NOT NULL,
    "versionLabel" TEXT NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL,
    "effectiveTo" TIMESTAMP(3),
    "status" "PolicyStatus" NOT NULL DEFAULT 'DRAFT',
    "createdBy" TEXT,
    "approvedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PolicyVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PolicyRate" (
    "id" TEXT NOT NULL,
    "policyVersionId" TEXT NOT NULL,
    "designationId" TEXT NOT NULL,
    "tier" "CityTier" NOT NULL,
    "travelType" "TravelType" NOT NULL,
    "visitType" "VisitType" NOT NULL DEFAULT 'NA',
    "rate" DECIMAL(10,2),
    "configured" BOOLEAN NOT NULL DEFAULT true,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "PolicyRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseCycle" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "CycleStatus" NOT NULL DEFAULT 'OPEN',
    "submissionDeadline" TIMESTAMP(3),
    "smReviewDeadline" TIMESTAMP(3),
    "complianceDeadline" TIMESTAMP(3),
    "payrollDeadline" TIMESTAMP(3),
    "openedBy" TEXT,
    "openedAt" TIMESTAMP(3),
    "closedBy" TEXT,
    "closedAt" TIMESTAMP(3),
    "reopenReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpenseCycle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseClaim" (
    "id" TEXT NOT NULL,
    "claimNumber" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "policyVersionId" TEXT,
    "status" "ClaimStatus" NOT NULL DEFAULT 'DRAFT',
    "currentStage" "WorkflowStage" NOT NULL DEFAULT 'SYSTEM',
    "originalClaimAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "systemEligibleAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "smApprovedAmount" DECIMAL(12,2),
    "rsmApprovedAmount" DECIMAL(12,2),
    "finalApprovedAmount" DECIMAL(12,2),
    "centralApprovedAmount" DECIMAL(12,2),
    "totalDeduction" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "finalPayable" DECIMAL(12,2),
    "riskScore" INTEGER NOT NULL DEFAULT 0,
    "isLateSubmission" BOOLEAN NOT NULL DEFAULT false,
    "submissionDueDate" TIMESTAMP(3),
    "submittedAt" TIMESTAMP(3),
    "daysLate" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,

    CONSTRAINT "ExpenseClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExpenseItem" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "dayType" "DayType" NOT NULL DEFAULT 'WORK_DAY',
    "travelType" "TravelType" NOT NULL DEFAULT 'NONE',
    "fromCityId" TEXT,
    "toCityId" TEXT,
    "cityTierSnapshot" "CityTier",
    "modeOfTransport" TEXT,
    "tc" INTEGER,
    "claimedKm" DECIMAL(8,2),
    "systemKm" DECIMAL(8,2),
    "varianceKm" DECIMAL(8,2),
    "variancePct" DECIMAL(6,2),
    "distanceStatus" "DistanceStatus",
    "perDiemEligible" BOOLEAN NOT NULL DEFAULT false,
    "claimedAllowance" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "systemAllowance" DECIMAL(10,2),
    "actualsAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "totalDailyClaim" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "businessPurpose" TEXT,
    "visitType" "VisitType" NOT NULL DEFAULT 'NA',
    "bookingSource" "BookingSource" NOT NULL DEFAULT 'NA',
    "nsmApprovalRef" TEXT,
    "remarks" TEXT,

    CONSTRAINT "ExpenseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "itemId" TEXT,
    "fileName" TEXT NOT NULL,
    "storedFileName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "category" "DocumentCategory" NOT NULL DEFAULT 'OTHER',
    "fileHash" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ValidationResult" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "itemId" TEXT,
    "ruleId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "severity" "ValidationSeverity" NOT NULL,
    "message" TEXT NOT NULL,
    "passed" BOOLEAN NOT NULL,
    "overridden" BOOLEAN NOT NULL DEFAULT false,
    "overriddenBy" TEXT,
    "overrideReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ValidationResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Exception" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "itemId" TEXT,
    "category" "ExceptionCategory" NOT NULL,
    "severity" "ExceptionSeverity" NOT NULL,
    "description" TEXT NOT NULL,
    "status" "ExceptionStatus" NOT NULL DEFAULT 'OPEN',
    "assignedRole" "RoleName",
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolutionRemarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Exception_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deduction" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "itemId" TEXT,
    "stage" "WorkflowStage" NOT NULL,
    "userId" TEXT,
    "role" "RoleName",
    "ruleId" TEXT,
    "category" TEXT NOT NULL,
    "originalAmount" DECIMAL(12,2) NOT NULL,
    "deductionAmount" DECIMAL(12,2) NOT NULL,
    "balanceAfter" DECIMAL(12,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Deduction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkflowAction" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "stage" "WorkflowStage" NOT NULL,
    "action" "WorkflowActionType" NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "RoleName" NOT NULL,
    "fromStatus" "ClaimStatus" NOT NULL,
    "toStatus" "ClaimStatus" NOT NULL,
    "reason" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkflowAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "userId" TEXT,
    "role" "RoleName",
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT,
    "remarks" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DistanceCache" (
    "id" TEXT NOT NULL,
    "fromCityId" TEXT NOT NULL,
    "toCityId" TEXT NOT NULL,
    "distanceKm" DECIMAL(8,2) NOT NULL,
    "provider" TEXT NOT NULL,
    "fromLat" DOUBLE PRECISION,
    "fromLng" DOUBLE PRECISION,
    "toLat" DOUBLE PRECISION,
    "toLng" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'VERIFIED',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DistanceCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JourneyPlan" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "cycleId" TEXT NOT NULL,
    "plannedDate" TIMESTAMP(3) NOT NULL,
    "plannedCityId" TEXT NOT NULL,
    "businessPurpose" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PLANNED',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JourneyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SystemSetting" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "description" TEXT,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SystemSetting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GeneratedFile" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "generatedBy" TEXT,
    "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cycleId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "storagePath" TEXT NOT NULL,

    CONSTRAINT "GeneratedFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "NotificationType" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "claimId" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_employeeId_key" ON "User"("employeeId");

-- CreateIndex
CREATE UNIQUE INDEX "UserRole_userId_role_key" ON "UserRole"("userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "RolePermission_role_module_action_key" ON "RolePermission"("role", "module", "action");

-- CreateIndex
CREATE UNIQUE INDEX "Designation_code_key" ON "Designation"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Employee_employeeCode_key" ON "Employee"("employeeCode");

-- CreateIndex
CREATE INDEX "Employee_smId_idx" ON "Employee"("smId");

-- CreateIndex
CREATE INDEX "Employee_rsmId_idx" ON "Employee"("rsmId");

-- CreateIndex
CREATE INDEX "Employee_baseCityId_idx" ON "Employee"("baseCityId");

-- CreateIndex
CREATE UNIQUE INDEX "City_normalizedName_key" ON "City"("normalizedName");

-- CreateIndex
CREATE INDEX "City_tier_idx" ON "City"("tier");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyVersion_versionLabel_key" ON "PolicyVersion"("versionLabel");

-- CreateIndex
CREATE UNIQUE INDEX "PolicyRate_policyVersionId_designationId_tier_travelType_vi_key" ON "PolicyRate"("policyVersionId", "designationId", "tier", "travelType", "visitType");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseCycle_label_key" ON "ExpenseCycle"("label");

-- CreateIndex
CREATE INDEX "ExpenseCycle_year_month_idx" ON "ExpenseCycle"("year", "month");

-- CreateIndex
CREATE UNIQUE INDEX "ExpenseClaim_claimNumber_key" ON "ExpenseClaim"("claimNumber");

-- CreateIndex
CREATE INDEX "ExpenseClaim_employeeId_idx" ON "ExpenseClaim"("employeeId");

-- CreateIndex
CREATE INDEX "ExpenseClaim_cycleId_idx" ON "ExpenseClaim"("cycleId");

-- CreateIndex
CREATE INDEX "ExpenseClaim_status_idx" ON "ExpenseClaim"("status");

-- CreateIndex
CREATE INDEX "ExpenseItem_claimId_idx" ON "ExpenseItem"("claimId");

-- CreateIndex
CREATE INDEX "ExpenseItem_date_idx" ON "ExpenseItem"("date");

-- CreateIndex
CREATE INDEX "ExpenseItem_fromCityId_idx" ON "ExpenseItem"("fromCityId");

-- CreateIndex
CREATE INDEX "ExpenseItem_toCityId_idx" ON "ExpenseItem"("toCityId");

-- CreateIndex
CREATE INDEX "Document_claimId_idx" ON "Document"("claimId");

-- CreateIndex
CREATE INDEX "Document_fileHash_idx" ON "Document"("fileHash");

-- CreateIndex
CREATE INDEX "ValidationResult_claimId_idx" ON "ValidationResult"("claimId");

-- CreateIndex
CREATE INDEX "Exception_claimId_idx" ON "Exception"("claimId");

-- CreateIndex
CREATE INDEX "Exception_status_idx" ON "Exception"("status");

-- CreateIndex
CREATE INDEX "Exception_severity_idx" ON "Exception"("severity");

-- CreateIndex
CREATE INDEX "Deduction_claimId_idx" ON "Deduction"("claimId");

-- CreateIndex
CREATE INDEX "WorkflowAction_claimId_idx" ON "WorkflowAction"("claimId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DistanceCache_fromCityId_toCityId_key" ON "DistanceCache"("fromCityId", "toCityId");

-- CreateIndex
CREATE INDEX "JourneyPlan_employeeId_cycleId_idx" ON "JourneyPlan"("employeeId", "cycleId");

-- CreateIndex
CREATE UNIQUE INDEX "SystemSetting_key_key" ON "SystemSetting"("key");

-- CreateIndex
CREATE INDEX "Notification_userId_isRead_idx" ON "Notification"("userId", "isRead");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_designationId_fkey" FOREIGN KEY ("designationId") REFERENCES "Designation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_smId_fkey" FOREIGN KEY ("smId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_rsmId_fkey" FOREIGN KEY ("rsmId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_baseCityId_fkey" FOREIGN KEY ("baseCityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyRate" ADD CONSTRAINT "PolicyRate_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PolicyRate" ADD CONSTRAINT "PolicyRate_designationId_fkey" FOREIGN KEY ("designationId") REFERENCES "Designation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ExpenseCycle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseClaim" ADD CONSTRAINT "ExpenseClaim_policyVersionId_fkey" FOREIGN KEY ("policyVersionId") REFERENCES "PolicyVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_fromCityId_fkey" FOREIGN KEY ("fromCityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_toCityId_fkey" FOREIGN KEY ("toCityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ExpenseItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationResult" ADD CONSTRAINT "ValidationResult_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationResult" ADD CONSTRAINT "ValidationResult_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ExpenseItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Exception" ADD CONSTRAINT "Exception_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ExpenseItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deduction" ADD CONSTRAINT "Deduction_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deduction" ADD CONSTRAINT "Deduction_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ExpenseItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deduction" ADD CONSTRAINT "Deduction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowAction" ADD CONSTRAINT "WorkflowAction_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkflowAction" ADD CONSTRAINT "WorkflowAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistanceCache" ADD CONSTRAINT "DistanceCache_fromCityId_fkey" FOREIGN KEY ("fromCityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DistanceCache" ADD CONSTRAINT "DistanceCache_toCityId_fkey" FOREIGN KEY ("toCityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPlan" ADD CONSTRAINT "JourneyPlan_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPlan" ADD CONSTRAINT "JourneyPlan_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ExpenseCycle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JourneyPlan" ADD CONSTRAINT "JourneyPlan_plannedCityId_fkey" FOREIGN KEY ("plannedCityId") REFERENCES "City"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GeneratedFile" ADD CONSTRAINT "GeneratedFile_cycleId_fkey" FOREIGN KEY ("cycleId") REFERENCES "ExpenseCycle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "ExpenseClaim"("id") ON DELETE SET NULL ON UPDATE CASCADE;
