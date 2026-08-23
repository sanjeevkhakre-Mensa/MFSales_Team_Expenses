-- AlterEnum
ALTER TYPE "ClaimStatus" ADD VALUE 'NSM_REVIEW';

-- AlterEnum
ALTER TYPE "RoleName" ADD VALUE 'NSM';

-- AlterEnum
ALTER TYPE "WorkflowStage" ADD VALUE 'NSM';

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "nsmId" TEXT;

-- AlterTable
ALTER TABLE "ExpenseClaim" ADD COLUMN     "nsmApprovedAmount" DECIMAL(12,2),
ADD COLUMN     "reviewChain" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "Employee_nsmId_idx" ON "Employee"("nsmId");

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_nsmId_fkey" FOREIGN KEY ("nsmId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
