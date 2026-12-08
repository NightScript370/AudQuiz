-- AlterTable
ALTER TABLE "Quiz" ADD COLUMN "shuffleQuestions" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN "shuffleAnswers" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "Option" ADD COLUMN "pinned" BOOLEAN NOT NULL DEFAULT false;
