-- Staff can take a finished or cancelled game off the working lists (hideEvent). Nothing is deleted.
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "hiddenAt" TIMESTAMP(3);
ALTER TABLE "Event" ADD COLUMN IF NOT EXISTS "hiddenReason" TEXT NOT NULL DEFAULT '';
