ALTER TABLE "CostEntry" ADD COLUMN "document" TEXT;
UPDATE "CostEntry" SET "document" = "sourceId";
