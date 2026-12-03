# Review and correct a CSV import

Upload the CSV and map its columns. In Preview, compare the original cell with the interpreted value for the same row. The row diagnostics identify values that failed validation.

Choose **Back to mapping** to change a column. The wizard keeps the uploaded file, the other column assignments, and the import options. Continue to validate the revised mapping. The new preview replaces the previous counts and diagnostics. Choose **Import** when the valid rows are ready. The results and import history use the counts recorded by the worker.

## Mapping revisions and queued work

Each mapping saved by the wizard advances the generation on the existing batch. A correction locks the batch, resets its derived row values, diagnostics and counts, and enqueues validation in the same PostgreSQL transaction. The CSV cells, row numbers and uploaded object remain available. The preview reads the selected generation and its diagnostics from a consistent database snapshot.

A commit request checks the reviewed generation and marks the batch as importing in the transaction that queues the job. At that point edits are locked. Jobs carry the mapping generation, and each commit records the ID of the job processing it. A duplicate request or delayed delivery cannot apply an older mapping to a later revision. Existing batches and jobs created before migration 0120 use generation zero.

If validation stops before an import begins, the wizard shows the failure. For a mapping saved by the current wizard, choose **Back to mapping** to review the saved choices and run validation again on the same upload.

If the commit response is interrupted, **Check import status** reads the batch from the server. An accepted commit opens its progress or result. A batch that is still ready can be submitted again after review.

If another tab changed the mapping, **Review saved mapping** opens the latest version. While correcting a mapping, **Edit my current choices** keeps your local choices and requires fresh validation before import.
