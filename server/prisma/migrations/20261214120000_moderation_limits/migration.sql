-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN     "contentHash" TEXT,
ADD COLUMN     "reviewNote" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
ADD COLUMN     "reviewedAt" TIMESTAMP(3),
ADD COLUMN     "reviewedHash" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "liveGameLimit" INTEGER,
ADD COLUMN     "storageLimitMb" INTEGER;

-- CreateIndex
CREATE INDEX "Quiz_isPublic_reviewStatus_idx" ON "Quiz"("isPublic", "reviewStatus");

-- Quizzes that were public before reviews count as approved (their content hash is filled in at startup).
UPDATE "Quiz" SET "reviewStatus" = 'approved', "reviewedAt" = CURRENT_TIMESTAMP WHERE "isPublic" = true;

-- The site owner's account (the only one with no cap so far) becomes an admin.
UPDATE "User" SET "isAdmin" = true WHERE "unlimited" = true;
