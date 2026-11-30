-- Add optional privacy-safe Worker identification fields (last 4 digits of Aadhaar only + alternative ID)
ALTER TABLE "workers" ADD COLUMN "aadhaarLast4" VARCHAR(4);
ALTER TABLE "workers" ADD COLUMN "alternativeWorkerId" VARCHAR(64);
