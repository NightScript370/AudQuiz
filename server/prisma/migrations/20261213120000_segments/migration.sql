-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN "shuffleSegments" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "royaleAuto" JSONB;

-- CreateTable
CREATE TABLE "Segment" (
    "id" TEXT NOT NULL,
    "quizId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "start" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "mediaId" TEXT,
    "showIntro" BOOLEAN NOT NULL DEFAULT true,
    "theme" JSONB,
    "music" JSONB,
    "transition" TEXT,
    "defaultTimeLimitSec" INTEGER,
    "pointsMultiplier" INTEGER NOT NULL DEFAULT 1,
    "streaks" BOOLEAN NOT NULL DEFAULT true,
    "speedBonus" BOOLEAN NOT NULL DEFAULT true,
    "leaderboard" TEXT NOT NULL DEFAULT 'every',
    "eliminationType" TEXT,
    "eliminationValue" INTEGER,

    CONSTRAINT "Segment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Segment_quizId_order_idx" ON "Segment"("quizId", "order");

-- AddForeignKey
ALTER TABLE "Segment" ADD CONSTRAINT "Segment_quizId_fkey" FOREIGN KEY ("quizId") REFERENCES "Quiz"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Segment" ADD CONSTRAINT "Segment_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
