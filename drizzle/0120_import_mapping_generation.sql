ALTER TABLE "import_batches" ADD COLUMN "commit_job_id" uuid;--> statement-breakpoint
ALTER TABLE "import_batches" ADD COLUMN "mapping_generation" integer DEFAULT 0 NOT NULL;