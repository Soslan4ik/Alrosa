CREATE SCHEMA IF NOT EXISTS "public";

CREATE TYPE "Role" AS ENUM ('ADMIN', 'ECONOMIST', 'APPROVER');

CREATE TYPE "Mode" AS ENUM ('BASIC_V1', 'WIP_WA_V1', 'CHAIN_WA_V1');

CREATE TYPE "Component" AS ENUM ('MATERIALS', 'CONVERSION');

CREATE TYPE "CalculationStatus" AS ENUM ('CALCULATED', 'APPROVED');

CREATE TYPE "ImportKind" AS ENUM ('COSTS', 'PRODUCTION', 'BASES', 'OPENINGS');

CREATE TYPE "ImportState" AS ENUM ('PREVIEW', 'APPLIED');

CREATE TABLE "Configuration" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "revision" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Configuration_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Session" (
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("tokenHash")
);

CREATE TABLE "Period" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "mode" "Mode" NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Period_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Division" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "Division_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CostObject" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "divisionId" UUID NOT NULL,

    CONSTRAINT "CostObject_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Stage" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "Stage_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CostArticle" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "component" "Component" NOT NULL,

    CONSTRAINT "CostArticle_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BaseType" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL,

    CONSTRAINT "BaseType_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AllocationRule" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stageId" UUID NOT NULL,
    "articleId" UUID NOT NULL,
    "baseTypeId" UUID NOT NULL,

    CONSTRAINT "AllocationRule_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RuleTarget" (
    "ruleId" UUID NOT NULL,
    "objectId" UUID NOT NULL,

    CONSTRAINT "RuleTarget_pkey" PRIMARY KEY ("ruleId","objectId")
);

CREATE TABLE "CostEntry" (
    "id" UUID NOT NULL,
    "sourceId" TEXT NOT NULL,
    "periodId" UUID NOT NULL,
    "articleId" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "objectId" UUID,
    "ruleId" UUID,
    "amount" DECIMAL(20,2) NOT NULL,
    "correctionOfId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CostEntry_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Production" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "objectId" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "started" DECIMAL(20,6) NOT NULL,
    "completed" DECIMAL(20,6) NOT NULL,
    "ending" DECIMAL(20,6) NOT NULL DEFAULT 0,
    "materialCompletion" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "conversionCompletion" DECIMAL(7,4) NOT NULL DEFAULT 0,

    CONSTRAINT "Production_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OpeningBalance" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "objectId" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "quantity" DECIMAL(20,6) NOT NULL,
    "materialCost" DECIMAL(20,2) NOT NULL,
    "conversionCost" DECIMAL(20,2) NOT NULL,
    "transferredCost" DECIMAL(20,2) NOT NULL DEFAULT 0,

    CONSTRAINT "OpeningBalance_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "BaseValue" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "objectId" UUID NOT NULL,
    "stageId" UUID NOT NULL,
    "baseTypeId" UUID NOT NULL,
    "value" DECIMAL(20,6) NOT NULL,

    CONSTRAINT "BaseValue_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Calculation" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "mode" "Mode" NOT NULL,
    "algorithmVersion" TEXT NOT NULL,
    "status" "CalculationStatus" NOT NULL DEFAULT 'CALCULATED',
    "sourceRevision" INTEGER NOT NULL,
    "configRevision" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "result" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "approvedById" UUID,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Calculation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CalculationDependency" (
    "calculationId" UUID NOT NULL,
    "dependencyId" UUID NOT NULL,

    CONSTRAINT "CalculationDependency_pkey" PRIMARY KEY ("calculationId","dependencyId")
);

CREATE TABLE "Approval" (
    "periodId" UUID NOT NULL,
    "calculationId" UUID NOT NULL,

    CONSTRAINT "Approval_pkey" PRIMARY KEY ("periodId")
);

CREATE TABLE "ImportBatch" (
    "id" UUID NOT NULL,
    "periodId" UUID NOT NULL,
    "kind" "ImportKind" NOT NULL,
    "state" "ImportState" NOT NULL DEFAULT 'PREVIEW',
    "fileName" TEXT NOT NULL,
    "hash" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "rows" JSONB NOT NULL,
    "errors" JSONB NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "ImportBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AuditEvent" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "details" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

CREATE UNIQUE INDEX "Period_month_key" ON "Period"("month");

CREATE UNIQUE INDEX "Division_code_key" ON "Division"("code");

CREATE UNIQUE INDEX "CostObject_code_key" ON "CostObject"("code");

CREATE UNIQUE INDEX "Stage_code_key" ON "Stage"("code");

CREATE UNIQUE INDEX "Stage_position_key" ON "Stage"("position");

CREATE UNIQUE INDEX "CostArticle_code_key" ON "CostArticle"("code");

CREATE UNIQUE INDEX "BaseType_code_key" ON "BaseType"("code");

CREATE UNIQUE INDEX "AllocationRule_code_key" ON "AllocationRule"("code");

CREATE UNIQUE INDEX "CostEntry_periodId_sourceId_key" ON "CostEntry"("periodId", "sourceId");

CREATE UNIQUE INDEX "Production_periodId_objectId_stageId_key" ON "Production"("periodId", "objectId", "stageId");

CREATE UNIQUE INDEX "OpeningBalance_periodId_objectId_stageId_key" ON "OpeningBalance"("periodId", "objectId", "stageId");

CREATE UNIQUE INDEX "BaseValue_periodId_objectId_stageId_baseTypeId_key" ON "BaseValue"("periodId", "objectId", "stageId", "baseTypeId");

CREATE UNIQUE INDEX "Calculation_periodId_version_key" ON "Calculation"("periodId", "version");

CREATE UNIQUE INDEX "Approval_calculationId_key" ON "Approval"("calculationId");

CREATE UNIQUE INDEX "ImportBatch_periodId_kind_hash_key" ON "ImportBatch"("periodId", "kind", "hash");

CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");

ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CostObject" ADD CONSTRAINT "CostObject_divisionId_fkey" FOREIGN KEY ("divisionId") REFERENCES "Division"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AllocationRule" ADD CONSTRAINT "AllocationRule_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AllocationRule" ADD CONSTRAINT "AllocationRule_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "CostArticle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AllocationRule" ADD CONSTRAINT "AllocationRule_baseTypeId_fkey" FOREIGN KEY ("baseTypeId") REFERENCES "BaseType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RuleTarget" ADD CONSTRAINT "RuleTarget_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AllocationRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RuleTarget" ADD CONSTRAINT "RuleTarget_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CostObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_articleId_fkey" FOREIGN KEY ("articleId") REFERENCES "CostArticle"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CostObject"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "AllocationRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CostEntry" ADD CONSTRAINT "CostEntry_correctionOfId_fkey" FOREIGN KEY ("correctionOfId") REFERENCES "CostEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Production" ADD CONSTRAINT "Production_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Production" ADD CONSTRAINT "Production_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CostObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Production" ADD CONSTRAINT "Production_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OpeningBalance" ADD CONSTRAINT "OpeningBalance_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OpeningBalance" ADD CONSTRAINT "OpeningBalance_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CostObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "OpeningBalance" ADD CONSTRAINT "OpeningBalance_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BaseValue" ADD CONSTRAINT "BaseValue_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BaseValue" ADD CONSTRAINT "BaseValue_objectId_fkey" FOREIGN KEY ("objectId") REFERENCES "CostObject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BaseValue" ADD CONSTRAINT "BaseValue_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "Stage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "BaseValue" ADD CONSTRAINT "BaseValue_baseTypeId_fkey" FOREIGN KEY ("baseTypeId") REFERENCES "BaseType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Calculation" ADD CONSTRAINT "Calculation_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Calculation" ADD CONSTRAINT "Calculation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Calculation" ADD CONSTRAINT "Calculation_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "CalculationDependency" ADD CONSTRAINT "CalculationDependency_calculationId_fkey" FOREIGN KEY ("calculationId") REFERENCES "Calculation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CalculationDependency" ADD CONSTRAINT "CalculationDependency_dependencyId_fkey" FOREIGN KEY ("dependencyId") REFERENCES "Calculation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Approval" ADD CONSTRAINT "Approval_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Approval" ADD CONSTRAINT "Approval_calculationId_fkey" FOREIGN KEY ("calculationId") REFERENCES "Calculation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "Period"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
