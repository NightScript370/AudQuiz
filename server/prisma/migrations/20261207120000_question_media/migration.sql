-- AlterTable
ALTER TABLE "Option" ADD COLUMN     "mediaId" TEXT;

-- AlterTable
ALTER TABLE "Question" ADD COLUMN     "mediaId" TEXT,
ADD COLUMN     "timerStart" TEXT NOT NULL DEFAULT 'with_question';

-- AddForeignKey
ALTER TABLE "Question" ADD CONSTRAINT "Question_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Option" ADD CONSTRAINT "Option_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "MediaFile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
