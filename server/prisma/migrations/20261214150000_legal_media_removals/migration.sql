-- AlterTable
ALTER TABLE "User" ADD COLUMN     "rightsConfirmedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "MediaRemoval" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MediaRemoval_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MediaRemoval_quizId_idx" ON "MediaRemoval"("quizId");

-- AddForeignKey
ALTER TABLE "MediaRemoval" ADD CONSTRAINT "MediaRemoval_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;
