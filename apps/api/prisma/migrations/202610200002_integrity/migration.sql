CREATE FUNCTION protect_calculation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Calculation history cannot be deleted'; END IF;
  IF OLD.status = 'APPROVED' THEN RAISE EXCEPTION 'Approved calculation is immutable'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW."periodId" IS DISTINCT FROM OLD."periodId"
    OR NEW.version IS DISTINCT FROM OLD.version OR NEW.mode IS DISTINCT FROM OLD.mode
    OR NEW."algorithmVersion" IS DISTINCT FROM OLD."algorithmVersion"
    OR NEW."sourceRevision" IS DISTINCT FROM OLD."sourceRevision"
    OR NEW."configRevision" IS DISTINCT FROM OLD."configRevision"
    OR NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.result IS DISTINCT FROM OLD.result
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById" OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    OR NEW.status <> 'APPROVED' OR NEW."approvedById" IS NULL OR NEW."approvedAt" IS NULL
  THEN RAISE EXCEPTION 'Only approval metadata may be added once'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER calculation_immutable BEFORE UPDATE OR DELETE ON "Calculation" FOR EACH ROW EXECUTE FUNCTION protect_calculation();
CREATE FUNCTION protect_dependency() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Calculation dependencies are immutable'; END $$;
CREATE TRIGGER dependency_immutable BEFORE UPDATE OR DELETE ON "CalculationDependency" FOR EACH ROW EXECUTE FUNCTION protect_dependency();
CREATE FUNCTION check_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Calculation" c WHERE c.id = NEW."calculationId" AND c."periodId" = NEW."periodId" AND c.status = 'APPROVED' AND c.result->>'ok' = 'true')
  THEN RAISE EXCEPTION 'Approval must reference a successful approved calculation of the same period'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER approval_integrity BEFORE INSERT OR UPDATE ON "Approval" FOR EACH ROW EXECUTE FUNCTION check_approval();
ALTER TABLE "CostEntry" ADD CONSTRAINT cost_target CHECK (("objectId" IS NULL) <> ("ruleId" IS NULL));
ALTER TABLE "CostEntry" ADD CONSTRAINT cost_correction CHECK ((amount < 0) = ("correctionOfId" IS NOT NULL));
ALTER TABLE "Production" ADD CONSTRAINT production_values CHECK (started >= 0 AND completed >= 0 AND ending >= 0 AND "materialCompletion" BETWEEN 0 AND 100 AND "conversionCompletion" BETWEEN 0 AND 100);
ALTER TABLE "OpeningBalance" ADD CONSTRAINT opening_values CHECK (quantity >= 0 AND "materialCost" >= 0 AND "conversionCost" >= 0 AND "transferredCost" >= 0 AND (quantity > 0 OR ("materialCost" = 0 AND "conversionCost" = 0 AND "transferredCost" = 0)));
ALTER TABLE "BaseValue" ADD CONSTRAINT base_nonnegative CHECK (value >= 0);
ALTER TABLE "Stage" ADD CONSTRAINT stage_positive CHECK (position > 0);
ALTER TABLE "Period" ADD CONSTRAINT month_format CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$');
