-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN     "mode" TEXT NOT NULL DEFAULT 'classic';

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "eliminationType" TEXT,
ADD COLUMN     "eliminationValue" INTEGER;

