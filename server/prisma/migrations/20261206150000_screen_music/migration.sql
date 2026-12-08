-- Music per screen: replace the single music columns with JSON slots.
-- Existing choices are carried over: quiz music -> "default", question music -> "question" (both looping).

ALTER TABLE "Quiz" ADD COLUMN "music" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Question" ADD COLUMN "music" JSONB;

UPDATE "Quiz"
SET "music" = jsonb_build_object('default', jsonb_build_object('mediaId', "musicId", 'loop', true))
WHERE "musicId" IS NOT NULL;

UPDATE "Question"
SET "music" = jsonb_build_object('question', jsonb_build_object('mediaId', "musicId", 'loop', true))
WHERE "musicId" IS NOT NULL;

-- DropForeignKey
ALTER TABLE "Quiz" DROP CONSTRAINT "Quiz_musicId_fkey";
ALTER TABLE "Question" DROP CONSTRAINT "Question_musicId_fkey";

-- DropColumn
ALTER TABLE "Quiz" DROP COLUMN "musicId";
ALTER TABLE "Question" DROP COLUMN "musicId";
