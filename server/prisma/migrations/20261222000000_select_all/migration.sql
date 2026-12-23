-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "selectAll" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "multiScoring" TEXT NOT NULL DEFAULT 'exact',
ADD COLUMN     "singleHintDismissed" BOOLEAN NOT NULL DEFAULT false;
