-- CreateTable
CREATE TABLE "GameReport" (
    "id" TEXT NOT NULL,
    "quizId" TEXT,
    "hostId" TEXT NOT NULL,
    "quizTitle" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "playedAt" TIMESTAMP(3) NOT NULL,
    "playerCount" INTEGER NOT NULL,
    "questionCount" INTEGER NOT NULL,
    "correctRate" DOUBLE PRECISION,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "GameReport_hostId_createdAt_idx" ON "GameReport"("hostId", "createdAt");

-- CreateIndex
CREATE INDEX "GameReport_quizId_createdAt_idx" ON "GameReport"("quizId", "createdAt");

-- CreateIndex
CREATE INDEX "GameReport_createdAt_idx" ON "GameReport"("createdAt");

-- AddForeignKey
ALTER TABLE "GameReport" ADD CONSTRAINT "GameReport_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameReport" ADD CONSTRAINT "GameReport_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
