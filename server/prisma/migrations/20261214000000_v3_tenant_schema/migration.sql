BEGIN;

-- Surface existing data problems before changing the schema. Preserve every row.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM "Slot" GROUP BY "tenantId", "startsAt" HAVING COUNT(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate slot start times exist within a tenant. Review the conflicting slots before applying the v3 migration.';
    END IF;

    IF EXISTS (
        SELECT 1 FROM "Booking" AS booking
        JOIN "Slot" AS slot ON slot."id" = booking."slotId"
        WHERE slot."tenantId" <> booking."tenantId"
    ) THEN
        RAISE EXCEPTION 'Bookings with a different tenant from their slot exist. Review the mismatched bookings before applying the v3 migration.';
    END IF;
END;
$$;

CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'STAFF');

-- Existing v2 owners are admins. Preserve v2 signup until Phase 2.
ALTER TABLE "User" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'ADMIN';

CREATE UNIQUE INDEX "Slot_tenantId_startsAt_key" ON "Slot"("tenantId", "startsAt");
DROP INDEX "Slot_tenantId_startsAt_idx";
CREATE UNIQUE INDEX "Slot_tenantId_id_key" ON "Slot"("tenantId", "id");
CREATE UNIQUE INDEX "Booking_tenantId_slotId_key" ON "Booking"("tenantId", "slotId");

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_tenantId_slotId_fkey"
    FOREIGN KEY ("tenantId", "slotId") REFERENCES "Slot"("tenantId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_slotId_fkey";

CREATE TABLE "Invitation" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Invitation_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Invitation_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "Invitation"("tokenHash");
CREATE INDEX "Invitation_tenantId_email_idx" ON "Invitation"("tenantId", "email");

COMMIT;
